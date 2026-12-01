# Free-form print spacing — Plan

> Plan template: [`AGENTS.md` § Planning discipline](../../AGENTS.md#planning-discipline).
> Branch: `feat/freeform-print-spacing`. Commit footer:
> `Plan: docs/plans/freeform-print-spacing.md`.

## Objective

The per-resume print settings are five three-way **presets** — margin,
line height, font size, section spacing, item spacing. Each gives the user
three choices, and the choices stop short of what a candidate actually
wants: the tightest margin is `0.5in`, the smallest body type is `10pt`,
the tightest line height is `1.2`, and there is **no control at all** over
the gap under a section heading, the gap between bullets, the gap between
a role's title and its bullets, or the band under the name block.

So "make my resume fit on one page" currently means picking the least-bad
preset. This revision replaces the presets with **free numeric values** on
continuous ranges, and extends the controls to the gaps that are today
hard-coded in the templates — because the white space the founder wants
removed is mostly in places no setting can currently reach.

The revision is also the moment to fix the places where the existing
settings **already do not work**. Four of them are verified below. A
"Compact section spacing" that is silently ignored by two of the six
templates is worse than no control at all, and free-form numbers on top of
a broken mechanism would be worse still.

## User-visible behavior

1. **Page settings becomes nine numeric controls**, each with a slider and
   a typed value, grouped as *Page*, *Type* and *Spacing*:

   | Control | Range | Default | Unit |
   |---|---|---|---|
   | Paper margin | 0.2 – 1.5 | 0.5 | in |
   | Paper size | Letter / A4 | Letter | — |
   | Font size | 8 – 14 | 10.5 | pt |
   | Line height | 1.0 – 2.0 | 1.3 | × |
   | Section spacing | 0 – 3 | 0.75 | rem |
   | Item spacing | 0 – 2.5 | 0.625 | rem |
   | Heading gap | 0 – 1.5 | 0.375 | rem |
   | Entry gap | 0 – 1.5 | 0.2 | rem |
   | Bullet gap | 0 – 0.75 | 0.1 | rem |
   | Indentation | 0 – 2.5 | 1.25 | rem |
   | Header gap | 0 – 2 | 1 | rem |

**The defaults are tighter than the old `standard` preset, deliberately.**
The founder asked for tighter resumes across the board, so a resume with
no stored settings now prints noticeably denser: the margin drops from
`0.75in` to `0.5in` (the industry standard for a tech resume), the body
from `11pt` to `10.5pt`, the line height from `1.4` to `1.3`, and every
spacing knob moves to the tight end of its old range. Together these buy
roughly **3½ inches** of vertical space on a two-page resume — very
often the difference between two pages and one.

2. **Two one-click shortcuts** above the controls: **Tight** (every knob
   at its tight end) and **Reset** (every knob at its default). Tight is
   the answer to "make it fit" without arithmetic; Reset is the answer to
   "I made a mess".
3. Every change applies **live** to the editor paper and to the print
   output at the same time, and persists per resume.
4. **Every template honours every control.** No template may silently
   ignore a setting.
5. **Indentation is a control too.** The bullet indent was a hard-coded
   `pl-5` — 20px on every bullet line in every template, with nothing to
   change it. At 0 the bullets sit flush with their entry's title, which
   gives every line of body copy more width.
6. **The printed page, the preview page and the public share link all
   render the same document.** Today the share link renders none of the
   user's print settings at all.
7. The assistant can read and set these values numerically, and its page
   estimate keeps working.

## The four defects this revision also fixes

All four are verified against the code, not inferred. Each one means an
existing setting does not do what the popover promises.

### 1. Jake ignores the Section spacing control entirely

`components/resume-templates/jake.tsx:158` is the body wrapper:

```tsx
<div className="px-10 py-8 print:px-0 print:py-0">
```

There is no `space-y-[var(--resume-section-spacing)]` on it, and Jake's
sections carry a hard-coded `mb-5 last:mb-0`
(`jake.tsx:595`). So Jake's section rhythm is a fixed `1.25rem` whatever
the user picks. Every other template drives that gap from the variable.

### 2. Classic's **printed** path ignores the Section spacing control

`components/resume-templates/classic.tsx:180` (the editor) is:

```tsx
<div className="space-y-[var(--resume-section-spacing)] px-12 py-10 print:px-0 print:py-0">
```

but `components/resume-templates/classic-readonly.tsx:233` — the file
that renders in **read-only, which is the preview and print path** — is:

```tsx
<div className="px-12 py-10 print:px-0 print:py-0">
```

The `space-y` was dropped. The editor preview and the printed page
therefore have **different section rhythm** for the same resume, and the
Classic file's own header says the two files must be changed together.

### 3. In Minimal and Executive, three spacing classes produce no CSS at all

`minimal.tsx:333`, `executive.tsx:541` and `executive.tsx:667` use:

```
a `space-y-` utility whose arbitrary value carried a `.5` modifier
```

Tailwind does not accept a fractional modifier on an arbitrary value.
Checked against the **production** build output
(`.next/static/chunks/36j9sjipwe4cj.css`), the emitted rules are exactly
four — `--resume-item-gap-tight`, `--resume-item-gap-wide`,
`--resume-item-gap` and `--resume-section-spacing` — and **there is no
rule for the `.5` variant**:

```
.space-y-\[var\(--resume-item-gap-tight\)\]>not(:last-child){…}
```

So those three elements have **no vertical gap between their children at
all**. Minimal's skills rows, Executive's skills rows and Executive's
publications bullets render flush against each other.

### 4. The public share link applies no print settings at all

`app/r/[token]/page.tsx:117` renders:

```tsx
<Template data={result.data} />
```

with no `.printable` wrapper and no CSS variables. A candidate who tightens
their resume, then sends the share link to an employer, gets a document
laid out with the fallback `0.4in` margin and the template's default
type. The `@page` margin, the font-size overrides and the spacing
variables all resolve to their fallbacks there.

### And the dead rule behind them

`app/globals.css:592-595` claims to override per-template section
margins:

```css
:where(.printable > section + section),
:where(.printable > div + div) {
  margin-top: var(--resume-section-spacing, 1.25rem);
}
```

Every template nests its `<section>`s **at least two levels below**
`.printable` (`div.printable` → template root → inner div → `<section>`),
so this selector matches nothing. The comment above it — "the per-template
Tailwind `mb-*` classes are intentionally overridden here" — is false,
and because `mb-5` is larger than the compact preset's `0.75rem`, the
"Compact" section spacing **cannot go below `1.25rem`** on Classic and
Jake at all.

## Scope (in)

- A numeric print-settings schema with per-field ranges, steps and
  clamping.
- Backward-compatible coercion: rows written under the old preset enums
  keep working and keep their meaning, with no migration.
- **Paper size (Letter / A4)**, with the paper width becoming a variable
  so the templates stop hard-coding `max-w-[8.5in]`.
- The nine spacing controls in the popover, with slider + typed input,
  plus Tight and Reset.
- Nine CSS custom properties, replacing the five, wired into every
  template and both Classic paths.
- Removal of the hard-coded gaps the controls now own: the section
  heading gap, the entry-title gap, the bullet gap and the header band.
- The four defects above.
- The assistant's print-settings tool, the system prompt summary and the
  page-fit estimator, all taught the numeric shape.
- Re-measured page-fit and section-space tables, because the "tightest"
  layout the estimator reasons about is being redefined.
- A contract test that asserts **every** template honours **every**
  setting, so defect 1 cannot come back.

## Non-goals (out of this plan)

- **Changing the locked stack.** No new dependency, no migration, no new
  env var, no new table. The settings live in the existing
  `resumes.print_settings` JSONB column.
- **Font family, colours, accents or column layouts.** This plan is about
  spacing and type size, nothing else.
- **Changing the scoring engine.** The ATS score does not read print
  settings and must not start to.
- **Auto-fitting a resume to one page.** The assistant may *suggest*
  tighter settings; it does not silently rewrite them.
- **A "print preview inside the editor" rebuild.** The editor already
  renders the real template at paper width; this plan reuses that.
- **Retrofitting the measured formulas to arbitrary values.** The
  estimator rounds to the nearest measured layout and says so. Building a
  continuous formula is a separate piece of work.

## Architecture

### Before

```text
PrintSettings = { margin, lineHeight, fontSize, sectionSpacing, itemSpacing }   ← preset enums
  → printSettingsToCssVars()  → 5 CSS vars
  → .printable + @page
  → templates read 4 of them; the 5th is derived into 3 gaps
```

### After

```text
PrintSettings = { margin, paperSize, fontSize, lineHeight, sectionSpacing,
                  itemSpacing, headingGap, entryGap, bulletGap, headerGap }  ← numbers
  → coercePrintSettings()      ← legacy preset strings map to numbers here
  → printSettingsToCssVars()  → 11 CSS vars
  → .printable + @page
  → templates read all of them; nothing vertical is hard-coded
```

### The CSS variable contract

| Variable | Consumed by |
|---|---|
| `--resume-margin` | `@page { margin }` and `.printable { padding }` |
| `--resume-paper-size` | `@page { size }` (`letter` / `A4`) |
| `--resume-paper-width` | the template paper's `max-w-[var(--resume-paper-width)]` |
| `--resume-font-size` | `.printable` + the per-size `calc()` overrides |
| `--resume-line-height` | `.printable` + the per-size overrides |
| `--resume-section-spacing` | the template body wrapper's `space-y-[var(--resume-section-spacing)]` |
| `--resume-item-spacing` | derived into `--resume-item-gap{,-tight,-wide}` |
| `--resume-heading-gap` | the section heading row's bottom margin |
| `--resume-entry-gap` | an entry's title row → its content |
| `--resume-bullet-gap` | the bullet list's `space-y-[var(--resume-bullet-gap)]` |
| `--resume-header-gap` | the header block's bottom margin |

The `item-gap` family keeps its three derived scales (tight / normal /
wide) so one knob still moves three rhythms without flattening the
hierarchy — that behaviour is deliberate and stays.

### Backward compatibility

The JSONB column already stores `{"margin":"compact", …}`. Existing rows
must keep working and must keep their meaning, so `coercePrintSettings()`
accepts **both** shapes:

- a number → used as-is, clamped to its range;
- a legacy preset name → mapped through `LEGACY_PRESET_VALUES` to the
  number that preset used to mean.

So `margin: "compact"` reads back as `0.5`, `fontSize: "small"` as `10`,
`sectionSpacing: "relaxed"` as `2`. No migration is needed, and no resume
loses the setting it already had. The field-tolerant per-field fallback
stays: one bad field never disturbs the others.

## Files

- **New:** `docs/plans/freeform-print-spacing.md` (this file),
  `docs/drift/YYYY-MM-DD-freeform-print-spacing.md` (after ship).
- **Changed:**
  - `lib/print-settings.ts` — numeric schema, ranges, legacy coercion,
    nine CSS vars.
  - `app/globals.css` — the nine vars, the dead rule, the derived gaps.
  - `app/(dashboard)/dashboard/resumes/[id]/print-settings-button.tsx` —
    the nine controls.
  - `components/editable/print-settings-vars.tsx` — mirror all nine.
  - `components/editable/bullet-list.tsx` — bullet gap.
  - `components/resume-templates/{classic,classic-readonly,modern,minimal,jake,creative,executive}.tsx`
    — section / heading / entry / bullet / header gaps.
  - `components/resume-templates/section.tsx` — the shared heading row.
  - `components/resume-templates/field.tsx` — the shared read-only bullet list.
  - `app/(dashboard)/dashboard/resumes/[id]/preview/page.tsx` — the
    outer paper container's width.
  - `app/r/[token]/page.tsx` — apply the settings to the share link and
    give it the same paper container.
  - `lib/chat/tools/print-settings.ts` — numeric tool arguments.
  - `lib/chat/page-fit.ts` — numeric → density vector.
  - `lib/chat/system-prompt.ts` — the summary line.
  - `scripts/lib/print-harness.cjs`, `scripts/measure-page-counts.cjs`,
    `scripts/measure-section-space.cjs` — measure the new layouts.
  - `lib/chat/page-fit.generated.ts`, `lib/chat/section-space.generated.ts`
    — regenerated.
- **Deleted:** nothing.

## DB / schema

No migration. `resumes.print_settings` is JSONB and already holds the
settings; the shape changes from preset names to numbers, and the
read path coerces the old shape. New rows are written in the new shape.

## Dependencies

No new npm packages, no new env vars, no new external services.

## Risks

1. **A numeric value is stored where a preset name used to be, and an
   old reader mis-parses it.** Mitigation: the read path accepts both
   shapes; the server action validates numbers; `coercePrintSettings`
   clamps and rounds to the range. The write path is the only thing that
   ever writes the new shape.
2. **A template is missed and silently keeps a hard-coded gap** — the
   exact failure the four defects above are. Mitigation: a contract test
   over **all seven** template files (the six templates plus
   `classic-readonly`) asserts each one reads every variable, and a
   second test renders each template and asserts the computed style
   actually changes when the value changes. The existing
   `tests/unit/editor-printable-wrapper.test.ts` covers five templates
   and would not have caught the Jake defect — that is why it has to be
   widened.
3. **The estimator drifts from the real page count** once the settings
   are free-form. Mitigation: re-measure the page-count corpus and
   regenerate the formula and section-space tables, then re-run the
   estimator's own accuracy test against the new fixture.
4. **The editor and the printed page disagree** after a template edit.
   Mitigation: every spacing class is applied in both the editable and
   the read-only path of the same template, and the print-simulation
   test asserts the two agree.
5. **A default that normalizes one template's rhythm changes its
   appearance.** Mitigation: the new defaults are today's *most common*
   value, which tightens Minimal, Creative and Executive by 2–4px and
   Classic by 4–8px. This is deliberate — it is the white space the
   revision exists to remove — and it is listed here so it is a
   decision, not a surprise.

## Acceptance criteria

- [ ] Each of the nine spacing controls plus paper size accepts any
      value in its range and the value survives a reload.
- [ ] A resume with **no** stored settings prints at the tighter new
      defaults, and a resume stored under the old presets keeps the
      meaning of what it stored.
- [ ] Choosing A4 changes the printed page box to A4 and the paper
      container to `8.27in`, and the preview, share link and editor all
      agree on the width.
- [ ] A value outside the range is clamped, and a value off the step
      grid is rounded to it.
- [ ] A resume stored under the old preset enums reads back with the
      same meaning, and keeps its other settings when one field is bad.
- [ ] Every one of the six templates plus `classic-readonly` honours
      every one of the nine settings — asserted by a contract test that
      covers all seven files.
- [ ] Changing a setting changes the rendered document, asserted on
      computed styles, not on the presence of a class name.
- [ ] The editor preview and the printed page produce the same section
      rhythm for the same resume (the Classic defect).
- [ ] Jake's section rhythm changes when Section spacing changes.
- [ ] No template contains a spacing class that Tailwind drops — the
      build's CSS is checked for every `space-y-[var(--resume-bullet-gap)]`
      selector the
      templates use.
- [ ] The preview page and the public share link render the same layout
      as the editor.
- [ ] The Tight button sets every knob to its tight end; Reset restores
      the defaults.
- [ ] The assistant can read and set the values numerically, and its
      page estimate still matches the measured page counts.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` are green.

## Test plan

- **Unit — settings module**: ranges, clamping, rounding, the legacy
  preset → number map, per-field tolerance, the CSS-var mapping.
- **Unit — template contract**: for each of the seven template files,
  assert it reads each of the nine variables. A template that hard-codes
  a gap fails here.
- **DOM — settings reach the document**: render each template at two
  different values for each setting and assert the computed style
  differs. This is the test that would have caught all four defects.
- **DOM — print parity**: the editor render and the read-only render of
  the same resume agree on every spacing value.
- **Unit — build CSS**: parse the built stylesheet and assert every
  `var(--resume-*)` selector used by a template was emitted. This is the
  test that would have caught the dropped `.5` class.
- **Unit — estimator**: numeric settings map to a density vector; the
  measured accuracy is unchanged against the regenerated fixture.
- **Unit — agent tool**: the tool accepts numbers, clamps them, and
  reports the effective value.
- **Manual smoke**: open a long resume, drag every slider, print, and
  confirm the page count drops and nothing collides.

## Rollback plan

No migrations and no env changes, so rollback is a clean revert of this
branch. The stored JSONB is forward-compatible in one direction only
(numbers), which is why the revert must also restore the old
`coercePrintSettings` — a revert that leaves the numeric reader in place
would read old rows fine but write new-shaped values that the old reader
rejects. The revert therefore ships as one commit.

## Decisions taken (2026-11-30)

Both open questions were answered by the founder and are folded into this
plan.

1. **The default layout changes.** A resume with no stored print settings
   now prints tighter — the new defaults above. A resume whose settings
   were written under the old preset enums keeps the meaning of what was
   stored (see "Backward compatibility"), because a preset the user
   actually picked is a choice, not a default.
2. **Paper size is in scope.** Letter and A4 are both selectable, because
   a resume printed on A4 with a Letter page box is silently cropped.
   This means:
   - `@page { size: var(--resume-paper-size) }` instead of the fixed
     `size: letter`;
   - the paper **width** becomes a variable too, because the templates
     hard-code `max-w-[8.5in]` in seven places and A4 is `8.27in` wide;
   - the print harness and the page-fit tables must be re-measured per
     paper size, since A4 is both narrower and taller than Letter.

## Paper size

| | Width | Height |
|---|---|---|
| Letter | 8.5in | 11in |
| A4 | 8.27in | 11.69in |

Two CSS variables carry it: `--resume-paper-size` (`letter` / `A4`,
consumed by `@page`) and `--resume-paper-width` (the paper's width in
inches, consumed by the templates' `max-w-[var(--resume-paper-width)]`
and by the preview and
share pages' outer container).

The narrower A4 content column means text wraps earlier, so a resume
that fitted on one Letter page can spill onto two A4 pages at the same
font size — which is exactly why the page-fit tables have to be
re-measured rather than scaled.

