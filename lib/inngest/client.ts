import { Inngest, eventType } from 'inngest';

// Define events as TypeScript types — Inngest v4 uses `eventType()` helper
// instead of an EventSchemas registry. See:
// https://www.inngest.com/docs/learn/scheduling
export type AppEvents = {
  'app/test': { data: { message: string } };
};

export const inngest = new Inngest({
  id: 'nexstepper'
});

/**
 * Test event used during Phase 0 to verify the Inngest dev server connection.
 * Safe to delete once real events land in Phase 1.
 */
export const testEvent = inngest.createFunction(
  { id: 'test-event', triggers: [eventType('app/test')] },
  async ({ event, step }) => {
    await step.run('echo', async () => event.data.message);
    return { echoed: event.data.message, at: new Date().toISOString() };
  }
);

/**
 * Daily job-tracker follow-up reminders (Dec 2026).
 *
 * Runs once a day at 14:00 UTC (morning across North America, afternoon
 * in Europe). Emails each user one digest of the tracked jobs whose
 * follow-up date has passed. Plan: docs/plans/job-application-tracker.md
 *
 * Lives in this file so it is served by the EXISTING `/api/inngest`
 * route: no new route, no new Serverless Function (AGENTS.md #9).
 */
export const followUpReminders = inngest.createFunction(
  {
    id: 'follow-up-reminders',
    triggers: [{ cron: '0 14 * * *' }]
  },
  async ({ step }) => {
    return step.run('send-due-reminders', async () => {
      const { resend, sendEmail } = await import('@/lib/email/resend');
      if (!resend) {
        // Without Resend we would mark rows reminded without sending.
        console.warn('[follow-up] RESEND_API_KEY not set; skipping run.');
        return { skipped: true };
      }
      const { listDueFollowUps, markFollowUpsReminded } = await import(
        '@/lib/db/queries'
      );
      const { sendDueFollowUpReminders } = await import(
        '@/lib/applications/follow-up-reminders'
      );
      const { absoluteUrl } = await import('@/lib/site');
      const { trackServer } = await import('@/lib/posthog/server');
      const { PostHogEvents } = await import('@/lib/posthog/events');

      return sendDueFollowUpReminders({
        listDue: (now) => listDueFollowUps(now),
        sendEmail: async (msg) => {
          const res = await sendEmail(msg);
          // Resend reports failures in the result, not by throwing.
          if (res && 'error' in res && res.error) {
            throw new Error(String(res.error.message ?? res.error));
          }
          return res;
        },
        markReminded: markFollowUpsReminded,
        track: (userId, row) =>
          trackServer(userId, PostHogEvents.FOLLOW_UP_REMINDER_SENT, {
            applicationId: row.applicationId,
            status: row.status
          }),
        trackerUrl: absoluteUrl('/dashboard/applications'),
        now: new Date()
      });
    });
  }
);

export const functions = [testEvent, followUpReminders];