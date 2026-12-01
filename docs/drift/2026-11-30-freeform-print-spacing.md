# Drift — free-form print spacing and paper size

Date: 2026-11-30
Branch: `feat/freeform-print-spacing`
Plan: `docs/plans/freeform-print-spacing.md`
Predecessor: `docs/drift/2026-10-22-resume-formatting-and-agent-prompts.md`
(the print settings feature this revision replaces)

## Vision recap

The core loop is master → JD parse → score → optimize → share → review →
collab. The scorecard knows *why* a resume is weak; the editor lets the
candidate fix it. What the scorecard cannot do is make a two-page resume
fit on one page without cutting content — and "make it fit" is one of the
most common requests a resume tool gets.

The print settings existed for that, as five three-way presets. The
presets bottomed out at a `0.5in` margin, a `10pt` body and a `1.2` line
height, and there was **no control at all** over the gap under a section
heading, the gap between bullets, the gap between a role's title and its
bullets, or the band under the name block. So "make it fit" meant picking
the least-bad preset.

This revision replaces the presets with **nine free numeric controls** on
continuous ranges, adds the four missing gaps, adds **Letter / A4 paper
size**, and makes the shipped defaults tighter across the board.

The rule stayed narrow: the settings are a **layout** control, not a
content control. Nothing here changes the scoring engine, and the agent
still cuts content first and tightens layout second.

## Roadmap status

- **Now** — 🟡 Phase one of the free-form spacing work is committed
  locally on `feat/freeform-print-spacing` and merged into `main`
  locally with `--ff-only`. It is **not pushed and has no PR** — the
  founder's standing preference is to review and push.
- **Next** — 🟡 Enable the Pro subscription (Stripe live mode is active;
  the Pro product/price is still the gate), then Reviews and Liveblocks
  collab. Neither is touched here.
- **Later / parked** — ❌ Section reordering, multi-column layouts, accent
  colours, custom date formats and continuous (rather than
  nearest-preset) page-fit formulas are all still out of scope.

## What shipped

### Nine free numeric controls, plus the paper size

| Control | Range | Default | Unit |
|---|---|---|---|
| Page margin | 0.2 – 1.5 | 0.5 | in |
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

**Indentation** was added after the founder's own pass through the
feature: the bullet indent was a hard-coded `pl-5` — 20px on every bullet
line in every template, with no control over it at all. It is now the
`tenth` control, and at 0 the bullets sit flush with their entry's
title, which gives every line of body copy more width.

`SETTING_KNOBS` in `lib/print-settings.ts` is the single source of truth
for every range, step and unit. The Zod schema, the clamping helper, the
UI sliders and the agent's tool all read it, so a range can never be
stated twice and disagree. Every `(max - min)` is an exact multiple of
its step, so the endpoints of every range are reachable by dragging the
slider.

The popover is now sliders with a typed value, plus two one-click
shortcuts: **Tight** (every knob at its tight end — as tight as still
reads well, not the range minimums) and **Reset** (the defaults).
Persistence is debounced, because a slider fires a change event per pixel
of travel and the old code would have written to the database per frame.

### The defaults are tighter, on purpose

The founder asked (2026-11-30) for a tighter document across the board,
so a resume with **no stored settings** now prints at `0.5in` margin,
`10.5pt` body and `1.3` line height, with every spacing knob at the
tight end of its old range. Together those buy roughly **3½ inches** of
vertical space on a two-page resume — very often the difference between
two pages and one.

A resume whose settings were written under the old preset enums **keeps
the meaning of what was stored**: `margin: "compact"` reads back as
`0.5`. A preset the user actually picked is a choice, not a default, and
rewriting it silently would be the data-loss pattern this module was
already built to avoid.

**No migration.** The column is JSONB with no database default, and the
read path (`coercePrintSettings`) accepts the new numeric shape, the
legacy preset strings and junk — validating each field independently, so
one bad field never disturbs the others. The write path stays strict:
numbers only, clamped to range.

### Four defects closed — all verified, not inferred

Each of these was a "the user changed a setting and nothing happened"
bug. None was caught by the test suite.

**1. Jake ignored the Section spacing control entirely.**
`jake.tsx:158` had no `space-y-[var(--resume-section-spacing)]` on its
body wrapper, and Jake's sections carried a hard-coded `mb-5 last:mb-0`.
The existing wrapper test listed five templates and Jake was not one of
them — which is exactly why it survived.

**2. Classic's read-only path ignored it too.** `classic.tsx:180` (the
editor) had `space-y-[var(--resume-section-spacing)]`; the read-only
file that renders the **preview and print** path did not. The editor and
the printed page therefore had different section rhythm for the same
resume — and Classic's own file header says the two must change together.

**3. Three spacing classes produced no CSS at all.**
`minimal.tsx:333`, `executive.tsx:541` and `executive.tsx:667` used
`space-y-[var(--resume-item-gap-tight)].5`. Tailwind does not accept a
fractional modifier on an arbitrary value and **drops** the candidate.
Checked against the production build output
(`.next/static/chunks/*.css`), the emitted rules are exactly four
`space-y-` rules keyed on the item-gap variables, and none is
the `.5` variant:

