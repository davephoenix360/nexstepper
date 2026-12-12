import { z } from 'zod';

import { exportStyleFor } from '@/lib/export/template-styles';
import type { ResumeData } from '@/lib/resume-schema';

import { COVER_LETTER_MAX_CHARS } from './shared';

/**
 * The structured cover letter — a standard business letter, in order:
 *
 *   letterhead   name, headline, contact lines (editable, reorderable, add/remove)
 *   date         today by default, or any text
 *   recipient    "Hiring Manager / Acme Corp / address" (optional)
 *   subject      "Re: Application for …" (optional)
 *   greeting     "Dear Hiring Manager,"
 *   body         the paragraphs (the part the AI writes)
 *   closing      sign-off, optional typed signature, then lines under it
 *                (name, title, phone… editable, reorderable, add/remove)
 *   postscript   P.S. / enclosures (optional)
 *
 * Plan: docs/plans/cover-letters.md §"Document structure".
 *
 * Pure and client-safe: the editor, the printable document, the server
 * actions and the tests all import it.
 */

export const LETTER_LINE_STYLES = ['name', 'title', 'text', 'muted'] as const;
export type LetterLineStyle = (typeof LETTER_LINE_STYLES)[number];

export const LETTER_LINE_STYLE_LABELS: Record<LetterLineStyle, string> = {
  name: 'Name (large)',
  title: 'Headline',
  text: 'Normal',
  muted: 'Small, grey'
};

export const MAX_LETTER_LINES = 12;
const MAX_LINE_CHARS = 300;

export const letterLineSchema = z.object({
  id: z.string().min(1).max(64),
  text: z.string().max(MAX_LINE_CHARS),
  style: z.enum(LETTER_LINE_STYLES)
});
export type LetterLine = z.infer<typeof letterLineSchema>;

const toggledText = (max: number) =>
  z.object({ show: z.boolean(), text: z.string().max(max) });

export const coverLetterContentSchema = z.object({
  version: z.literal(1),
  letterhead: z.object({
    lines: z.array(letterLineSchema).max(MAX_LETTER_LINES),
    align: z.enum(['left', 'center', 'right']),
    divider: z.boolean()
  }),
  /** `text` empty = print today's date. */
  date: toggledText(100),
  recipient: toggledText(600),
  subject: toggledText(200),
  greeting: z.string().max(200),
  body: z.string().max(COVER_LETTER_MAX_CHARS),
  closing: z.object({
    signOff: z.string().max(100),
    signature: z.object({
      /** 'script' prints `text` in a handwriting face above the lines. */
      style: z.enum(['none', 'script']),
      text: z.string().max(100)
    }),
    lines: z.array(letterLineSchema).max(MAX_LETTER_LINES)
  }),
  postscript: toggledText(1_000)
});
export type CoverLetterContent = z.infer<typeof coverLetterContentSchema>;

