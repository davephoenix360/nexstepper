/**
 * Lifecycle email templates — welcome + two activation nudges.
 *
 * Pure functions: given a recipient name and the links to use, they
 * return `{ subject, html, text }`. No env, no DB, no Resend, so the
 * whole set is unit-testable and previewable (see
 * `scripts/preview-lifecycle-emails.ts`).
 *
 * Every lifecycle email carries an unsubscribe link in the footer.
 * Unlike the password-reset email these are not strictly
 * transactional, so Canada's CASL (and Gmail/Yahoo sender rules)
 * expect a working, no-login opt-out.
 *
 * Styling copies the reset-password email (inline styles, a single
 * 480px card) so every Nexstepper email looks like one family.
 */

export const LIFECYCLE_EMAIL_KINDS = ['welcome', 'no-resume', 'no-score'] as const;
export type LifecycleEmailKind = (typeof LIFECYCLE_EMAIL_KINDS)[number];

export type LifecycleEmailContent = {
  subject: string;
  html: string;
  text: string;
};

export type LifecycleTemplateInput = {
  name: string | null | undefined;
  /** Absolute URL of the page the call-to-action button opens. */
  ctaUrl: string;
  /** Absolute one-click unsubscribe URL for this recipient. */
  unsubscribeUrl: string;
};

type TemplateCopy = {
  subject: string;
  heading: string;
  paragraphs: string[];
  ctaLabel: string;
  /** Optional closing line under the button. */
  footnote?: string;
};

const COPY: Record<LifecycleEmailKind, TemplateCopy> = {
  welcome: {
    subject: 'Welcome to Nexstepper',
    heading: 'Welcome to Nexstepper',
    paragraphs: [
      'Thanks for signing up. Here is the fastest way to get value from Nexstepper:',
      '1. Import the resume you already have (PDF, Word or plain text) as your master resume.',
      '2. Paste a job description you care about and tailor a version for it.',
      '3. Read your ATS match score and fix the weakest items, with Scout’s help if you want it.',
      'Most people get their first score in under five minutes.'
    ],
    ctaLabel: 'Import my resume'
  },
  'no-resume': {
    subject: 'Your first resume takes about two minutes',
    heading: 'Pick up where you left off',
    paragraphs: [
      'You created a Nexstepper account but haven’t added a resume yet.',
      'Upload the resume you already have and we’ll turn it into an editable master resume. You don’t need to retype anything, and you can export a clean PDF for free.'
    ],
    ctaLabel: 'Import my resume'
  },
  'no-score': {
    subject: 'See how your resume scores against a real job',
    heading: 'Get your first match score',
    paragraphs: [
      'Your master resume is ready. The next step is the one that changes results: paste a job description you want and tailor a version for it.',
      'Nexstepper scores the tailored resume against the job across skills, experience, keywords and more, then shows you exactly which lines to strengthen. It never invents experience you don’t have.'
    ],
    ctaLabel: 'Tailor for a job',
    footnote: 'Tip: use a job you would genuinely apply to. The score is most useful when the role is real.'
  }
};

/** Exposed for tests (subject-line assertions without rendering). */
export function lifecycleSubject(kind: LifecycleEmailKind): string {
  return COPY[kind].subject;
}

export function buildLifecycleEmail(
  kind: LifecycleEmailKind,
  input: LifecycleTemplateInput
): LifecycleEmailContent {
  const copy = COPY[kind];
  const greeting = input.name?.trim() ? input.name.trim() : 'there';
  return {
    subject: copy.subject,
    html: renderHtml(copy, greeting, input),
    text: renderText(copy, greeting, input)
  };
}

function renderHtml(
  copy: TemplateCopy,
  greeting: string,
  { ctaUrl, unsubscribeUrl }: LifecycleTemplateInput
): string {
  const paragraphs = copy.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px 0;font-size:15px;line-height:1.5;color:#3f3f46;">${escapeHtml(p)}</p>`
    )
    .join('\n                ');
  const footnote = copy.footnote
    ? `<p style="margin:0 0 16px 0;font-size:13px;line-height:1.5;color:#71717a;">${escapeHtml(copy.footnote)}</p>`
    : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(copy.subject)}</title>
  </head>
  <body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f5;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="480" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:12px;padding:32px;">
            <tr>
              <td>
                <h1 style="margin:0 0 16px 0;font-size:20px;font-weight:600;color:#18181b;">
                  ${escapeHtml(copy.heading)}
                </h1>
                <p style="margin:0 0 16px 0;font-size:15px;line-height:1.5;color:#3f3f46;">
                  Hi ${escapeHtml(greeting)},
                </p>
                ${paragraphs}
                <p style="margin:8px 0 24px 0;">
                  <a href="${escapeHtml(ctaUrl)}"
                     style="display:inline-block;padding:12px 20px;background:#4f46e5;color:#ffffff;font-size:15px;font-weight:500;text-decoration:none;border-radius:8px;">
                    ${escapeHtml(copy.ctaLabel)}
                  </a>
                </p>
                ${footnote}
                <p style="margin:0;font-size:15px;line-height:1.5;color:#3f3f46;">
                  The Nexstepper team
                </p>
              </td>
            </tr>
          </table>
          <p style="margin:16px 0 0 0;font-size:12px;line-height:1.5;color:#a1a1aa;max-width:480px;">
            You’re getting this because you signed up for Nexstepper, an AI-assisted resume builder.
            <a href="${escapeHtml(unsubscribeUrl)}" style="color:#71717a;text-decoration:underline;">Unsubscribe from these tips</a>.
            Account emails such as password resets are not affected.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function renderText(
  copy: TemplateCopy,
  greeting: string,
  { ctaUrl, unsubscribeUrl }: LifecycleTemplateInput
): string {
  return [
    `Hi ${greeting},`,
    '',
    ...copy.paragraphs.flatMap((p) => [p, '']),
    `${copy.ctaLabel}: ${ctaUrl}`,
    '',
    ...(copy.footnote ? [copy.footnote, ''] : []),
    '- The Nexstepper team',
    '',
    '---',
    'You’re getting this because you signed up for Nexstepper.',
    `Unsubscribe from these tips: ${unsubscribeUrl}`
  ].join('\n');
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/`/g, '&#96;');
}
