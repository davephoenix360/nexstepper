import type { CSSProperties } from 'react';

import { cn } from '@/lib/utils';
import { splitCoverLetterParagraphs } from '@/lib/cover-letter/shared';
import type { CoverLetterContent, LetterLine } from '@/lib/cover-letter/document';
import { DOC_SIZES, exportStyleFor, type ExportStyle } from '@/lib/export/template-styles';

/**
 * The printable cover letter, laid out as a standard business letter:
 * letterhead → date → recipient → subject → greeting → body → closing
 * (sign-off, optional typed signature, name lines) → P.S.
 *
 * Plan: docs/plans/cover-letters.md
 *
 * Typography comes from the variant's template through the same
 * `EXPORT_STYLES` table the resume, the PDF and the Word export read
 * (font stack, name size and case, header rule, colours), so the letter
 * and the resume print as a matching pair. The variant's own print
 * settings (margin, paper size, font size, line height) apply through
 * the `.printable` CSS variables.
 *
 * Body-text elements carry `text-[11pt]`, the class the global print
 * rules re-point (with `!important`) at `--resume-font-size` and
 * `--resume-line-height`. The letterhead / closing lines and the
 * signature deliberately do NOT carry it, because they size themselves
 * in `em` from the inherited base size and the rule would flatten them.
 */

/** Handwriting faces most systems ship; `cursive` is the last resort. */
export const SIGNATURE_FONT_STACK =
  "'Segoe Script', 'Brush Script MT', 'Snell Roundhand', 'Apple Chancery', 'URW Chancery L', cursive";

const hex = (c?: string) => (c ? `#${c}` : undefined);

/** Inline style for one letterhead / closing line, by its style. */
export function letterLineStyle(
  line: Pick<LetterLine, 'style'>,
  style: ExportStyle,
  where: 'letterhead' | 'closing'
): CSSProperties {
  switch (line.style) {
    case 'name':
      return where === 'letterhead'
        ? {
            fontSize: `${style.name.sizeEm}em`,
            fontWeight: style.name.bold ? 700 : 400,
            textTransform: style.name.allCaps ? 'uppercase' : undefined,
            fontVariant: style.name.smallCaps ? 'small-caps' : undefined,
            lineHeight: 1.1,
            color: '#18181b'
          }
        : { fontWeight: 700 };
    case 'title':
      return {
        fontSize: where === 'letterhead' ? `${DOC_SIZES.headline}em` : undefined,
        textTransform: style.headline.allCaps ? 'uppercase' : undefined,
        fontStyle: style.headline.italic ? 'italic' : undefined,
        letterSpacing: style.headline.allCaps ? '0.04em' : undefined,
        color: '#3f3f46'
      };
    case 'muted':
      return { fontSize: `${DOC_SIZES.small}em`, color: hex(style.contactColor) ?? '#52525b' };
    default:
      return {};
  }
}

function Lines({
  lines,
  style,
  where,
  className
}: {
  lines: LetterLine[];
  style: ExportStyle;
  where: 'letterhead' | 'closing';
  className?: string;
}) {
  const visible = lines.filter((l) => l.text.trim());
  if (visible.length === 0) return null;
  return (
    <div className={className}>
      {visible.map((l) => (
        <p
          key={l.id}
          // No `text-[11pt]` here: the print rule that re-points it is
          // `!important` and would flatten the name's size.
          className="whitespace-pre-line leading-snug"
          style={letterLineStyle(l, style, where)}
          data-line-style={l.style}
        >
          {l.text}
        </p>
      ))}
    </div>
  );
}