```css
.space-y-\[var\(--resume-item-gap-tight\)\] > :not(:last-child) { … }
```

So Minimal's skills rows, Executive's skills rows and Executive's
publications bullets had **no vertical gap between their children at
all**.

**4. The public share link applied no print settings whatsoever.**
`app/r/[token]/page.tsx` rendered the template bare — no `.printable`
wrapper, no CSS variables. A candidate who tightened their resume in the
editor sent an employer a link that printed with the fallback `0.4in`
margin and the template's default type. The share route now renders the
owner's settings.

### The dead rule, and why "Compact" could never be compact

`app/globals.css` carried:

```css
:where(.printable > section + section),
:where(.printable > div + div) {
  margin-top: var(--resume-section-spacing, 1.25rem);
}
```

It matched **nothing**. Every template nests its `<section>`s at least
two levels below `.printable` (`div.printable` → template root → inner
div → `<section>`), so no template section is ever a direct child. The
comment above the rule claimed the opposite.

The consequence was real: the per-section `mb-5` (1.25rem) was the only
thing setting the gap on Classic and Jake, and `mb-5` is **larger** than
the compact preset's `0.75rem` — so the "Compact" section spacing could
not go below `1.25rem` there. The rule is gone, the per-section `mb-5`
was removed, and the templates now apply the gap themselves.

### The page inset belonged to the wrapper, and it made the preview lie

The page inset was applied **twice**: `.printable { padding:
var(--resume-margin) }` on screen, *and* each template's own hard-coded
`px-12 py-10`. In print the template's padding was zeroed and the
`@page` margin took over. So:

```text
screen: .printable margin (48px) + template px-12 (48px) = 96px of inset
print:  @page margin (48px)                              = 48px of inset
```

The editor preview was showing a **different text width** from the page
that would print — text wrapped differently on screen than on paper. The
inset now belongs to the template (`px-[var(--resume-margin)]`), the
wrapper adds nothing, and the editor, the preview and the share link all
lay the text out at (paper width − 2 × margin).

### Paper size

`@page { size: var(--resume-paper-size) }` — verified in Chromium
(2026-11-30) with a purpose-built probe: `--paper: A4` produces a
594.96 × 841.92pt box and `letter` produces 612 × 792pt, so the
variable form works. The paper's **width** became a variable too,
because the templates hard-coded `max-w-[8.5in]` in seven places and A4
is `8.27in` — a resume printed on A4 with a Letter page box is silently
cropped.

A4 is both narrower and taller than Letter, so text wraps earlier on it.
That is why the measured page-count tables are being regenerated rather
than scaled.

## Drift callouts

1. **No product drift.** No locked stack pick, no v1 scope change, no
   migration, no env var, no npm dependency, no new table, no second AI
   endpoint. The scoring engine does not read print settings and must not
   start to.
2. **The defaults changed.** A resume with no stored settings now prints
   tighter. This was the founder's explicit decision, and it is the one
   user-visible behaviour change that is not opt-in.
3. **The templates' page padding was unified.** Each template had its own
   hard-coded inset (`px-12`, `px-14`, `px-10`); they are all now the
   user's margin. That is a deliberate loss of per-template inset
   character, paid for print fidelity.
4. **The agent's tool changed shape.** `updatePrintSettings` takes
   numbers now, not preset names. The tool description was rewritten to
   state the ranges, and the executor clamps rather than rejecting.

## A trap worth writing down: Tailwind scans your Markdown

This cost real time and is very easy to repeat.

Tailwind v4 extracts class candidates from **every file in the project**,
including Markdown. A plan document that writes a utility in the
elaborate form — a bracketed value with a literal ellipsis standing in for
"any value" — becomes a **real candidate** with an unresolvable value.
Tailwind emits a placeholder rule:

```css
.max-w-\[…\] { max-width: …; }
```

which is **not valid CSS**. The production build survived it, but the dev
server failed with `Parsing CSS source code failed … Unexpected token
Ident("…")` and every page 500'd.

The fix is to write the *resolvable* form in prose — `max-w-[var(--resume-paper-width)]`
rather than a bracketed ellipsis. A candidate whose value is a real `var()` or a
real length compiles fine, so a documentation example that uses a real
value is harmless.

The deeper lesson is the one the repo already knows: **an invalid CSS
class is not an error, it is silence.** The `.5` modifier produced a
dropped candidate that cost three templates their bullet gap and made
no sound. A test that reads the **built stylesheet** and asserts a rule
exists for every variable the templates use is the only thing that
catches it.

## Verification

