# Job application tracker — Plan

## Objective
Give users a place to track every job they apply to, which tailored
resume they sent, and when to follow up. The retention hook from the
Dec 2026 growth research: competitors give the tracker away free because
it brings users back every day.

## User-visible behavior
- New sidebar item **Applications** → `/dashboard/applications`.
- A five-column board: Saved, Applied, Interviewing (screening +
  interviewing), Offer, Closed (accepted, rejected, withdrawn).
- "Track a job" dialog: title, company, posting link, status, resume
  sent (any variant, with its ATS score), applied date, follow-up date,
  notes. No JD paste and no AI call, so adding a job is instant.
- Each card: link to the posting, link to the variant with its score,
  the follow-up date (amber when due), and a status picker.
- A "follow-ups due" strip with **Snooze 3 days** and **I followed up**
  (next reminder a week out).
- A daily email (14:00 UTC) listing each user's due follow-ups, one
  digest per user.

## Rules (all in `lib/applications/tracker.ts`)
1. Moving a job to Applied with no follow-up date schedules one 7 days
   after the applied date.
2. An explicit date, or clearing it, always wins.
3. Closing a job (accepted / rejected / withdrawn) clears its reminder.
4. Changing the date re-arms the email (`follow_up_reminded_at = null`),
   so each date sends at most one email.
5. Saved and closed jobs never show as due.

## DB / schema
Migration `0017_job_tracker_follow_ups`: three nullable columns on `applications`
(`resume_id` FK → resumes, `on delete set null`; `follow_up_at`;
`follow_up_reminded_at`) and an index on `follow_up_at`. Purely
additive: no existing row changes.

The variant's score is not copied onto the application. The page reads
it from `listResumes`, the same resolver the resume list uses
(AGENTS.md principle #10).

## Reminders
`followUpReminders` Inngest cron, served by the existing `/api/inngest`
route (no new function). Caps at 80 emails a run to stay under Resend's
free 100/day; overflow goes next day. A row is marked reminded only
after Resend accepts the email. Skips the run if Resend isn't
configured.

## Risks
- Inngest must be synced with the production app for the cron to run.
- Dynamic routes go from 16 to 17. Vercel's Hobby cap is 12 functions
  after grouping; the PR's preview deployment is the check.

## Not in this slice
Drag-and-drop between columns, "Track this job" from the variant editor,
attaching a JD to a tracked job, per-user email opt-out setting,
Free/Pro limits on tracked jobs.
