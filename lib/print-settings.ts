/**
 * Per-resume print settings — free numeric layout controls.
 *
 * ## Why numbers instead of presets
 *
 * This used to be five three-way presets: margin (compact / standard /
 * generous), line height (compact / standard / relaxed), font size
 * (small / standard / large), section spacing and item spacing. Three
 * choices per knob, and they stopped well short of what a candidate
 * actually asks for. The tightest margin offered was `0.5in`, the
 * smallest body type `10pt`, the tightest line height `1.2` — and there
 * was **no control at all** over the gap under a section heading, the
 * gap between bullets, the gap between a role's title and its bullets,
 * or the band under the name block.
 *
 * "Make my resume fit on one page" therefore meant picking the
 * least-bad preset. Now every knob is a number on a continuous range,
 * and the four gaps that had no control at all have one.
 *
 * ## The knobs
 *
 * | knob             | unit | what it moves                              |
 * |------------------|------|--------------------------------------------|
 * | `margin`         | in   | the paper margin, on all four sides        |
 * | `fontSize`       | pt   | body text; headings scale with it          |
 * | `lineHeight`     | ×    | body line spacing                          |
 * | `sectionSpacing` | rem  | the gap between major sections             |
 * | `itemSpacing`    | rem  | the gap between entries inside a section   |
 * | `headingGap`     | rem  | the gap under a section heading            |
 * | `entryGap`       | rem  | an entry's title row → its content         |
 * | `bulletGap`      | rem  | the gap between bullets                    |
 * | `headerGap`      | rem  | the name block → the first section         |
 *
 * Plus `paperSize` (Letter / A4), because a resume printed on A4 with
 * a Letter page box is silently cropped.
 *
 * ## Defaults are tighter than the old `standard` preset
 *
 * The founder asked for tighter resumes across the board (2026-11-30),
 * so a resume with **no** stored settings now prints at `0.5in` margin,
 * `10.5pt` body, `1.3` line height and every spacing knob at the tight
 * end of its old range. Together those buy roughly 3½ inches of
 * vertical space on a two-page resume.
 *
 * A resume whose settings were written under the old preset enums keeps
 * the MEANING of what was stored (see `LEGACY_PRESET_VALUES`), because
 * a preset the user actually picked is a choice, not a default.
 *
 * ## Persistence shape
 *
 * Stored on the `resumes` row as `print_settings jsonb` — per-resume,
 * so variants can differ from their master. The column is nullable and
 * has no database default, which is what lets "no stored settings" mean
 * "use the current defaults".
 *
 * The read path is deliberately TOLERANT (`coercePrintSettings`): it
 * accepts the new numeric shape, the legacy preset strings, and junk,
 * and validates each field independently. The write path is STRICT
 * (`printSettingsSchema`): numbers only, clamped to their range. That
 * split is what makes the shape change need no migration.
 *
 * Out of scope (deferred): section reordering, multi-column layouts,
 * accent colours, custom date formats.
 */
import { z } from 'zod';
import type { CSSProperties } from 'react';

/* ─── Paper size ──────────────────────────────────────────────────────── */

/** The two paper sizes a resume can be printed on. */
export const PAPER_SIZES = ['letter', 'a4'] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];

export interface PaperSizeSpec {
  /** Paper width in inches. */
  widthIn: number;
  /** Paper height in inches. */
  heightIn: number;
  /**
   * The CSS `size` keyword for `@page`.
   *
   * CSS page-size keywords are ASCII case-insensitive, so `A4` is
   * valid. Verified in Chromium: `@page { size: var(--paper) }` with
   * `--paper: A4` produces a 594.96 × 841.92pt box, and `letter`
   * produces 612 × 792pt.
   */
  cssSize: string;
  /** Human label for the UI. */
  label: string;
}

export const PAPER_SIZE_VALUES: Record<PaperSize, PaperSizeSpec> = {
  letter: {
    widthIn: 8.5,
    heightIn: 11,
    cssSize: 'letter',
    label: 'Letter (8.5 × 11in)'
  },
  a4: {
    widthIn: 8.27,
    heightIn: 11.69,
    cssSize: 'A4',
    label: 'A4 (8.27 × 11.69in)'
  }
};

/* ─── The numeric knobs ───────────────────────────────────────────────── */

/** One knob's range, step and presentation. */
export interface KnobSpec {
  /** Smallest allowed value. */
  min: number;
  /** Largest allowed value. */
  max: number;
  /** Grid the value snaps to. */
  step: number;
  /** Unit suffix for display. Empty for a unitless multiplier. */
  unit: string;
  /** Label shown in the UI. */
  label: string;
  /** One-line explanation shown in the UI. */
  help: string;
}

