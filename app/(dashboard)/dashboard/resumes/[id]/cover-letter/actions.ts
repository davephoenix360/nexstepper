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
  coerceCoverLetterContent,
  coverLetterToPlainText,
  defaultCoverLetterContent,
  formatLetterDate,
  splitLetterText,
  type CoverLetterContent
} from '@/lib/cover-letter/document';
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
 * Plan gating (docs/plans/pro-packaging.md): saving a letter is free
 * for everyone. AI generation is unlimited on Pro; Free gets
 * `PLANS.free.aiCoverLetters` AI-written letters and may keep revising
 * those. Checked here, server-side, before any AI call.
 */

type ActionResult =
  | { ok: true; content: CoverLetterContent; updatedAt: string }
  | { ok: false; error: string; code?: 'pro_required' };

const MASTER_ERROR = 'Cover letters belong to tailored variants, not the master resume.';

export async function saveCoverLetterAction(input: unknown): Promise<ActionResult> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return { ok: false, error: 'Not signed in' };

  const parsed = saveCoverLetterSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };
  const content = coerceCoverLetterContent(parsed.data.content);
  if (!content) {
    return { ok: false, error: 'The letter could not be saved. A field may be too long.' };
  }

  const existing = await getResume(parsed.data.resumeId, session.user.id);
  if (!existing) return { ok: false, error: 'Resume not found' };
  if (existing.resume.isMaster) return { ok: false, error: MASTER_ERROR };

  const row = await upsertCoverLetter({
    resumeId: parsed.data.resumeId,
    userId: session.user.id,
    content,
    body: coverLetterToPlainText(
      content,
      parsed.data.todayLabel || formatLetterDate(new Date(), 'en-US')
    )
  });
  if (!row) return { ok: false, error: 'Could not save the letter.' };

  revalidatePath(`/dashboard/resumes/${parsed.data.resumeId}/cover-letter`);
  return { ok: true, content, updatedAt: row.updatedAt.toISOString() };
}

export async function generateCoverLetterAction(input: unknown): Promise<ActionResult> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return { ok: false, error: 'Not signed in' };

  const parsed = generateCoverLetterSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };
  const { resumeId, instructions, todayLabel } = parsed.data;

  const existing = await getResume(resumeId, session.user.id);
  if (!existing) return { ok: false, error: 'Resume not found' };
  if (existing.resume.isMaster) return { ok: false, error: MASTER_ERROR };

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

  // The letter the user is looking at (unsaved edits included), else the
  // stored one, else a fresh default. Only greeting + body get rewritten.
  const base: CoverLetterContent =
    coerceCoverLetterContent(parsed.data.content) ??
    coerceCoverLetterContent(current?.content) ??
    defaultCoverLetterContent({
      basics: existing.data.sections.basics,
      templateId: existing.data.template,
      jobTitle: job?.title,
      company: job?.company
    });

  const draft = [base.greeting.trim(), base.body.trim()].filter(Boolean).join('\n\n');
  const revising = Boolean(instructions && base.body.trim());

  const result = await generateCoverLetter({
    resume: existing.data,
    jobDescription: jdText,
    jobTitle: job?.title,
    company: job?.company,
    instructions,
    currentBody: revising ? draft : ''
  });

  if (!result.ok) {
    console.warn(`[coverLetter] generation failed (${result.code}): ${result.error}`);
    const message =
      result.code === 'ai_failure'
        ? 'The AI could not write the letter just now. Try again in a moment.'
        : result.error;
    return { ok: false, error: message };
  }

  const split = splitLetterText(result.body);
  if (!split.body.trim()) {
    return { ok: false, error: 'The AI returned an empty letter. Try again.' };
  }
  const content: CoverLetterContent = {
    ...base,
    greeting: split.greeting ?? base.greeting,
    body: split.body
  };

  const row = await upsertCoverLetter({
    resumeId,
    userId: session.user.id,
    content,
    body: coverLetterToPlainText(content, todayLabel || formatLetterDate(new Date(), 'en-US')),
    generated: { jdHash: hashJobDescription(jdText) }
  });
  if (!row) return { ok: false, error: 'Could not save the letter.' };

  try {
    trackServer(session.user.id, PostHogEvents.COVER_LETTER_GENERATED, {
      resumeId,
      mode: revising ? 'revise' : 'fresh',
      modelUsed: result.modelUsed
    });
  } catch {
    // Analytics must never fail the action.
  }

  revalidatePath(`/dashboard/resumes/${resumeId}/cover-letter`);
  return { ok: true, content, updatedAt: row.updatedAt.toISOString() };
}
