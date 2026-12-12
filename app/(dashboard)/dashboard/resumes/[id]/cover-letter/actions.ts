'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';

import { auth } from '@/lib/auth';
import {
  countAiCoverLetters,
  getCoverLetter,
  getResume,
  getSubscriptionByUserId,
  upsertCoverLetter
} from '@/lib/db/queries';
import {
  canGenerateCoverLetter,
  coverLetterUpgradeMessage
} from '@/lib/billing/entitlements';
import { isProEffective } from '@/lib/billing/types';
import { hashJobDescription } from '@/lib/chat/first-session-analysis';
import { generateCoverLetter } from '@/lib/cover-letter/generate';
import {
  cooldownSecondsLeft,
  generateCoverLetterSchema,
  saveCoverLetterSchema
} from '@/lib/cover-letter/shared';
import { trackServer } from '@/lib/posthog/server';
import { PostHogEvents } from '@/lib/posthog/events';

/**
 * Cover letter server actions.
 *
 * Plan: docs/plans/cover-letters.md
 *
 * Server Actions are public endpoints, so every action re-checks the
 * session and the resume's ownership (`getResume(id, userId)` returns
 * null for someone else's resume) before touching anything.
 *
 * Plan gating (docs/plans/pro-packaging.md): saving a hand-written
 * letter is free for everyone. AI generation is unlimited on Pro; Free
 * gets `PLANS.free.aiCoverLetters` AI-written letters and may keep
 * revising those. Checked here, server-side, before any AI call.
 */

type ActionResult =
  | { ok: true; body: string; generatedAt: string | null; updatedAt: string }
  | { ok: false; error: string; code?: 'pro_required' };

export async function saveCoverLetterAction(input: unknown): Promise<ActionResult> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return { ok: false, error: 'Not signed in' };

  const parsed = saveCoverLetterSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: 'The letter is too long to save.' };
  }

  const existing = await getResume(parsed.data.resumeId, session.user.id);
  if (!existing) return { ok: false, error: 'Resume not found' };
  if (existing.resume.isMaster) {
    return { ok: false, error: 'Cover letters belong to tailored variants, not the master resume.' };
  }

  const row = await upsertCoverLetter({
    resumeId: parsed.data.resumeId,
    userId: session.user.id,
    body: parsed.data.body
  });
  if (!row) return { ok: false, error: 'Could not save the letter.' };

  revalidatePath(`/dashboard/resumes/${parsed.data.resumeId}/cover-letter`);
  return {
    ok: true,
    body: row.body,
    generatedAt: row.generatedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString()
  };
}

export async function generateCoverLetterAction(input: unknown): Promise<ActionResult> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return { ok: false, error: 'Not signed in' };

  const parsed = generateCoverLetterSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };
  const { resumeId, instructions, currentBody } = parsed.data;

  const existing = await getResume(resumeId, session.user.id);
  if (!existing) return { ok: false, error: 'Resume not found' };
  if (existing.resume.isMaster) {
    return { ok: false, error: 'Cover letters belong to tailored variants, not the master resume.' };
  }

  const job = existing.data.jobContext ?? null;
  const jdText = job?.description?.trim() ?? '';
  if (!jdText) {
    return { ok: false, error: 'Add the job description to this variant first, then generate the letter.' };
  }

  const current = await getCoverLetter(resumeId, session.user.id);

  const sub = await getSubscriptionByUserId(session.user.id);
  const plan = sub && isProEffective(sub) ? 'pro' : 'free';
  if (plan !== 'pro') {
    const allowed = canGenerateCoverLetter({
      plan,
      aiLettersUsed: await countAiCoverLetters(session.user.id),
      thisLetterGenerated: Boolean(current?.generatedAt)
    });
    if (!allowed) {
      return { ok: false, error: coverLetterUpgradeMessage(plan), code: 'pro_required' };
    }
  }

  const wait = cooldownSecondsLeft(current?.generatedAt);
  if (wait > 0) {
    return { ok: false, error: `Give it ${wait} more second${wait === 1 ? '' : 's'} before generating again.` };
  }

  const result = await generateCoverLetter({
    resume: existing.data,
    jobDescription: jdText,
    jobTitle: job?.title,
    company: job?.company,
    instructions,
    currentBody
  });

  if (!result.ok) {
    console.warn(`[coverLetter] generation failed (${result.code}): ${result.error}`);
    const message =
      result.code === 'ai_failure'
        ? 'The AI could not write the letter just now. Try again in a moment.'
        : result.error;
    return { ok: false, error: message };
  }

  const row = await upsertCoverLetter({
    resumeId,
    userId: session.user.id,
    body: result.body,
    generated: { jdHash: hashJobDescription(jdText) }
  });
  if (!row) return { ok: false, error: 'Could not save the letter.' };

  try {
    trackServer(session.user.id, PostHogEvents.COVER_LETTER_GENERATED, {
      resumeId,
      mode: instructions && currentBody.trim() ? 'revise' : 'fresh',
      modelUsed: result.modelUsed
    });
  } catch {
    // Analytics must never fail the action.
  }

  revalidatePath(`/dashboard/resumes/${resumeId}/cover-letter`);
  return {
    ok: true,
    body: row.body,
    generatedAt: row.generatedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString()
  };
}