/**
 * The single source of truth for every numeric knob's range.
 *
 * The Zod schema, the clamping helper, the UI sliders and the agent
 * tool all read these, so a range can never be stated twice and
 * disagree. Every `(max - min) / step` is an exact integer, so the
 * range's endpoints are always on the grid.
 */
export const SETTING_KNOBS = {
  margin: {
    min: 0.2,
    max: 1.5,
    step: 0.05,
    unit: 'in',
    label: 'Page margin',
    help: 'Paper margin on all four sides. The biggest single lever.'
  },
  fontSize: {
    min: 8,
    max: 14,
    step: 0.5,
    unit: 'pt',
    label: 'Font size',
    help: 'Body text size. Headings scale with it.'
  },
  lineHeight: {
    min: 1,
    max: 2,
    step: 0.05,
    unit: '×',
    label: 'Line height',
    help: 'Line spacing on body copy.'
  },
  sectionSpacing: {
    min: 0,
    max: 3,
    step: 0.025,
    unit: 'rem',
    label: 'Section spacing',
    help: 'The gap between major sections.'
  },
  itemSpacing: {
    min: 0,
    max: 2.5,
    step: 0.025,
    unit: 'rem',
    label: 'Item spacing',
    help: 'The gap between entries inside a section.'
  },
  headingGap: {
    min: 0,
    max: 1.5,
    step: 0.025,
    unit: 'rem',
    label: 'Heading gap',
    help: 'The gap under a section heading, before its content.'
  },
  entryGap: {
    min: 0,
    max: 1.5,
    step: 0.025,
    unit: 'rem',
    label: 'Entry gap',
    help: 'The gap between an entry title and its content.'
  },
  bulletGap: {
    min: 0,
    max: 0.75,
    step: 0.025,
    unit: 'rem',
    label: 'Bullet gap',
    help: 'The gap between bullets.'
  },
  indent: {
    min: 0,
    max: 2.5,
    step: 0.025,
    unit: 'rem',
    label: 'Indentation',
    help: 'How far bullets are indented under their entry. At 0 they sit flush with the title, which gives every line more width.'
  },
  headerGap: {
    min: 0,
    max: 2,
    step: 0.025,
    unit: 'rem',
    label: 'Header gap',
    help: 'The gap between the name block and the first section.'
  }
} as const satisfies Record<string, KnobSpec>;

/** The keys of the numeric knobs. */
export type NumericSettingKey = keyof typeof SETTING_KNOBS;

/** The numeric knob keys, in the order the UI presents them. */
export const NUMERIC_SETTING_KEYS = Object.keys(
  SETTING_KNOBS
) as NumericSettingKey[];

/* ─── Legacy presets (read path only) ────────────────────────────────── */

/**
 * What each old preset name meant, in the units the new knobs use.
 *
 * This exists ONLY to read rows written before the numeric shape. A
 * preset the user actually picked is a choice, not a default, so it
 * keeps its meaning: `margin: "compact"` reads back as `0.5`.
 *
 * The four knobs that did not exist in the old shape have no entry
 * here — they take the current default.
 */
export const LEGACY_PRESET_VALUES = {
  margin: { compact: 0.5, standard: 0.75, generous: 1 },
  lineHeight: { compact: 1.2, standard: 1.4, relaxed: 1.6 },
  fontSize: { small: 10, standard: 11, large: 12 },
  sectionSpacing: { compact: 0.75, standard: 1.25, relaxed: 2 },
  itemSpacing: { compact: 0.5, standard: 0.875, relaxed: 1.375 }
} as const;

/* ─── Zod schema (strict — the write path) ───────────────────────────── */

function numericField(key: NumericSettingKey) {
  const { min, max } = SETTING_KNOBS[key];
  return z.number().min(min).max(max);
}

/**
 * The write-path schema: numbers only.
 *
 * It is deliberately strict. The READ path is `coercePrintSettings`,
 * which accepts the legacy preset strings; this one does not, because
 * a tampered or stale client should be rejected rather than silently
 * reinterpreted.
 */
export const printSettingsSchema = z.object({
  paperSize: z.enum(PAPER_SIZES),
  margin: numericField('margin'),
  fontSize: numericField('fontSize'),
  lineHeight: numericField('lineHeight'),
  sectionSpacing: numericField('sectionSpacing'),
  itemSpacing: numericField('itemSpacing'),
  headingGap: numericField('headingGap'),
  entryGap: numericField('entryGap'),
  bulletGap: numericField('bulletGap'),
  indent: numericField('indent'),
  headerGap: numericField('headerGap')
});

