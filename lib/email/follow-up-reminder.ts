import { STATUS_LABELS, asApplicationStatus } from '@/lib/applications/tracker';

/**
 * Follow-up reminder email — one email per user per run, listing every
 * tracked job whose follow-up date has passed. One digest instead of
 * one email per job keeps us well inside Resend's free daily quota and
 * keeps the user's inbox quiet.
 *
 * Plan: docs/plans/job-application-tracker.md
 */

export type FollowUpEmailItem = {
  jobTitle: string;
  company: string | null;
  status: string;
  appliedAt: Date | null;
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function jobLabel(item: FollowUpEmailItem): string {
  return item.company ? `${item.jobTitle} at ${item.company}` : item.jobTitle;
}

function daysAgo(date: Date, now: Date): number {
  return Math.max(
    0,
    Math.floor((now.getTime() - date.getTime()) / (24 * 60 * 60 * 1000))
  );
}

function detail(item: FollowUpEmailItem, now: Date): string {
  const status = STATUS_LABELS[asApplicationStatus(item.status)];
  if (!item.appliedAt) return status;
  const d = daysAgo(item.appliedAt, now);
  return `${status} · applied ${d === 0 ? 'today' : d === 1 ? '1 day ago' : `${d} days ago`}`;
}

export function buildFollowUpSubject(items: FollowUpEmailItem[]): string {
  if (items.length === 1) return `Time to follow up: ${jobLabel(items[0])}`;
  return `Time to follow up on ${items.length} applications`;
}

export function buildFollowUpHtml({
  name,
  items,
  trackerUrl,
  now
}: {
  name: string | null | undefined;
  items: FollowUpEmailItem[];
  trackerUrl: string;
  now: Date;
}): string {
  const greeting = name?.trim() ? name.trim() : 'there';
  const rows = items
    .map(
      (item) => `
                <li style="margin:0 0 12px 0;">
                  <strong style="color:#18181b;">${escapeHtml(jobLabel(item))}</strong><br />
                  <span style="font-size:13px;color:#71717a;">${escapeHtml(detail(item, now))}</span>
                </li>`
    )
    .join('');
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(buildFollowUpSubject(items))}</title>
  </head>
  <body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f5;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="480" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:12px;padding:32px;">
            <tr>
              <td>
                <h1 style="margin:0 0 16px 0;font-size:20px;font-weight:600;color:#18181b;">
                  Time to follow up
                </h1>
                <p style="margin:0 0 16px 0;font-size:15px;line-height:1.5;color:#3f3f46;">
                  Hi ${escapeHtml(greeting)},
                </p>
                <p style="margin:0 0 16px 0;font-size:15px;line-height:1.5;color:#3f3f46;">
                  You asked us to remind you about ${items.length === 1 ? 'this application' : 'these applications'}.
                  A short, friendly note to the recruiter or hiring manager keeps you on their radar.
                </p>
                <ul style="margin:0 0 24px 0;padding-left:20px;font-size:15px;line-height:1.4;">${rows}
                </ul>
                <p style="margin:0 0 24px 0;">
                  <a href="${escapeHtml(trackerUrl)}"
                     style="display:inline-block;padding:12px 20px;background:#4f46e5;color:#ffffff;font-size:15px;font-weight:500;text-decoration:none;border-radius:8px;">
                    Open your tracker
                  </a>
                </p>
                <hr style="border:none;border-top:1px solid #e4e4e7;margin:24px 0;" />
                <p style="margin:0;font-size:13px;line-height:1.5;color:#71717a;">
                  You get this email because these jobs have a follow-up date in your
                  Nexstepper tracker. Clear the date on a job to stop its reminders.
                </p>
              </td>
            </tr>
          </table>
          <p style="margin:16px 0 0 0;font-size:12px;color:#a1a1aa;">
            Nexstepper · AI-assisted resume builder
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildFollowUpText({
  name,
  items,
  trackerUrl,
  now
}: {
  name: string | null | undefined;
  items: FollowUpEmailItem[];
  trackerUrl: string;
  now: Date;
}): string {
  const greeting = name?.trim() ? name.trim() : 'there';
  return [
    `Hi ${greeting},`,
    '',
    `You asked us to remind you about ${items.length === 1 ? 'this application' : 'these applications'}:`,
    '',
    ...items.map((item) => `- ${jobLabel(item)} (${detail(item, now)})`),
    '',
    `Open your tracker: ${trackerUrl}`,
    '',
    'You get this email because these jobs have a follow-up date in your Nexstepper tracker. Clear the date on a job to stop its reminders.',
    '',
    '- Nexstepper'
  ].join('\n');
}
