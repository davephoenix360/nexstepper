# Drift — measured inline ATS issues

Date: 2026-11-25
Branch: `feat/measured-inline-ats-issues`
Plan: `docs/plans/measured-inline-ats-issues.md`

## Vision recap

The core loop is master → JD parse → score → optimize → share → review →
collab. The scorecard already knows *why* a resume is weak; phase one proved
that a measured work bullet can carry that finding into the editor as a tiny
attention icon and hand the exact leaf to Scout in one click. Phase two takes
the same affordance to every other leaf the engine can actually measure —
summary, headline, skills and projects — without turning the editor into a
second scorecard.

The rule stayed deliberately narrower than the scorecard: **an icon requires
a structured measurement, an exact dotted editor path, and an operation
`editResume` already supports**. Five resume-wide or non-local criteria and
every neutral `50` non-measurement are excluded. Scout is told to ask for a
missing fact rather than invent a skill, project or metric.

## Roadmap status

- **Now** — 🟡 Phase two is committed locally on
  `feat/measured-inline-ats-issues` and has been smoke-tested in a real
  browser. It is **not pushed and has no PR** — promotion is a deliberate
  follow-up, not part of this batch. Phase one (inline bullet issues and the
  Scout handoff) is merged as PR #227 at `9c4843d`; the staged Free chat
  routing that kept the handoff usable on Free is merged as PR #228 at
  `d0e2056`.
- **Next** — 🟡 Enable Pro subscription (Stripe live mode is active; the Pro
  product/price is still the gate), then Reviews and Liveblocks collab.
  Neither is touched here.
- **Later / parked** — ❌ Demo assets, broader feature renaming, auto-apply,
  a second AI endpoint and a new scoring engine remain out of scope. No
  `output/demo-video/` asset was produced or changed.

## What shipped

### One resolver, one issue shape

`lib/scoring/measured-issues.ts` is now the single pure resolver for all
editor-addressable issues. It wraps the existing bullet resolver (keeping
`BulletIssue` compatibility fields) and adds four measured leaf kinds:

| Kind | Criterion / source | Exact dotted path | `editResume` operation |
|---|---|---|---|
| bullet | Accomplishment Focus / Action Verb Usage | `sections.work.{w}.positions.{p}.highlights.{b}` | `replaceWorkHighlight` |
| summary | Tailoring | `sections.basics.summary` | `setBasics` |
| headline | Role Fit | `sections.basics.label` | `setBasics` |
| skills | ATS Keyword Match (Jev) or Intent Coverage (v2) | `sections.skills.0.keywords` | `addSkills` |
| projects | Unique Value | `sections.projects` | `addProject` |

`lib/scoring/issue-metrics.ts` owns the thresholds and miss lists shared by
the resolver **and** `buildDynamicTips()`:

- `ISSUE_THRESHOLDS = { tailoring: 80, roleFit: 70, uniqueValue: 100 }`;
- bullet thresholds stay at `< 1.5` in the existing bullet module;
- `INLINE_EXCLUDED_CRITERIA` blocks `Soft Skills`, `ATS Similarity`,
  `Section Completeness`, `Optimal Length` and `Seniority Fit`;
- `criterionRows().measurement === 'measured'` gates every issue, so a
  neutral `50` can never produce an icon.

The skill helper honours the measurement that actually ran: Jev's miss list
wins even when it is empty, a fallback Intent Coverage snapshot is never
evidence, and eligibility gates (a degree, clearance, gating certification)
are filtered out in both directions so they cannot become "missing skills".
Unique Value is binary, so the icon anchors to the repeatable projects
section and `+ Add a project` — never to a fabricated weak project.

### The advice and the action now name the same thing

The scorecard tips were rewritten to read the same pure helpers as the icon
reason text. Role Fit uses production's comparison target,
`roleFitTargetTitle(job) = job.title?.trim() || job.roleFamily?.trim()`,
which fixes the old divergence where production measured against the role
family while advice named an empty title. Tailoring deliberately keeps
`job.title` only, mirroring `lib/scoring/dimensions/alignment.ts`.

`buildMatchBreakdown()` still uses `firstIssueForCriterion()` for the Impact
bullet anchor, but every other scroll target now comes from
`buildMeasuredIssues()`. `data.jobContext` is threaded into that call from
both `recomputeVariantScore()` and the `getAtsScore` tool so the icon and the
scorecard cannot disagree about the posting.

### Editor placement and freshness

`components/editable/measured-issue-attention.tsx` generalizes the old bullet
component. It keeps the important invariants: icon is a sibling of the
editable leaf (never inside its `textContent`), `type="button"`, `no-print`,
`onMouseDown` prevention, Radix tooltip, and one direct `askScout()` request
per click. Bullets keep `data-testid="bullet-issue-<path>"`; new leaves use
`data-testid="leaf-issue-<path>"`.

Placement is centralized rather than duplicated per template: `Field`,
`FieldArea`, `FieldChips`, `EditableSectionInner` and `BulletList` render the
attention beside the leaf they bind; Classic gets two bespoke insertions for
its hand-written paths. Jake needs no bespoke edit. Watch/RHF values feed the
freshness check: editing a scalar or array leaf hides its icon until Recompute
or a Scout edit lands a fresh snapshot. Nothing renders in read-only, preview
or share paths.

### One bounded handoff, no second endpoint

