# Plan: activation and lifecycle email

Status: built on `claude/project-thread-7ttcws`, not merged. Growth report item 9.

## Objective
Get more new signups to their first ATS score, the activation moment, with a
short email sequence driven by what each user has actually done.

## User-visible behavior
| When | Email | Sent only if |
|---|---|---|
| Right after signup | Welcome: import → tailor → score, button to the resume library | Always (unless junk or opted out) |
| Day 1 | "Your first resume takes about two minutes" | Still no master resume |
| Day 3 | "See how your resume scores against a real job" | Has a master resume but no scored variant |

Each email has a footer unsubscribe link and a `List-Unsubscribe` header. The
link works without signing in, sets `user.lifecycle_emails_opt_out`, and lands
on the static `/email-unsubscribed` page. Password-reset email is unaffected.

## Scope (in)
- New signups only (email+password and Google), via Better Auth's
  `databaseHooks.user.create.after` → Inngest event `app/user.signed-up`.
- Junk filter: Gmail dot-trick addresses (3+ dots) and random-case
  single-token names are never emailed (`lib/email/lifecycle/junk.ts`).
- Safety switch `LIFECYCLE_EMAILS_MODE` (`log` by default, `send`, `off`) and
  `LIFECYCLE_EMAILS_REDIRECT_TO`. Outside production, `send` without a
  redirect address only logs.

## Non-goals
- No backfill: existing accounts (including ~130 bot accounts) never enter
  the sequence.
- "Variant never printed" nudge: printing is not recorded server-side today.
- "Follow-up due" nudge: needs the job tracker (growth report item 1).
- Sample resume on signup: separate change.

## Architecture
- `lib/email/lifecycle/templates.ts`: pure HTML + text builders.
- `decide.ts`: pure send/skip rule over a fresh snapshot of the user.
- `delivery.ts`: pure mode/redirect resolution.
- `run.ts`: one step (load → decide → render → deliver), dependencies injected.
- `queries.ts`: snapshot read + opt-out write.
- `auth-plugin.ts`: unsubscribe endpoint on the existing `/api/auth/*`
  function, so no new Serverless Function (AGENTS.md principle 9). The
  build's route table is unchanged apart from the static `/email-unsubscribed`.
- `lib/inngest/lifecycle.ts`: `lifecycle-onboarding` function (step.run +
  step.sleep), idempotent per user. Resend idempotency key
  `lifecycle:<kind>:<userId>` stops retried steps from double-sending.
- Inngest payloads carry the user id only, never an email address.

## DB / schema
Migration `0016_lifecycle_email_opt_out.sql`: `user.lifecycle_emails_opt_out boolean
not null default false`. Additive; Better Auth never writes it.

## Dependencies
None new. Env vars: `LIFECYCLE_EMAILS_MODE`, `LIFECYCLE_EMAILS_REDIRECT_TO`
(see `.env.example`). Production also needs `INNGEST_EVENT_KEY` /
`INNGEST_SIGNING_KEY` and the app synced in Inngest Cloud.

## Risks
- Resend Free is 100 emails/day; a signup spike would hit it (sends fail and
  Inngest retries).
- An email security scanner that follows links could trigger the one-click
  unsubscribe. The only effect is that the user stops getting tips.
- The junk heuristic could skip a real person with an unusual Gmail address.
  The cost is one missing welcome email.

## Test plan
- Unit: `tests/unit/email/lifecycle/*` (templates, junk, token, decide,
  delivery, run, unsubscribe endpoint).
- Local end-to-end (done on 2026-12-12 with local Postgres + Inngest dev
  server): a real signup's welcome step returned `sent` (to the redirect
  address), a bot-shaped signup returned `skipped: junk-signup`, the
  unsubscribe link flipped the flag and redirected, a bad token redirected to
  `?status=invalid` and changed nothing.

### Try it locally
1. `pnpm db:migrate` (dev database).
2. `npx inngest-cli@latest dev -u http://localhost:3000/api/inngest`
3. In `.env.local`: `INNGEST_DEV=1`, `LIFECYCLE_EMAILS_MODE=send`,
   `LIFECYCLE_EMAILS_REDIRECT_TO=<your inbox>`.
4. `pnpm dev`, sign up a test account, and watch the run at
   http://localhost:8288. To skip the waits, use "Rerun" from a step or
   temporarily shorten the `step.sleep` durations.

## Rollout
1. Merge with `LIFECYCLE_EMAILS_MODE` unset: emails are only logged.
2. Confirm the Inngest app shows `lifecycle-onboarding`, and check a few
   real signups' logged decisions.
3. Set `LIFECYCLE_EMAILS_MODE=send` in Vercel production.

## Rollback
Set `LIFECYCLE_EMAILS_MODE=off`. The migration is additive and can stay.

## Acceptance criteria
- [ ] Production signup receives the welcome email within a minute.
- [ ] Unsubscribe link works from a real inbox.
- [ ] PostHog `lifecycle_email` events show sent/skipped counts per kind.
