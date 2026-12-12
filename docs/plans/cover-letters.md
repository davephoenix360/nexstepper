# Cover letters per variant — Plan

## Objective

Every paid competitor (Jobscan, Huntr, Teal, Rezi, Enhancv) ships cover
letters, and Nexstepper stopped at the resume. This adds one AI-written,
editable cover letter to each tailored variant, generated from that
variant's resume and job description, so a user leaves with both
documents for the application. It lifts the "Cover letter builder"
locked non-goal in `AGENTS.md`, narrowly (see Non-goals).

## User-visible behavior

- A variant's editor header gains a **Cover letter** button. Masters do
  not get one (a letter answers one job; only a variant has a JD).
- The button opens `/dashboard/resumes/{id}/cover-letter`: a plain-text
  editor on the left and the printable letter on the right.
- **Write my cover letter** drafts a letter from the variant's resume
  and JD. Once a draft exists the button reads **Regenerate**.
- **Ask for a change**: preset chips (Shorter, More formal, Warmer,
  Lead with impact) or a free note ("Mention I'm relocating to Toronto
  in March") revise the CURRENT draft, unsaved hand edits included.
- AI output is saved as soon as it arrives; hand edits are saved with
  **Save** ("Unsaved changes" shows until then).
- **Print** prints only the letter: letterhead (name, headline, contact
  line from the resume's basics), today's date, then the body, using the
  variant's own page settings (margin, paper size, font size, line
  height). Serif resume templates (Executive, Jake) get a serif letter;
  the rest a sans one, so the pair matches.
- No JD on the variant: generation is disabled with a note pointing to
  the job panel; the user can still type a letter by hand.
- JD edited after the letter was generated: a notice says the letter was
  written for an earlier version of the JD.

## Scope (in)

- `cover_letters` table, one row per resume, cascade-deleted with it.
- Generate / revise / save server actions with session + ownership
  checks.
- Honest-by-construction prompt (same rule as Scout: no invented facts).
- Print-isolated letter page.
- GDPR export includes cover letters (bundle 1.1.0); erasure is covered
  by the FK cascade.
- PostHog `cover_letter_generated` (mode fresh / revise, model used).

## Non-goals (out of this plan)

- **Pro gating.** Every user can generate letters. Repackaging Pro is a
  separate change; this plan deliberately adds no plan checks.
- A standalone letter builder, multiple letters per variant, letter
  version history, or a letter template gallery.
- Editing the letter through the Scout chat. The note box covers the
  common asks; a chat tool can come later if users ask for it.
- Recipient address blocks, subject lines, Word (DOCX) export.
- Showing the letter on the public share link.

## Architecture

```
variant editor ──"Cover letter"──▶ cover-letter/page.tsx (RSC)
                                     │ getResume + getCoverLetter
                                     ▼
                         CoverLetterEditor (client)
                           │ generateCoverLetterAction / saveCoverLetterAction
                           ▼
            lib/cover-letter/generate.ts ── CHAT_MODEL + CHAT_FALLBACKS
            lib/db/queries.ts upsertCoverLetter ── cover_letters
```

Key decisions:

1. **A table, not a field in `resume_revisions.data`.** The letter is a
   separate document; keeping it out of the revision JSONB means a
   resume save never carries it, the scorer and Scout never read it as
   resume content, and editing it never makes a resume revision.
2. **Plain text body.** Paragraphs split on blank lines. Easy to edit,
   easy to print, nothing to sanitise. Markdown the model slips in is
   stripped on the way in so asterisks never print.
3. **Letterhead rendered, not stored.** It comes from the variant's
   `basics` at view time, so fixing the resume header fixes the letter.
4. **Chat-tier model.** This is prose writing; the parser tier is chosen
   for structured extraction. One call is about 3K input and 600 output
   tokens.
5. **Cost guard: a 10-second per-letter cooldown**, enforced server-side
   from `generated_at`. Not a quota. Variant creation already runs
   several AI calls without a quota, and the sign-up surfaces are behind
   Turnstile, so this matches the existing threat model. A real daily
   cap belongs with the Pro repackaging.
6. **Staleness by hash.** `jd_hash` uses the same digest as
   `resume_analyses.jd_hash`, so "written for an earlier JD" needs no
   invalidation logic.

## Files

- **New:** `lib/cover-letter/shared.ts`, `lib/cover-letter/prompts.ts`,
  `lib/cover-letter/generate.ts`,
  `components/cover-letter/cover-letter-document.tsx`,
  `app/(dashboard)/dashboard/resumes/[id]/cover-letter/page.tsx`,
  `.../cover-letter/actions.ts`,
  `.../cover-letter/_components/cover-letter-editor.tsx`,
  `lib/db/migrations/0014_cover_letters.sql`, tests under
  `tests/unit/cover-letter/`.
- **Changed:** `lib/db/schema.ts`, `lib/db/queries.ts`,
  `lib/data-rights/schema.ts`, `lib/data-rights/export-user.ts`,
  `lib/posthog/events.ts`, the variant editor page (button),
  `AGENTS.md` (non-goal lifted).

## DB / schema

- Migration `0014_cover_letters.sql`: new table `cover_letters`
  (`id`, `resume_id` FK cascade + unique, `user_id` FK cascade, `body`,
  `jd_hash`, `generated_at`, timestamps) and an index on `user_id`.
  Additive only; no existing table changes.
- Migration `0015_cover_letter_content.sql`: nullable `content` jsonb on
  `cover_letters` holding the structured letter (below). `body` stays as
  a plain-text copy in print order, for the data export. A separate
  migration, not an edit to 0014, because 0014 may already be applied
  in dev.
- No env vars.

## Document structure (added 2026-12-12)

The founder asked for proper letter formatting, a customizable header,
and a closing with sign-off, name, signature and custom text. The
letter is a standard business letter, modelled in
`lib/cover-letter/document.ts` (`coverLetterContentSchema`, version 1):

| Part | Editable as |
|---|---|
| Letterhead | A list of lines: text plus style (Name, Headline, Normal, Small grey). Add, delete, drag to reorder (mouse, touch or keyboard). Align left, center or right; divider on or off; "Reset from resume". Defaults come from the resume basics and the template's header style. |
| Date | On/off; blank prints today's date in the browser locale. |
| Recipient | On/off, multi-line address. Defaults to "Hiring Manager" plus the company. |
| Subject | On/off ("Re: Application for X"). Off by default. |
| Greeting | Text. The AI writes it; the user can change it. |
| Body | Paragraphs. The only part the AI writes besides the greeting. |
| Closing | Sign-off (with common suggestions), an optional typed signature in a handwriting face (otherwise blank space for a pen signature), then a reorderable list of lines (name, title, contact). |
| P.S. and enclosures | On/off free text after the closing. |

Generating or revising only replaces the greeting and body:
`splitLetterText` takes the greeting off the top of the AI output and
drops any sign-off and name it added at the end, and the prompt tells
the model not to write a sign-off. Letters saved before this change
(body only) are upgraded on load by the same split.

Deliberately not done in this iteration: free-form drag-anywhere blocks
on the page. The letter keeps a fixed business-letter order, and the
customization happens inside each part.

## Dependencies

None new. Uses the existing AI Gateway key and chat fallback chain.

## Risks

1. **The model invents facts.** Mitigation: the system prompt's honesty
   rules (pinned by a test), the user reviews and edits before printing,
   and the UI says the AI only uses facts from the resume and JD.
2. **Cost runs up.** Mitigation: cooldown, output cap of 1,500 tokens,
   inputs capped (40K resume chars, 16K JD chars). Watch
   `cover_letter_generated` volume in PostHog.
3. **Print looks wrong on some template/paper combination.**
   Mitigation: the letter uses the same `.printable` wrapper and CSS
   variables as the resume; verify Letter and A4 by hand before merge.

4. **The new route counts against Vercel's Hobby function ceiling**
   (AGENTS.md trap 9). `/dashboard/resumes/{id}/cover-letter` is one more
   dynamic route (the build lists 20). It carries no ONNX tracing
   include, so it should group with the other plain dashboard pages,
   but only a Vercel deploy shows the real function count. Check the
   preview deployment before merging; if it fails on the ceiling, move
   the page under the editor route as a view instead of its own route.

## Acceptance criteria

- [ ] A variant shows a Cover letter button; a master does not.
- [ ] Generating with a JD writes, saves and shows a letter.
- [ ] A note or preset revises the current draft, including unsaved edits.
- [ ] Generating twice within 10 seconds is refused server-side.
- [ ] Another user's resume id returns "Resume not found" from both actions.
- [ ] Print outputs only the letter, at the variant's margin and paper size.
- [ ] The data export contains `coverLetters`; deleting the variant deletes its letter.

## Test plan

- Unit: `tests/unit/cover-letter/` (helpers, prompt, document render,
  actions with mocked auth / DB / AI) and the export schema test.
- Manual smoke (local, dev DB): run `pnpm db:migrate`, open a variant
  with a JD, generate, revise with a preset, hand-edit and save, reload,
  print to PDF on Letter and on A4, change the JD and see the notice,
  export data and find the letter.

## Rollback plan

Revert the PR. The migration only adds a table; leaving it in place
after a revert is harmless, or drop `cover_letters` by hand.

## Open questions

- Should letters be Pro-only, or Free with a monthly allowance? Decided
  in the Pro repackaging work, not here.
