'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';

import { auth } from '@/lib/auth';
import { getCoverLetter, getResume, upsertCoverLetter } from '@/lib/db/queries';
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
 * Not plan-gated: every user can generate letters today. Pro
 * packaging is a separate, later change.
 */

type ActionResult =
  | { ok: true; body: string; generatedAt: string | null; updatedAt: string }
  | { ok: false; error: string };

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