- `pnpm typecheck`: clean.
- `pnpm lint`: 0 errors (the known 137-warning backlog, unchanged).
- `pnpm test:count`: see the run recorded below.
- `pnpm build`: green, all routes produced, no new dynamic route.
- **New contract suite** — `tests/unit/print/template-spacing-contract.test.ts`,
  59 assertions over **all seven** template files, the three shared
  components, the editor / preview / share-link render paths, the root
  mirror and the stylesheet. It asserts every template reads the paper
  width, the margin and the section spacing; that no template carries a
  hard-coded section floor, bullet gap or paper width; that the share
  link applies the settings; and that the stylesheet declares every
  variable on `:root` and drives `@page` from variables. This is the
  test that would have caught all four defects.
- **Rewritten** `tests/unit/print-settings.test.ts` — the ranges and
  their grid alignment, the tighter defaults, the Tight preset, the
  legacy preset → number map, clamping, snapping, field tolerance, and
  the eleven CSS variables.
- **Verified in a real browser, by hand, on a long resume.** The
  Design Lab (`/dev/design-lab`) renders the six templates against the
  shared sample resume with the same `--resume-*` variables the editor
  uses. Every one of the ten sliders was moved and the rendered
  document's geometry re-measured:

  | control | set to | measured | expected |
  |---|---|---|---|
  | Page margin | 1.5in | text width 528px | 816 − 2×144 ✓ |
  | Font size | 14pt | 20.36px | 14 × 12/11 ✓ |
  | Line height | 1.0 | 20.36px | = the font size ✓ |
  | Section spacing | 3rem | 48px | 3 × 16 ✓ |
  | Item spacing | 2.5rem | 40px / 46px | the gap and the wide gap ✓ |
  | Heading gap | 1.5rem | 24px | 1.5 × 16 ✓ |
  | Entry gap | 1.5rem | 24px | 1.5 × 16 ✓ |
  | Bullet gap | 0.75rem | 12px | 0.75 × 16 ✓ |
  | Indentation | 0 | 0px, bullets flush with the section edge | 0 ✓ |
  | Header gap | 2rem | 32px | 2 × 16 ✓ |

  Every other measurement stayed **exactly** at its baseline value while
  a given control moved, so no two controls are cross-wired. `Reset`
  returned all ten sliders and every measured value to the baseline.
- **Printed to PDF, not just measured on screen.** Letter prints a
  612×792pt box and A4 prints 595×842pt — the paper-size control
  genuinely reaches the printed page box. And a 4-role resume goes from
  **2 pages to 1** between the default layout and the Tight preset.
- **Measured**: the page-count sweep was re-run against the new
  templates (`node scripts/measure-page-counts.cjs --content=minimal
  --fresh`) and the page-fit and section-space tables regenerated from
  the new measurements, because the templates' typography and spacing
  changed and the old tables no longer described reality.
  - 486 resumes printed through the real templates under the real print
    CSS, pages counted. The committed fixture is rebuilt from that
    sweep by `scripts/build-page-count-fixture.cjs`, which refuses to
    write a fixture that is missing any combination — a partial fixture
    would silently narrow the accuracy test.
  - The height model now reproduces **483 of 486** page counts (99.4%),
    up from 478 of 486 (98.4%) before.
  - **The headline number — roles that fit on one page** (2 bullets per
    role, measured):

    | template | old default | NEW default | Tight preset |
    |---|---|---|---|
    | Classic | 2 | **4** | 8 |
    | Minimal | 2 | **4** | 8 |
    | Modern | 2 | **3** | 8 |
    | Executive | 1 | **4** | 7 |
    | Creative | 1 | **4** | 7 |
    | Jake | 1 | **3** | 7 |

    That is roughly **double** the roles per page for the default
    layout, in every template, from one change set — and the one-click
    Tight preset reaches seven or eight.
  - The measured `fixed` height of a resume with no job history fell
    from ~5.9in to ~5.0in, and the per-role height from ~0.64in to
    ~0.63in, with the usable page growing from 9.5in to **10in**
    because the margin is 0.5in now.
- **The measured layouts are the PRODUCT's layouts, not abstract
  presets.** `standard` is the shipped **default** settings, `compact`
  is the shipped **Tight** preset, and `tightest` is the Tight preset
  with a smaller body type. That matters because the most common resume
  in the product is one with no stored settings — so the estimator's
  standard case has to describe what those actually print. The
  estimator's density thresholds and preset vectors are now DERIVED
  from those layouts rather than hand-written, and a test asserts the
  measurement harness and the estimator measure the same numbers — the
  same "an accuracy record that no longer describes the code" trap the
  Jev corpus fixture fell into.

## Action items

1. Push `feat/freeform-print-spacing` and open a PR linking the plan
   and this memo. **Not pushed yet** — per the founder's standing
   preference, the work is committed locally and the push is theirs.
2. Verify the printed output in a real browser: open a long resume,
   drag every slider, print, and confirm the page count drops and
   nothing collides. The founder does the manual app testing.
3. Consider whether the same "invalid class is silence" trap is worth a
   repo-wide test that scans the built stylesheet for every `var(--resume-*)`
   selector the templates use.
4. The public share link now renders the owner's print settings — that is
   a **behaviour change for anyone who already shared a link**. It is the
   correct behaviour (the link should show what the owner sees), but it
   is worth saying out loud in the release notes.
