import { z } from 'zod';

/**
 * Cover letters — the pure, client-safe half.
 *
 * Plan: docs/plans/cover-letters.md
 *
 * Everything here is free of `server-only` so the editor component and
 * the unit tests can import it. The AI call lives in `./generate.ts`.
 */

/** Hard ceiling on a stored letter. A real letter is ~1.5–3K chars. */
export const COVER_LETTER_MAX_CHARS = 8_000;

/** Ceiling on the free-text "what to change" note sent to the model. */
export const COVER_LETTER_MAX_INSTRUCTIONS = 500;

/**
 * Minimum gap between two AI generations of the same letter. Stops a
 * double-click (or a held Enter key) from paying for two model calls.
 * Not a quota: the chat has the real per-user allowance.
 */
export const COVER_LETTER_COOLDOWN_MS = 10_000;

/** One-click revision presets shown under the editor. */
export const COVER_LETTER_PRESETS = [
  { id: 'shorter', label: 'Shorter', instructions: 'Make it noticeably shorter: three tight paragraphs, under 250 words.' },
  { id: 'formal', label: 'More formal', instructions: 'Make the tone more formal and reserved.' },
  { id: 'warmer', label: 'Warmer', instructions: 'Make the tone warmer and more personable, without exaggeration.' },
  { id: 'impact', label: 'Lead with impact', instructions: 'Open with the single most relevant, measurable achievement from the resume.' }
] as const;

export const saveCoverLetterSchema = z.object({
  resumeId: z.string().min(1).max(100),
  /** Validated against `coverLetterContentSchema` in the action. */
  content: z.unknown(),
  /** The browser's "today" label, so the stored plain text matches the print. */
  todayLabel: z.string().max(60).optional().default('')
});

export const generateCoverLetterSchema = z.object({
  resumeId: z.string().min(1).max(100),
  /**
   * Optional steering ("shorter", "mention my move to Toronto"). When
   * present together with `currentBody`, the model revises the current
   * draft instead of starting over.
   */
  instructions: z
    .string()
    .trim()
    .max(COVER_LETTER_MAX_INSTRUCTIONS)
    .optional()
    .default(''),
  /**
   * The letter on screen, possibly with unsaved edits. The AI rewrites
   * only its greeting and body; everything else the user set (letterhead,
   * recipient, closing…) is kept as it is.
   */
  content: z.unknown().optional(),
  todayLabel: z.string().max(60).optional().default('')
});

export type SaveCoverLetterInput = z.infer<typeof saveCoverLetterSchema>;
export type GenerateCoverLetterInput = z.infer<typeof generateCoverLetterSchema>;

/**
 * Split a stored body into paragraphs for rendering. A blank line (any
 * whitespace-only line) separates paragraphs; single newlines inside a
 * paragraph are kept, so a sign-off like "Sincerely,\nAlex" stays on
 * two lines.
 */
export function splitCoverLetterParagraphs(body: string): string[] {
  return body
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((p) => p.replace(/^\n+|\s+$/g, ''))
    .filter((p) => p.trim().length > 0);
}

/**
 * Clean the model's raw text before it is stored.
 *
 *  - strips a ``` fence the model may wrap the letter in;
 *  - strips a one-line preamble ("Here is your cover letter:");
 *  - strips Markdown emphasis (`**bold**`, `*italic*`, leading `#`),
 *    since the letter is plain text and asterisks would print;
 *  - collapses 3+ newlines to one blank line;
 *  - caps the length at `COVER_LETTER_MAX_CHARS`.
 *
 * Returns null when nothing usable is left.
 */
export function cleanCoverLetterOutput(raw: string): string | null {
  let text = raw.replace(/\r\n?/g, '\n').trim();
  if (!text) return null;

  const fence = text.match(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n```\s*$/);
  if (fence) text = fence[1].trim();

  const firstBreak = text.indexOf('\n');
  if (firstBreak > 0) {
    const firstLine = text.slice(0, firstBreak).trim();
    if (
      /^(here('|’)?s|here is|sure|certainly|below is)\b/i.test(firstLine) &&
      /[:!.]$/.test(firstLine)
    ) {
      text = text.slice(firstBreak + 1).trim();
    }
  }

  text = text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|[^*])\*(?!\s)([^*\n]+?)\*(?!\*)/g, '$1$2')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!text) return null;
  if (text.length > COVER_LETTER_MAX_CHARS) {
    text = text.slice(0, COVER_LETTER_MAX_CHARS).trimEnd();
  }
  return text;
}

/**
 * Seconds left before another generation is allowed, or 0.
 */
export function cooldownSecondsLeft(
  generatedAt: Date | null | undefined,
  now: Date = new Date()
): number {
  if (!generatedAt) return 0;
  const elapsed = now.getTime() - generatedAt.getTime();
  if (elapsed >= COVER_LETTER_COOLDOWN_MS || elapsed < 0) return 0;
  return Math.ceil((COVER_LETTER_COOLDOWN_MS - elapsed) / 1000);
}
