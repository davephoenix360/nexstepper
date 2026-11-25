# Measured inline ATS issues — Plan

> Plan template: [`AGENTS.md` § Planning discipline](../../AGENTS.md#planning-discipline).
> Phase two of [`inline-bullet-issues-to-scout.md`](./inline-bullet-issues-to-scout.md).
> Branch: `feat/measured-inline-ats-issues`. Commit footer:
> `Plan: docs/plans/measured-inline-ats-issues.md`.

## Objective

The first inline-issue release proved the handoff: a measured weak work
bullet carries a small icon in the editor, and clicking it sends a surgical
request straight to Scout. It only covers two criteria on one kind of leaf,
so most of the scorecard's actionable findings are still stranded in a
side panel.

This phase extends the same affordance to the other leaves the engine
actually measures. A weak summary, headline, skills block or projects block
gets the same icon, the same hover explanation and the same direct Scout
handoff. The rule stays narrower than the scorecard: **no icon without a
structured measurement**, and no icon on a criterion whose `50` means
"could not measure".

## User-visible behavior

1. Opening a scored variant shows attention icons on:
   - a summary whose measured Tailoring score is low AND whose title
     vocabulary is genuinely missing;
   - a headline whose measured Role Fit score is low AND for which the JD
     title is known;
   - a skills block when Jev or v2 intent extraction has named concrete
     missing requirements;
   - the projects section when Unique Value measured no substantive
     project / award / publication;
   - the already-shipped work bullets with weak Impact or Action Verb
     Usage.
2. One icon per leaf, even when two criteria flag the same leaf. Hover or
   keyboard focus lists each reason and its fix.
3. Clicking any icon opens Scout and sends one prepared request for that
   exact leaf. There is no confirmation step and no intermediate AI modal.
4. The prepared request names the operation the tool already supports:
   - bullet → `editResume.replaceWorkHighlight`;
   - summary / headline → `editResume.setBasics`;
   - skills → `editResume.addSkills`;
   - projects → `editResume.addProject`.
5. Scout may not invent facts. For a missing skill or project it asks for
   the fact when the resume does not already evidence it; it never writes
   a credential or accomplishment the candidate did not claim.
6. Icons are editor-only. They are hidden from print, preview and the
   public share link.
7. Editing a leaf invalidates its persisted measurement: the icon hides
   until Recompute or a Scout edit produces a fresh snapshot. This is the
   same freshness rule bullets already follow.
8. `Fix with Scout` remains the handoff label wherever that label is used.
   The surface is not renamed in this plan.

Locked product decisions carried forward:

- Direct send on click; no intermediate AI modal.
- Free users keep access through the existing chat quota and model chain.
- Only measured issues. Neutral `50` non-measurements never get an icon.
- Dotted editor paths only. Bracketed JSON-Resume paths are prohibited.

## Scope (in)

- A generalized, pure measured-issue resolver that wraps the existing
  bullet resolver and adds measured leaf issues.
- Shared metric helpers so the resolver and the scorecard tips read the
  same thresholds and miss lists.
- `VariantIssuesProvider` publishes all measured issues, grouped by dotted
  editor path.
- Attention rendering at summary, headline, skills and projects anchors in
  addition to work bullets, across all six templates.
- Freshness checks for every new anchor, watching RHF values rather than
  persisted snapshot text.
- A generalized Scout prompt builder that dispatches to the correct
  `editResume` operation.
- Unit, real-template DOM, interaction and anti-drift tests.

## Non-goals (out of this plan)

- Changing the scoring engine, its weights, its thresholds or its model
  calls. This phase consumes the persisted breakdown.
- Markers for `Soft Skills`, `ATS Similarity`, `Section Completeness`,
  `Optimal Length`, `Seniority Fit`, or any neutral `50` non-measurement.
- Renaming the feature or its public label. The broader product name is
  not confirmed and is deliberately left alone.
- New DB tables, persisted issue state, migrations or env vars.
- A second AI endpoint. All AI work still goes through `/api/chat`.
- Auto-applying Scout's suggestion. The user still sees the normal chat
  result and the existing revision path.
- Demo/recording assets. Nothing in `output/demo-video/` is part of this
  change.

## Architecture

### Current flow

```text
ScoreBreakdown.jevBullets
  → buildBulletIssues()
  → VariantIssuesProvider
  → BulletList + BulletAttention
  → buildBulletImprovementPrompt()
  → askScout()
  → /api/chat → editResume.replaceWorkHighlight
```

### Extended flow

```text
ScoreBreakdown + ResumeData + JobPosting
  → shared issue metrics             [pure, threshold/miss-list source]
      ├─ buildDynamicTips()          [scorecard/chat prose]
      └─ buildMeasuredIssues()       [structured editor targets]
           ├─ buildBulletIssues()
           ├─ Tailoring        → sections.basics.summary
           ├─ Role Fit         → sections.basics.label
           ├─ Keywords / Intent→ sections.skills.0.keywords
           └─ Unique Value     → sections.projects
  → VariantIssuesProvider (grouped by dotted path)
  → MeasuredIssueAttention (bullet + leaf paths)
  → buildMeasuredIssuePrompt()
  → askScout()
  → /api/chat → editResume.{replaceWorkHighlight,setBasics,addSkills,addProject}
   → lib/chat/score-mutation.ts   [broadened success gate]
   → app/api/chat/route.ts        [recompute on any measured leaf edit]
```

### 1. One issue shape, one resolver

`lib/scoring/measured-issues.ts` becomes the single source of structured
issues. It exports:

```ts
type MeasuredIssue = {
  kind: 'bullet' | 'summary' | 'headline' | 'skills' | 'projects';
  path: string;                 // dotted editor path, always
  criterion: CriterionName;
  dimensionLabel: string;
  reason: string;
  fix: string;
  currentText: string;          // exact value used for the freshness check
  operation: MeasuredIssueOperation;
  context: MeasuredIssueContext;
};

buildMeasuredIssues(
  breakdown: ScoreBreakdown,
  resume: ResumeData,
  job: JobPosting | null
): MeasuredIssue[];
```

- Existing `BulletIssue` remains the bullet payload and is lifted into
  `MeasuredIssue` with `kind: 'bullet'` so current consumers keep working.
- `criterionRows()` / measurement status decides eligibility. A criterion
  marked `not-measured` can never produce an issue, even when its score is
  below a threshold.
- The resolver never parses `DynamicTips`; tips are React nodes. Instead,
  `lib/scoring/issue-metrics.ts` owns the small predicates and lists both
  sides consume: title-keyword miss list, role-fit inputs, Jev / intent
  miss lists, and unique-value presence.
- `buildDynamicTips()` is changed to render from those metrics. Tests pin
  that a flag shown by an icon has matching advice in the scorecard.

### 2. Measured leaf rules

| Criterion | Measurement source | Anchor | Issue condition |
|---|---|---|---|
| Accomplishment Focus / Action Verb Usage | `breakdown.jevBullets` | exact work-highlight path | existing thresholds `< 1.5` |
| Tailoring | `criteriaScores.Tailoring` + JD title tokens | `sections.basics.summary` | measured score `< 80` and at least one title keyword absent from the current summary |
| Role Fit | `criteriaScores['Role Fit']` + `roleFit.fallback` | `sections.basics.label` | measured score `< 70`, JD title and resume headline known |
| ATS Keyword Match | `jevRequirements.missing` when present | `sections.skills.0.keywords` | a concrete missing requirement exists |
| Intent Coverage | `intentCoverageBreakdown.missed` | `sections.skills.0.keywords` | measured, not fallback, and a concrete must / nice-to-have miss exists |
| Unique Value | `criteriaScores['Unique Value']` + resume extras | `sections.projects` | measured score `< 100` and no substantive project / award / publication |

Rules that keep this honest:

- Eligibility gates never become skill issues; the existing eligibility
  vocabulary already excludes them from the scored lists.
- Skill issues carry the actual missing names from the breakdown, never
  a raw token diff invented by the UI.
- Unique Value anchors to the repeatable section path so it still has a
  target when the projects array is empty. The editor's `+ Add a project`
  affordance is the affordance being annotated.
- The skills anchor is the array path, not one keyword, so adding or
  editing a single keyword does not silently hide a still-valid issue.
  Freshness compares the serialized live keyword array with the
  serialized array from the snapshot.
- No anchor is rendered when the leaf is not present in the editable
  template. Real-template DOM tests assert every emitted path exists.

### 3. Editor attention component

`components/editable/bullet-attention.tsx` is generalized to
`MeasuredIssueAttention` and keeps `BulletAttention` as the bullet-shaped
entry point. It keeps:

- sibling-of-input placement (icon text must never enter `textContent`);
- `type="button"`, `no-print`, `onMouseDown` prevention, Radix Tooltip;
- `data-testid="bullet-issue-<path>"` for bullets;
- a new `data-testid="leaf-issue-<path>"` for non-bullet leaves;
- one direct `askScout()` request per click.

Placement stays centralized:

- `Field` / `FieldArea` / `FieldChips` render leaf attention for the paths
  they bind;
- `EditableSection` renders section-level attention for `sections.projects`;
- Classic's bespoke `ProjectsInline` gets the same section-level icon;
- `BulletList` keeps its existing bullet path.

Attention components watch RHF values and filter by `currentText`. A
stale snapshot cannot send a handoff for changed text.

### 4. Scout handoff prompt

`lib/chat/measured-issue-prompt.ts` owns one bounded prompt builder and
`buildBulletImprovementPrompt()` becomes a thin wrapper around it for the
existing callers and tests. The prompt:

- carries the exact dotted path and current text;
- names the measurement and the concrete missing keywords / JD title as
  context;
- says to change only the addressed leaf;
- says not to invent facts or metrics and to ask when a fact is missing;
- names exactly one permitted `editResume` operation shape;
- tells Scout the app recomputes the score, so `getAtsScore` is not called
  in the handoff turn;
- stays under `BULLET_IMPROVEMENT_PROMPT_LIMIT` (4,000 characters).

Prompt tests assert each operation is named correctly and that a missing
skill or project cannot be written without evidence.

### 5. Match breakdown and scorecard consistency

`buildMatchBreakdown()` continues to use `firstIssueForCriterion()` for
the Impact anchor and is extended to use the same resolver for the new
criteria's scroll targets. The scorecard keeps its existing behavior:
clicking a dimension scrolls and pulses; it does not call AI.

`lib/inline-issue/criterion-to-path.ts` remains the default map for
scroll-only targets, but any path used by an inline icon must come from
`buildMeasuredIssues()` so the advice and the action cannot drift.

## Files

- **New:**
  - `lib/scoring/issue-metrics.ts`
  - `lib/scoring/measured-issues.ts`
  - `lib/chat/measured-issue-prompt.ts`
  - `components/editable/measured-issue-attention.tsx`
  - `tests/unit/scoring/measured-issues.test.ts`
  - `tests/unit/scoring/issue-metrics.test.ts`
  - `tests/unit/chat/measured-issue-prompt.test.ts`
  - `tests/interaction/measured-leaf-attention.test.tsx`
- **Changed:**
  - `lib/scoring/bullet-issues.ts` (exports shared normalization/thresholds; issue payload reused)
  - `lib/scoring/criteria.ts` (measurement-status consumers only if needed)
  - `lib/scoring/tips.tsx` (render from shared metrics)
  - `lib/inline-issue/build-match-breakdown.ts`
  - `lib/inline-issue/criterion-to-path.ts`
  - `components/editable/variant-issues-context.tsx`
  - `components/editable/bullet-attention.tsx`
  - `components/editable/bullet-list.tsx`
  - `components/resume-templates/field.tsx`
  - `components/resume-templates/editable-section.tsx`
  - `components/resume-templates/classic.tsx`
  - `lib/chat/bullet-improvement-prompt.ts` (compatibility wrapper)
   - `lib/chat/tools/types.ts` (exact `editResume` operation contracts)
   - `lib/chat/tools/edit-resume.ts` (surgical operation executor)
   - `lib/chat/score-mutation.ts` (broadened recompute gate)
   - `app/api/chat/route.ts` (recompute after any measured leaf edit)
  - `app/(dashboard)/dashboard/resumes/[id]/page.tsx`
  - existing bullet issue / tip / prompt / interaction tests
- **Deleted:** none.

## DB / schema

- Migrations: none.
- New tables / columns / indexes: none.
- Env vars: none.

The existing persisted `score_snapshots.breakdown`, `matchBreakdown`,
`dynamicTips` and resume revisions are sufficient.

## Dependencies

- npm packages: none.
- External services: none.
- Env keys to add to `.env.example`: none.

## Risks

1. **An icon appears for a non-measurement.**
   - Mitigation: `criterionRows()` measurement status gates every issue,
     and tests feed neutral-`50` snapshots with missing fallback blocks.
2. **The icon anchors to a leaf the template does not render.**
   - Mitigation: real-template DOM tests render all six templates and
     assert every non-bullet path exists in editable mode.
3. **A stale measurement sends a handoff for changed text.**
   - Mitigation: RHF watch + `currentText` freshness at every anchor;
     interaction test edits the leaf and asserts the icon disappears.
4. **Scout invents a skill or project to satisfy the icon.**
   - Mitigation: prompt language and tests forbid adding an unevidenced
     fact; missing data becomes a question.
5. **The scorecard advice and the inline icon disagree.**
   - Mitigation: shared metric helpers; anti-drift tests assert every
     emitted issue has matching advice and the same target.
6. **Editor layout regresses in a template.**
   - Mitigation: attention wrappers render only when an issue exists;
     unmarked fields keep byte-identical markup; visual pass in the
     design lab across all six templates.

## Acceptance criteria

- [ ] A scored variant shows measured icons on weak summary, headline,
      skills, projects and bullets; no icon appears on any excluded
      criterion or neutral non-measurement.
- [ ] Each emitted path is a dotted editor path and exists in the real
      editable template.
- [ ] Hover / focus explains the specific measurement and fix for every
      issue kind.
- [ ] Clicking any icon sends exactly one direct Scout request with no
      intermediate modal.
- [ ] The prompt names the correct `editResume` operation for the issue
      kind and keeps the exact path / current text.
- [ ] A successful `replaceWorkHighlight`, `setBasics`, `addSkills` or
      `addProject` handoff recomputes the score and emits `score_updated`.
- [ ] A locally edited leaf hides its icon until a fresh measurement.
- [ ] Missing skills and projects prompt Scout to ask for facts rather
      than invent them.
- [ ] Icons never render in print, preview or share links.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` are green.

## Test plan

- **Unit — resolver and metrics**
  - measured vs `not-measured` criteria;
  - every criterion-to-leaf rule;
  - no `jevBullets` → no bullet icons;
  - no Jev / v2 intent data → no skill icons;
  - missing JD title → no Tailoring / Role Fit icon;
  - eligibility gates are never skill issues;
  - freshness payloads for scalar and array leaves.
- **Unit — prompt**
  - operation dispatch per issue kind;
  - exact path, current text and reason present;
  - 4,000-character bound;
  - no invented-fact instruction present.
- **Real-template DOM**
  - all six templates render every emitted non-bullet path;
  - attention is a sibling of the editable leaf;
  - no attention in read-only mode;
  - print simulation removes every icon.
- **Interaction**
  - one click → one handoff request;
  - editing a leaf removes the icon;
  - tooltip text appears on hover and keyboard focus.
- **Anti-drift**
  - tips and issues use the same metric helper;
  - match breakdown targets come from the measured resolver;
  - bracketed paths never appear in emitted issues.
- **Manual smoke**
  - Open a variant with known weak leaves; verify icons and tooltips.
  - Click each kind and confirm Scout proposes the right surgical edit.
  - Edit a leaf, confirm the icon hides, then Recompute and confirm it
    returns only if still measured weak.
  - Print and share the same resume; confirm no icons appear.

## Rollback plan

No migrations or env changes, so rollback is a clean PR revert.

If the new markers misbehave but bullets must stay, gate non-bullet
attention behind one predicate in `VariantIssuesProvider` (emit bullet
issues only). The pure resolver and prompt builder are harmless when
nothing consumes them.

A drift memo is required after ship:
`docs/drift/YYYY-MM-DD-measured-inline-ats-issues.md`.

## Open questions

None blocking. The broader feature name is deliberately not decided here;
this phase changes behavior, not branding.
