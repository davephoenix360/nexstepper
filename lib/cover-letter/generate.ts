import 'server-only';

import { generateTextWithFallbacks } from '@/lib/ai/fallback';
import { CHAT_MODEL, CHAT_FALLBACKS } from '@/lib/ai/providers';
import { resumeToPlainText } from '@/lib/chat/first-session-analysis';
import type { ResumeData } from '@/lib/resume-schema';

import { cleanCoverLetterOutput } from './shared';
import { buildCoverLetterUserPrompt, COVER_LETTER_SYSTEM_PROMPT } from './prompts';

/**
 * Generate (or revise) a cover letter for one tailored variant.
 *
 * Plan: docs/plans/cover-letters.md
 *
 * Inputs are the variant's own resume (as the same plain text the
 * first-session analysis reads, so hidden sections stay out) and the
 * variant's job description. The model is the chat tier
 * (`CHAT_MODEL` + `CHAT_FALLBACKS`): this is prose writing, which the
 * parser tier is not chosen for.
 *
 * Failure is a value, never a throw — same contract as the JD
 * formatter — so the action can show a plain message.
 */
export type GenerateCoverLetterResult =
  | { ok: true; body: string; modelUsed: string }
  | { ok: false; code: GenerateCoverLetterErrorCode; error: string };

export type GenerateCoverLetterErrorCode =
  | 'no_api_key'
  | 'no_job_description'
  | 'resume_too_short'
  | 'ai_failure'
  | 'empty_output';

const MIN_RESUME_CHARS = 150;
const MAX_RESUME_CHARS = 40_000;
const MAX_JD_CHARS = 16_000;
const TIMEOUT_MS = 45_000;
/**
 * ~400 words of letter is ~550 tokens, but some fallback models are
 * reasoning models whose hidden thinking counts against this cap. At
 * 1,500 a reasoning model ran out mid-sentence (founder report,
 * 2026-12-12: a 304-character "letter").
 */
const MAX_OUTPUT_TOKENS = 4_000;
/** A real letter body is 250–400 words; anything far below is not one. */
export const MIN_LETTER_WORDS = 120;
/** A revision note may legitimately ask for a very short letter. */
export const MIN_REVISED_LETTER_WORDS = 40;

/**
 * Reject output that is not a whole letter, so the fallback chain tries
 * the next model instead of saving a fragment.
 */
export function rejectIncompleteLetter(
  { text, finishReason }: { text: string; finishReason: string },
  minWords: number = MIN_LETTER_WORDS
): string | null {
  if (finishReason === 'length') return 'hit the output token cap';
  const body = cleanCoverLetterOutput(text) ?? '';
  const words = body.split(/\s+/).filter(Boolean).length;
  if (words < minWords) return `only ${words} words`;
  return null;
}

export async function generateCoverLetter({
  resume,
  jobDescription,
  jobTitle,
  company,
  instructions,
  currentBody
}: {
  resume: ResumeData;
  jobDescription: string;
  jobTitle?: string;
  company?: string;
  instructions?: string;
  currentBody?: string;
}): Promise<GenerateCoverLetterResult> {
  const jd = jobDescription.trim();
  if (!jd) {
    return {
      ok: false,
      code: 'no_job_description',
      error: 'Add the job description to this variant first.'
    };
  }

  const resumeText = resumeToPlainText(resume);
  if (resumeText.length < MIN_RESUME_CHARS) {
    return {
      ok: false,
      code: 'resume_too_short',
      error: 'This resume is too short to write a letter from. Add your experience first.'
    };
  }

  if (!process.env.AI_GATEWAY_API_KEY && !process.env.VERCEL_OIDC_TOKEN) {
    return {
      ok: false,
      code: 'no_api_key',
      error: 'AI is not configured on this server.'
    };
  }

  try {
    const result = await generateTextWithFallbacks({
      models: [CHAT_MODEL, ...CHAT_FALLBACKS],
      system: COVER_LETTER_SYSTEM_PROMPT,
      prompt: buildCoverLetterUserPrompt({
        resumeText: resumeText.slice(0, MAX_RESUME_CHARS),
        jobDescription: jd.slice(0, MAX_JD_CHARS),
        jobTitle,
        company,
        candidateName: resume.sections.basics.name,
        instructions,
        currentBody
      }),
      // A little variety so "Regenerate" gives a different draft.
      temperature: 0.6,
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      validate: (output) =>
        rejectIncompleteLetter(
          output,
          instructions?.trim() ? MIN_REVISED_LETTER_WORDS : MIN_LETTER_WORDS
        )
    });

    const body = cleanCoverLetterOutput(result.text);
    if (!body) {
      return {
        ok: false,
        code: 'empty_output',
        error: 'The AI returned an empty letter. Try again.'
      };
    }
    return { ok: true, body, modelUsed: result.modelUsed };
  } catch (err) {
    return {
      ok: false,
      code: 'ai_failure',
      error: err instanceof Error ? err.message : 'Generation failed.'
    };
  }
}