export function CoverLetterDocument({
  content,
  templateId,
  todayLabel,
  style: cssVars
}: {
  content: CoverLetterContent;
  templateId: string | undefined | null;
  /** Printed when the date block is on and has no custom text. */
  todayLabel?: string;
  style?: CSSProperties;
}) {
  const style = exportStyleFor(templateId);
  const paragraphs = splitCoverLetterParagraphs(content.body);
  const { letterhead, closing } = content;
  const dateText = content.date.text.trim() || todayLabel || '';
  const alignClass =
    letterhead.align === 'center'
      ? 'text-center'
      : letterhead.align === 'right'
        ? 'text-right'
        : 'text-left';

  const hasLetterhead = letterhead.lines.some((l) => l.text.trim());
  const signature =
    closing.signature.style === 'script' ? closing.signature.text.trim() : '';

  return (
    <div
      className="printable bg-white text-zinc-900 shadow-sm print:shadow-none"
      style={cssVars}
      data-testid="cover-letter-document"
    >
      <article
        className="mx-auto w-full max-w-[var(--resume-paper-width)] p-[var(--resume-margin)] print:max-w-none print:p-0"
        style={{ fontFamily: style.fontStack }}
        data-template={style.id}
      >
        {hasLetterhead ? (
          <header
            className={cn('mb-[1.6em] pb-[0.6em]', alignClass)}
            style={
              letterhead.divider
                ? {
                    borderBottom: `${Math.max(1, (style.headerRule?.sizeEighths ?? 6) / 6)}px solid ${
                      hex(style.headerRule?.color) ?? '#d4d4d8'
                    }`
                  }
                : undefined
            }
            data-testid="cover-letter-letterhead"
          >
            <Lines lines={letterhead.lines} style={style} where="letterhead" className="space-y-[0.15em]" />
          </header>
        ) : null}

        {content.date.show && dateText ? (
          // Today's date is computed in the browser's locale, so it can
          // differ from the server render by design.
          <p className="mb-[1.2em] text-[11pt]" suppressHydrationWarning>
            {dateText}
          </p>
        ) : null}

        {content.recipient.show && content.recipient.text.trim() ? (
          <p className="mb-[1.2em] whitespace-pre-line text-[11pt]" data-testid="cover-letter-recipient">
            {content.recipient.text.trim()}
          </p>
        ) : null}

        {content.subject.show && content.subject.text.trim() ? (
          <p className="mb-[1.2em] text-[11pt] font-semibold" data-testid="cover-letter-subject">
            {content.subject.text.trim()}
          </p>
        ) : null}

        {content.greeting.trim() ? (
          <p className="mb-[1em] text-[11pt]">{content.greeting.trim()}</p>
        ) : null}

        {paragraphs.length > 0 ? (
          <div className="space-y-[0.9em]">
            {paragraphs.map((p, i) => (
              <p
                key={i}
                className="whitespace-pre-line text-[11pt] leading-[var(--resume-line-height)]"
                data-testid="cover-letter-paragraph"
              >
                {p}
              </p>
            ))}
          </div>
        ) : (
          <p className="text-[11pt] italic text-zinc-400 print:hidden">
            Your letter will appear here. Generate a draft or type it in the editor.
          </p>
        )}

        <div className="mt-[1.4em] break-inside-avoid" data-testid="cover-letter-closing">
          {closing.signOff.trim() ? <p className="text-[11pt]">{closing.signOff.trim()}</p> : null}
          {signature ? (
            <p
              className="mt-[0.4em]"
              style={{ fontFamily: SIGNATURE_FONT_STACK, fontSize: '1.9em', lineHeight: 1.2 }}
              data-testid="cover-letter-signature"
            >
              {signature}
            </p>
          ) : (
            // Room for a handwritten signature on a printed copy.
            <div className="h-[1.8em]" aria-hidden="true" />
          )}
          <Lines lines={closing.lines} style={style} where="closing" className="space-y-[0.1em]" />
        </div>

        {content.postscript.show && content.postscript.text.trim() ? (
          <p className="mt-[1.6em] whitespace-pre-line text-[11pt]" data-testid="cover-letter-postscript">
            {content.postscript.text.trim()}
          </p>
        ) : null}
      </article>
    </div>
  );
}