`lib/chat/measured-issue-prompt.ts` owns one prompt builder;
`buildBulletImprovementPrompt()` is now a compatibility wrapper. The prompt
carries the exact path and current text, names the measurement, names exactly
one permitted `editResume` operation shape, stays under the 4,000-character
limit, forbids `getAtsScore` in the handoff turn, and tells Scout to ask for
a missing skill/project fact instead of inventing it. Free users keep the
existing chat quota and model chain — no second AI endpoint.

`lib/chat/score-mutation.ts` broadens the success gate from
`replaceWorkHighlight` to all four measured operations;
`app/api/chat/route.ts` uses `editResumeHasMeasuredLeafEdit()` and recomputes
only after a successful tool result, with source-less
`recomputeVariantScore(resumeId, userId)`. Event order is preserved:
`resume_updated`, then `score_updated` or `score_refresh_failed`, then `done`.

## Drift callouts

1. **No product drift.** This is the phase-two behavior the plan described;
   no locked stack pick, non-goal or v1 scope changed. No migration, env var,
   npm dependency, DB table or second endpoint was added.
2. **Plan amended during implementation** — the plan now names
   `lib/chat/score-mutation.ts` and `app/api/chat/route.ts` and adds an
   acceptance criterion for recompute after `setBasics`, `addSkills` and
   `addProject`. This was a missing consequence of the broader handoff, not a
   new feature: the earlier gate only recognized `replaceWorkHighlight`.
3. **Feature naming remains deliberately undecided.** `Fix with Scout` is
   left untouched wherever it was already used; the broader surface was not
   renamed. This is the same decision carried forward from phase one.
4. **Free chat routing is separate.** PR #228 is merged and needed for the
   handoff to remain available on Free, but its untracked plan document is
   not part of this commit. This branch contains no Pro/Freemium changes.
5. **No demo/recording work.** The launch film and `output/demo-video/` are
   untouched, as requested.

## Verification

- Focused suites: prompt (11), tips (43), anti-drift (13), issue metrics (21),
  measured issues (15) and the 66-test real-DOM interaction suite are green.
  The interaction suite rendered all six editable templates, asserted every
  emitted path exists, checked sibling placement and no-read-only behavior,
  and verified that editing each leaf hides its icon.
- `pnpm test:count` on 2026-11-25: **2662 cases across 205 files**
  (2658 passed, 4 skipped, 0 failed). Re-run with `pnpm test:count`; do not
  carry the number forward by hand.
- `pnpm lint`: 0 errors; the known React Compiler / unused-symbol warning
  backlog remains.
- `pnpm typecheck`: clean.
- `pnpm build`: green, with all routes produced. No new dynamic route,
  tracing include or Serverless Function was introduced.

Live browser smoke ran through Chrome DevTools Protocol against the local
dev server and the seeded demo account (no new dependency, no committed
harness):

- The real Cartwheel variant exposed issue markers for the summary, three
  bullets and the first skills category. Every marker had a real hover and
  keyboard-focus tooltip — bullet: *"ATS issue on this bullet"*; summary and
  skills: *"ATS issue on this section"* — followed by the measured reason and
  *"Click to ask Scout to improve it."*
- Clicking the bullet, summary and skills icons each produced exactly **one**
  `POST /api/chat` and **no** non-chat API request. The one bounded prompt was
  1,720 / 1,696 / 1,611 characters respectively, carried the exact dotted
  path, named the single permitted `editResume` operation, contained
  `Do NOT call getAtsScore`, and told Scout to ask for a missing fact instead
  of inventing one. Scout applied the summary edit; on skills it correctly
  asked for the missing facts rather than inventing skills.
- Editing a leaf hid its marker until a fresh score arrived
  (`SUMMARY_MARKER_BEFORE_AFTER_EDIT {"before":true,"after":false}`). The
  first skills pass exposed a real freshness bug — the snapshot stored the
  first skills category's keywords while the attention component watched all
  of `sections.skills` — which is fixed by serializing that same leaf on both
  sides. After restoring the canonical Cartwheel summary and pressing
  Recompute, both icons returned (`{"summary":true,"skills":true}`).
- The marker is editor-only in a real browser: computed print style was
  `{"display":"none","visibility":"visible"}`, and the preview and public
  share routes contained no issue markers.
- Headline and Unique Value were not emitted by any durable dev-DB variant,
  so a disposable local QA variant was created from the Cartwheel resume with
  a mismatched headline and no substantive project/award/publication. After a
  hybrid Recompute (`Role fit 67`, `Unique Value 0`), both icons appeared.
  Their real hover/focus tooltips named the exact role mismatch and the
  missing substantive work, and each click produced exactly one chat POST —
  headline 1,511 characters with `sections.basics.label` + `setBasics`,
  projects 1,731 characters with `sections.projects` + `addProject`; both
  carried the no-`getAtsScore` and ask-for-facts rules. The QA variant was
  deleted afterwards; no durable demo data was changed.

## Action items

1. Keep `docs/plans/free-chat-pro-turns-then-fallback.md` untracked and
   excluded from promotion.
2. When asked, push `feat/measured-inline-ats-issues` and open a PR linking
   the plan and this memo. CodeRabbit review is blocked until its CLI auth is
   restored.
3. Decide the broader feature name separately; do not fold it into this PR.
4. After merge, tick the plan's acceptance criteria and add the release note.