export type PrintSettings = z.infer<typeof printSettingsSchema>;

/* ─── Defaults ────────────────────────────────────────────────────────── */

/**
 * The values a fresh resume gets, and the values `Reset` restores.
 *
 * Tighter than the old `standard` preset on purpose — see the file
 * header.
 */
export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  paperSize: 'letter',
  margin: 0.5,
  fontSize: 10.5,
  lineHeight: 1.3,
  sectionSpacing: 0.75,
  itemSpacing: 0.625,
  headingGap: 0.375,
  entryGap: 0.2,
  bulletGap: 0.1,
  indent: 1.25,
  headerGap: 1
};

/**
 * The `Tight` one-click layout — as tight as still reads well.
 *
 * Not the range minimums: a `0.2in` margin and a `1.0` line height are
 * reachable, but they are not what anyone should ship to an employer.
 */
export const TIGHT_PRINT_SETTINGS: PrintSettings = {
  paperSize: 'letter',
  margin: 0.35,
  fontSize: 9.5,
  lineHeight: 1.15,
  sectionSpacing: 0.4,
  itemSpacing: 0.4,
  headingGap: 0.2,
  entryGap: 0.125,
  bulletGap: 0.05,
  indent: 1.25,
  headerGap: 0.5
};

/**
 * The name of the JSONB column on the `resumes` row.
 *
 * Drizzle uses camelCase for the TS property and snake_case for the SQL
 * column. Keep them paired — see `lib/db/schema.ts`.
 */
export const PRINT_SETTINGS_COLUMN = 'printSettings';

/* ─── Clamping ────────────────────────────────────────────────────────── */

/**
 * Clamp a value into its knob's range and snap it to the knob's grid.
 *
 * Every range's `(max - min)` is an exact multiple of its step, so the
 * clamped value never lands off the grid. The result is rounded to four
 * decimals to kill floating-point dust (`0.025 * 3` is
 * `0.07500000000000001`).
 */
export function clampSetting(key: NumericSettingKey, value: number): number {
  const { min, max, step } = SETTING_KNOBS[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) return min;
  const clamped = Math.min(max, Math.max(min, value));
  const snapped = min + Math.round((clamped - min) / step) * step;
  return Number(snapped.toFixed(4));
}

/**
 * Format a value for display, e.g. `0.5in`, `10.5pt`, `1.3×`.
 *
 * Trailing zeros are dropped so `0.500` prints as `0.5`, and a whole
 * number prints as `1` rather than `1.00`. The number of decimals is
 * derived from the knob's step, so a value that only the finest grid
 * can express (`0.075rem`) is not displayed as `0.08rem`.
 */
export function formatSettingValue(
  key: NumericSettingKey,
  value: number
): string {
  const { step, unit } = SETTING_KNOBS[key];
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.05 ? 2 : 3;
  const fixed = value.toFixed(decimals);
  const trimmed = fixed.includes('.')
    ? fixed.replace(/0+$/, '').replace(/\.$/, '')
    : fixed;
  return `${trimmed}${unit}`;
}

/* ─── Coercion (read path) ────────────────────────────────────────────── */

/**
 * Read one field, accepting the new numeric shape, the legacy preset
 * names, and nothing else.
 *
 * Returns `undefined` for anything unusable so the caller can fall
 * back to that field's own default.
 */
function coerceField(
  key: NumericSettingKey,
  raw: unknown
): number | undefined {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return undefined;
    return clampSetting(key, raw);
  }
  if (typeof raw === 'string') {
    const legacy = (
      LEGACY_PRESET_VALUES as Record<string, Record<string, number> | undefined>
    )[key]?.[raw];
    if (typeof legacy === 'number') return clampSetting(key, legacy);
  }
  return undefined;
}

/**
 * Read printSettings off a resume-shaped object, falling back to
 * defaults if missing or invalid. Always returns a usable
 * `PrintSettings` — callers never have to null-check.
 *
 * ## Why this is FIELD-TOLERANT rather than all-or-nothing
 *
 * It used to `safeParse` the whole object and fall back to ALL defaults
 * on any failure. That is a silent data-loss pattern: adding one new
 * field to the schema would have made every resume stored before that
 * field existed fail the parse — and the user's carefully chosen
 * "compact margin" would silently revert to standard.
 *
 * So each field is validated independently and falls back to ITS OWN
 * default. One bad or missing field never disturbs the others.
 *
 * ## Why it accepts the legacy preset strings
 *
 * The stored shape changed from preset names to numbers. The column is
 * JSONB with no migration, so the old rows still hold
 * `{"margin": "compact", …}` and have to keep meaning what they meant.
 */
