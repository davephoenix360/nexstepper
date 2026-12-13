# Pro packaging (Dec 2026)

Pro stays at CA$5/month (live Stripe price unchanged). Until now Pro
differed from Free only in chat. This change makes the new features
part of what Pro sells.

## What each plan gets

| Feature | Free | Pro |
| --- | --- | --- |
| Resumes, templates, scoring, share links | yes | yes |
| Print / Save as PDF, plain-text (.txt) download | yes | yes |
| AI chat | 20 Pro-model turns/day, then free models | 500K tokens/day |
| AI cover letters | 1 variant (and unlimited revisions of it) | unlimited |
| Hand-written cover letters (type, save, print) | yes | yes |
| Word (.docx) download | no, shows "Pro" and links to /pricing | yes |
| Interview prep | gated, not built | gated, not built |

Values live in `PLANS` (`lib/db/schema.ts`: `aiCoverLetters`,
`wordExport`, `interviewPrep`). `lib/billing/entitlements.ts` turns
them into yes/no answers.

## Where it is enforced

- **Cover letters:** server-side in `generateCoverLetterAction`, before
  any AI call. The page also checks, so a Free user over the allowance
  sees the upgrade notice instead of a disabled-for-no-reason button.
  Saving a letter is never gated: users keep and can edit what they
  wrote.
- **Word export:** the file is built in the browser, so the gate is a
  product gate in `ExportMenu` (`canExportWord`), resolved server-side
  by the resume page. Moving generation server-side would make it a hard
  gate if that ever matters.
- **Interview prep:** when built, gate its server action on
  `entitlementsFor(plan).interviewPrep` (or `requirePro()`), and add it
  to `PRO_FEATURES` on the pricing page only once it ships.

## Existing users

Nothing existing is taken away. Paying users gain features; Free users
keep everything they had (cover letters and Word export are new).

## Known soft spots

- Deleting a variant deletes its letter, which frees the Free slot. A
  determined Free user can cycle variants for more letters. Cheap at
  current usage; if it matters, count generations in a separate counter.
- Pricing copy repeats the Free allowance ("1 AI-written cover letter");
  keep it in step with `PLANS.free.aiCoverLetters`.