/** Parse stored JSONB; anything malformed is treated as absent. */
export function coerceCoverLetterContent(raw: unknown): CoverLetterContent | null {
  const parsed = coverLetterContentSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

let lineCounter = 0;
/** A line id unique within a letter. Not a secret; just a React / dnd key. */
export function newLineId(): string {
  lineCounter += 1;
  return `l${Date.now().toString(36)}${lineCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

type Basics = ResumeData['sections']['basics'];

/** "email · phone · website", only the parts that are filled. */
export function contactLineFrom(basics: Basics): string {
  return [basics.email, basics.phone, basics.url]
    .map((v) => (v ?? '').trim())
    .filter(Boolean)
    .join(' · ');
}

export function locationLineFrom(basics: Basics): string {
  return [basics.location?.address, basics.location?.city, basics.location?.region]
    .map((v) => (v ?? '').trim())
    .filter(Boolean)
    .join(', ');
}

/** The letterhead lines a resume's basics produce. Empty parts are skipped. */
export function letterheadLinesFrom(basics: Basics): LetterLine[] {
  const lines: LetterLine[] = [];
  const push = (text: string, style: LetterLineStyle) => {
    if (text.trim()) lines.push({ id: newLineId(), text: text.trim(), style });
  };
  push(basics.name ?? '', 'name');
  push(basics.label ?? '', 'title');
  push(contactLineFrom(basics), 'muted');
  push(locationLineFrom(basics), 'muted');
  return lines;
}

export function defaultGreeting(company?: string | null): string {
  const c = company?.trim();
  return c ? `Dear ${c} Hiring Team,` : 'Dear Hiring Manager,';
}

/**
 * A fresh letter for a variant: letterhead from the resume, today's
 * date, a recipient block naming the company, standard greeting and
 * sign-off. The template decides the letterhead alignment and divider
 * so the letter matches the resume it goes with.
 */
export function defaultCoverLetterContent({
  basics,
  templateId,
  jobTitle,
  company,
  body = ''
}: {
  basics: Basics;
  templateId?: string | null;
  jobTitle?: string | null;
  company?: string | null;
  body?: string;
}): CoverLetterContent {
  const style = exportStyleFor(templateId);
  const c = company?.trim() ?? '';
  const t = jobTitle?.trim() ?? '';
  return {
    version: 1,
    letterhead: {
      lines: letterheadLinesFrom(basics),
      align: style.headerAlign,
      divider: Boolean(style.headerRule)
    },
    date: { show: true, text: '' },
    recipient: { show: true, text: ['Hiring Manager', c].filter(Boolean).join('\n') },
    subject: { show: false, text: t ? `Re: Application for ${t}` : 'Re: Application' },
    greeting: defaultGreeting(c),
    body,
    closing: {
      signOff: 'Sincerely,',
      signature: { style: 'none', text: basics.name?.trim() ?? '' },
      lines: basics.name?.trim()
        ? [{ id: newLineId(), text: basics.name.trim(), style: 'text' }]
        : []
    },
    postscript: { show: false, text: '' }
  };
}

const GREETING_RE = /^(dear|hello|hi|to whom|greetings)\b[^\n]{0,120}[,:]?$/i;
const SIGN_OFF_RE =
  /^(sincerely|best regards|kind regards|warm regards|regards|best|respectfully|thank you|thanks|yours (?:truly|sincerely|faithfully)|with appreciation)[,.!]?$/i;

/**
 * Split a whole letter (AI output, or a legacy plain-text letter) into
 * the parts the structured document owns:
 *
 *   - a leading greeting paragraph ("Dear Hiring Manager,") → `greeting`
 *   - a trailing sign-off + name ("Sincerely,\nAlex") → dropped, because
 *     the closing block owns it
 *   - everything else → `body`
 */
export function splitLetterText(text: string): { greeting: string | null; body: string } {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  let greeting: string | null = null;
  if (paragraphs.length > 0) {
    const firstLines = paragraphs[0].split('\n');
    if (GREETING_RE.test(firstLines[0].trim())) {
      greeting = firstLines[0].trim();
      const rest = firstLines.slice(1).join('\n').trim();
      if (rest) paragraphs[0] = rest;
      else paragraphs.shift();
    }
  }

  // Trailing sign-off: either its own paragraph ("Sincerely,\nAlex") or
  // the last lines of the final paragraph.
  if (paragraphs.length > 0) {
    const last = paragraphs[paragraphs.length - 1].split('\n');
    const idx = last.findIndex((l) => SIGN_OFF_RE.test(l.trim()));
    if (idx >= 0 && last.length - idx <= 4) {
      const kept = last.slice(0, idx).join('\n').trim();
      if (kept) paragraphs[paragraphs.length - 1] = kept;
      else paragraphs.pop();
    }
  }

  return { greeting, body: paragraphs.join('\n\n') };
}

/** Today's date the way a letter writes it, e.g. "December 12, 2026". */
export function formatLetterDate(date: Date, locale?: string): string {
  return date.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' });
}

/**
 * The whole letter as plain text, in print order. Stored in
 * `cover_letters.body` so the data export and any plain-text consumer
 * get a readable letter without understanding the structure.
 */
export function coverLetterToPlainText(
  content: CoverLetterContent,
  todayLabel: string
): string {
  const blocks: string[] = [];
  const head = content.letterhead.lines.map((l) => l.text.trim()).filter(Boolean);
  if (head.length) blocks.push(head.join('\n'));
  if (content.date.show) blocks.push(content.date.text.trim() || todayLabel);
  if (content.recipient.show && content.recipient.text.trim()) {
    blocks.push(content.recipient.text.trim());
  }
  if (content.subject.show && content.subject.text.trim()) blocks.push(content.subject.text.trim());
  if (content.greeting.trim()) blocks.push(content.greeting.trim());
  if (content.body.trim()) blocks.push(content.body.trim());

  const closing: string[] = [];
  if (content.closing.signOff.trim()) closing.push(content.closing.signOff.trim());
  if (content.closing.signature.style === 'script' && content.closing.signature.text.trim()) {
    closing.push(content.closing.signature.text.trim());
  }
  for (const l of content.closing.lines) if (l.text.trim()) closing.push(l.text.trim());
  if (closing.length) blocks.push(closing.join('\n'));

  if (content.postscript.show && content.postscript.text.trim()) {
    blocks.push(content.postscript.text.trim());
  }
  return blocks.join('\n\n').slice(0, COVER_LETTER_MAX_CHARS * 2);
}

/** Move one item in a list (for drag-and-drop and keyboard reordering). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) {
    return [...list];
  }
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
