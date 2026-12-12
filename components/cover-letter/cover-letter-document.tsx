import type { CSSProperties } from 'react';

import { cn } from '@/lib/utils';
import { splitCoverLetterParagraphs } from '@/lib/cover-letter/shared';
import {
  EXECUTIVE_TEMPLATE_META,
  JAKE_TEMPLATE_META
} from '@/components/resume-templates/meta';
import type { ResumeData } from '@/lib/resume-schema';

/**
 * The printable cover letter — letterhead + body, at paper size.
 *
 * Plan: docs/plans/cover-letters.md
 *
 * Styled to sit beside the variant's resume: the serif templates
 * (Executive, Jake) get a serif letter, the rest a sans letter, and
 * the variant's own print settings (margin, paper size, font size,
 * line height) apply through the same `.printable` CSS variables the
 * resume uses, so the two pages print as a matching pair.
 *
 * The body paragraphs carry `text-[11pt]`, which is the class the
 * global print rules re-point at `--resume-font-size`, so the
 * variant's font-size control moves the letter too.
 *
 * Pure render: the letterhead comes from the resume's `basics`, so a
 * fix to the resume header fixes the letter.
 */
export function letterFontClass(templateId: string | undefined | null): string {
  return templateId === EXECUTIVE_TEMPLATE_META.id || templateId === JAKE_TEMPLATE_META.id
    ? 'font-serif'
    : 'font-sans';
}

export function letterContactLine(basics: ResumeData['sections']['basics']): string {
  const place = [basics.location?.city, basics.location?.region]
    .map((v) => (v ?? '').trim())
    .filter(Boolean)
    .join(', ');
  return [basics.email, basics.phone, basics.url, place]
    .map((v) => (v ?? '').trim())
    .filter(Boolean)
    .join(' · ');
}

export function CoverLetterDocument({
  basics,
  templateId,
  body,
  dateLabel,
  style
}: {
  basics: ResumeData['sections']['basics'];
  templateId: string | undefined | null;
  body: string;
  /** Rendered under the letterhead; omitted when empty. */
  dateLabel?: string;
  style?: CSSProperties;
}) {
  const paragraphs = splitCoverLetterParagraphs(body);
  const contact = letterContactLine(basics);

  return (
    <div
      className="printable bg-white text-zinc-900 shadow-sm print:shadow-none"
      style={style}
      data-testid="cover-letter-document"
    >
      <article
        className={cn(
          'mx-auto w-full max-w-[var(--resume-paper-width)] p-[var(--resume-margin)] print:max-w-none print:p-0',
          letterFontClass(templateId)
        )}
      >
        <header className="mb-6 border-b border-zinc-300 pb-3">
          {basics.name ? (
            <h1 className="text-[20pt] font-semibold leading-tight tracking-tight">
              {basics.name}
            </h1>
          ) : null}
          {basics.label ? (
            <p className="text-[11pt] text-zinc-700">{basics.label}</p>
          ) : null}
          {contact ? (
            <p className="mt-1 text-[10pt] text-zinc-600">{contact}</p>
          ) : null}
        </header>

        {dateLabel ? (
          // The date is computed in the browser's locale and time zone,
          // so it can differ from the server render by design.
          <p className="mb-5 text-[11pt]" suppressHydrationWarning>
            {dateLabel}
          </p>
        ) : null}

        {paragraphs.length > 0 ? (
          <div className="space-y-4">
            {paragraphs.map((p, i) => (
              <p
                key={i}
                className="whitespace-pre-line text-[11pt] leading-[var(--resume-line-height)]"
              >
                {p}
              </p>
            ))}
          </div>
        ) : (
          <p className="text-[11pt] italic text-zinc-400 print:hidden">
            Your letter will appear here.
          </p>
        )}
      </article>
    </div>
  );
}
