import type { DueFollowUp } from '@/lib/db/queries';
import {
  buildFollowUpHtml,
  buildFollowUpSubject,
  buildFollowUpText
} from '@/lib/email/follow-up-reminder';

/**
 * The follow-up reminder run, with its side effects injected so it is
 * testable without a database, Resend, or Inngest. The Inngest cron in
 * `lib/inngest/client.ts` wires the real dependencies.
 *
 * One email per user (a digest of every due job), at most
 * `maxEmails` emails per run, so a backlog can never blow through
 * Resend's free-tier daily quota (100/day). Users past the cap stay
 * unreminded and go out on the next run.
 *
 * A row is marked reminded only after its email was accepted, so a
 * failed send is retried next run instead of silently dropped.
 */

export const MAX_REMINDER_EMAILS_PER_RUN = 80;

export type FollowUpReminderDeps = {
  listDue: (now: Date) => Promise<DueFollowUp[]>;
  sendEmail: (msg: {
    to: string;
    subject: string;
    html: string;
    text: string;
  }) => Promise<unknown>;
  markReminded: (applicationIds: string[], at: Date) => Promise<void>;
  track?: (userId: string, row: DueFollowUp) => void;
  trackerUrl: string;
  now: Date;
  maxEmails?: number;
};

export type FollowUpReminderResult = {
  emailsSent: number;
  applicationsReminded: number;
  failed: number;
  deferred: number;
};

/** Group due rows by user, keeping each user's rows oldest-first. */
export function groupDueByUser(rows: DueFollowUp[]): DueFollowUp[][] {
  const byUser = new Map<string, DueFollowUp[]>();
  for (const row of rows) {
    const list = byUser.get(row.userId) ?? [];
    list.push(row);
    byUser.set(row.userId, list);
  }
  return [...byUser.values()];
}

export async function sendDueFollowUpReminders(
  deps: FollowUpReminderDeps
): Promise<FollowUpReminderResult> {
  const max = deps.maxEmails ?? MAX_REMINDER_EMAILS_PER_RUN;
  const groups = groupDueByUser(await deps.listDue(deps.now));
  const result: FollowUpReminderResult = {
    emailsSent: 0,
    applicationsReminded: 0,
    failed: 0,
    deferred: Math.max(0, groups.length - max)
  };

  for (const group of groups.slice(0, max)) {
    const first = group[0];
    const args = {
      name: first.userName,
      items: group,
      trackerUrl: deps.trackerUrl,
      now: deps.now
    };
    try {
      await deps.sendEmail({
        to: first.userEmail,
        subject: buildFollowUpSubject(group),
        html: buildFollowUpHtml(args),
        text: buildFollowUpText(args)
      });
    } catch (err) {
      console.error('[follow-up] send failed for user', first.userId, err);
      result.failed += 1;
      continue;
    }
    await deps.markReminded(
      group.map((r) => r.applicationId),
      deps.now
    );
    for (const row of group) deps.track?.(row.userId, row);
    result.emailsSent += 1;
    result.applicationsReminded += group.length;
  }

  return result;
}