export function coercePrintSettings(value: unknown): PrintSettings {
  if (!value || typeof value !== 'object') return { ...DEFAULT_PRINT_SETTINGS };
  const raw = value as Record<string, unknown>;
  const out = { ...DEFAULT_PRINT_SETTINGS } as PrintSettings;

  for (const key of NUMERIC_SETTING_KEYS) {
    const parsed = coerceField(key, raw[key]);
    if (parsed !== undefined) {
      (out as Record<string, unknown>)[key] = parsed;
    }
  }

  if (
    typeof raw.paperSize === 'string' &&
    (PAPER_SIZES as readonly string[]).includes(raw.paperSize)
  ) {
    out.paperSize = raw.paperSize as PaperSize;
  }

  return out;
}

/* ─── CSS-var mapping ────────────────────────────────────────────────── */

/**
 * Convert print settings to a record of CSS custom properties. The
 * printable wrapper element gets these as inline `style`, so each
 * template picks them up via cascade without per-template rewrites.
 *
 * The keys are the contract consumed by `app/globals.css`:
 *   `--resume-margin`          → `@page { margin }`
 *   `--resume-paper-size`      → `@page { size }`
 *   `--resume-paper-width`     → the paper container's max-width
 *   `--resume-line-height`     → `.printable { line-height }`
 *   `--resume-font-size`       → `.printable { font-size }`
 *   `--resume-section-spacing` → between <section>s
 *   `--resume-item-spacing`    → between entries in a section
 *   `--resume-heading-gap`     → under a section heading
 *   `--resume-entry-gap`       → an entry title → its content
 *   `--resume-bullet-gap`      → between bullets
 *   `--resume-indent`          → the bullet indent
 *   `--resume-header-gap`      → the name block → the first section
 */
export function printSettingsToCssVars(
  settings: PrintSettings
): PrintSettingsCssVars {
  return {
    // CSS custom properties — React's CSSProperties type doesn't know
    // about them, so we cast the values to `string` to satisfy the
    // `Properties<string | number, string & {}>` constraint. The string
    // values are valid CSS (lengths, unitless numbers, color functions,
    // etc. — see each knob above).
    '--resume-margin': `${settings.margin}in`,
    '--resume-paper-size': PAPER_SIZE_VALUES[settings.paperSize].cssSize,
    '--resume-paper-width': `${PAPER_SIZE_VALUES[settings.paperSize].widthIn}in`,
    '--resume-line-height': settings.lineHeight,
    '--resume-font-size': `${settings.fontSize}pt`,
    '--resume-section-spacing': `${settings.sectionSpacing}rem`,
    '--resume-item-spacing': `${settings.itemSpacing}rem`,
    '--resume-heading-gap': `${settings.headingGap}rem`,
    '--resume-entry-gap': `${settings.entryGap}rem`,
    '--resume-bullet-gap': `${settings.bulletGap}rem`,
    '--resume-indent': `${settings.indent}rem`,
    '--resume-header-gap': `${settings.headerGap}rem`
  } as PrintSettingsCssVars;
}

/**
 * The `--resume-*` custom properties.
 *
 * Typed so callers can read them back by name — plain `CSSProperties`
 * does not allow indexing with a custom-property key.
 */
export type PrintSettingsCssVars = CSSProperties &
  Record<
    | '--resume-margin'
    | '--resume-paper-size'
    | '--resume-paper-width'
    | '--resume-line-height'
    | '--resume-font-size'
    | '--resume-section-spacing'
    | '--resume-item-spacing'
    | '--resume-heading-gap'
    | '--resume-entry-gap'
    | '--resume-bullet-gap'
    | '--resume-indent'
    | '--resume-header-gap',
    string | number
  >;

/**
 * One-line human summary of the current settings.
 *
 * Used in the chat system prompt so the assistant knows the layout
 * without a tool round-trip, and by the page-count measurement tooling.
 */
export function printSettingsSummary(settings: PrintSettings): string {
  const numeric = NUMERIC_SETTING_KEYS.map(
    (key) => `${key}=${formatSettingValue(key, settings[key])}`
  ).join(', ');
  return `paper=${settings.paperSize}, ${numeric}`;
}

/* ─── Server-action input schema ─────────────────────────────────────── */

export const updatePrintSettingsInputSchema = z.object({
  resumeId: z.string().min(1, 'Resume id is required'),
  settings: printSettingsSchema
});
export type UpdatePrintSettingsInput = z.infer<
  typeof updatePrintSettingsInputSchema
>;
