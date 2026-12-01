/**
 * Tests for the per-resume print-settings feature.
 *
 * Pin:
 *   - The nine numeric knobs' ranges, and that every range's endpoints
 *     sit on its own step grid (so a clamped value is always legal).
 *   - The defaults, and that they are TIGHTER than the old `standard`
 *     preset — the founder asked for tighter resumes across the board.
 *   - The legacy preset → number map, so a row written before the
 *     numeric shape keeps the MEANING of what it stored.
 *   - `coercePrintSettings`: field-tolerant, clamping, grid-snapping.
 *   - `printSettingsToCssVars` emits the eleven documented CSS custom
 *     properties in the documented units.
 *
 * Why the legacy map matters: the stored shape changed from preset
 * names to numbers, and the column is JSONB with no migration, so the
 * read path is the only thing standing between an old row and a
 * silently reset resume.
 */
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PRINT_SETTINGS,
  LEGACY_PRESET_VALUES,
  NUMERIC_SETTING_KEYS,
  PAPER_SIZES,
  PAPER_SIZE_VALUES,
  SETTING_KNOBS,
  TIGHT_PRINT_SETTINGS,
  clampSetting,
  coercePrintSettings,
  formatSettingValue,
  printSettingsSchema,
  printSettingsToCssVars
} from '@/lib/print-settings';

describe('SETTING_KNOBS', () => {
  it('exposes exactly the ten spacing knobs', () => {
    expect([...NUMERIC_SETTING_KEYS].sort()).toEqual(
      [
        'bulletGap',
        'entryGap',
        'fontSize',
        'headerGap',
        'headingGap',
        'indent',
        'itemSpacing',
        'lineHeight',
        'margin',
        'sectionSpacing'
      ].sort()
    );
  });

  it('puts every range endpoint on its own step grid', () => {
    // If (max - min) is not a whole number of steps, clamping to `max`
    // would snap BACK below the maximum — a value the user could never
    // reach by dragging the slider.
    for (const key of NUMERIC_SETTING_KEYS) {
      const { min, max, step } = SETTING_KNOBS[key];
      const steps = (max - min) / step;
      expect(Number.isInteger(steps)).toBe(true);
      expect(clampSetting(key, max)).toBeCloseTo(max, 6);
      expect(clampSetting(key, min)).toBeCloseTo(min, 6);
    }
  });

  it('lets the user go tighter than the old compact preset', () => {
    // The whole point of the revision: the old presets bottomed out at
    // a 0.5in margin, a 10pt body and a 1.2 line height.
    expect(SETTING_KNOBS.margin.min).toBeLessThan(0.5);
    expect(SETTING_KNOBS.fontSize.min).toBeLessThan(10);
    expect(SETTING_KNOBS.lineHeight.min).toBeLessThan(1.2);
    expect(SETTING_KNOBS.sectionSpacing.min).toBe(0);
    expect(SETTING_KNOBS.bulletGap.min).toBe(0);
  });
});

describe('DEFAULT_PRINT_SETTINGS', () => {
  it('is tighter than the old `standard` preset', () => {
    expect(DEFAULT_PRINT_SETTINGS.margin).toBe(0.5);
    expect(DEFAULT_PRINT_SETTINGS.fontSize).toBe(10.5);
    expect(DEFAULT_PRINT_SETTINGS.lineHeight).toBe(1.3);
  });

  it('defaults to Letter', () => {
    expect(DEFAULT_PRINT_SETTINGS.paperSize).toBe('letter');
  });

  it('every default is inside its own range and on the grid', () => {
    for (const key of NUMERIC_SETTING_KEYS) {
      const value = DEFAULT_PRINT_SETTINGS[key];
      expect(value).toBeGreaterThanOrEqual(SETTING_KNOBS[key].min);
      expect(value).toBeLessThanOrEqual(SETTING_KNOBS[key].max);
      expect(clampSetting(key, value)).toBeCloseTo(value, 6);
    }
  });
});

describe('TIGHT_PRINT_SETTINGS', () => {
  it('is at least as tight as the defaults on every knob', () => {
    for (const key of NUMERIC_SETTING_KEYS) {
      expect(TIGHT_PRINT_SETTINGS[key]).toBeLessThanOrEqual(
        DEFAULT_PRINT_SETTINGS[key]
      );
    }
  });

  it('stays inside every range', () => {
    for (const key of NUMERIC_SETTING_KEYS) {
      const value = TIGHT_PRINT_SETTINGS[key];
      expect(value).toBeGreaterThanOrEqual(SETTING_KNOBS[key].min);
      expect(value).toBeLessThanOrEqual(SETTING_KNOBS[key].max);
    }
  });

  it('is not the range minimum — tight, but still readable', () => {
    expect(TIGHT_PRINT_SETTINGS.margin).toBeGreaterThan(
      SETTING_KNOBS.margin.min
    );
    expect(TIGHT_PRINT_SETTINGS.fontSize).toBeGreaterThan(
      SETTING_KNOBS.fontSize.min
    );
  });
});

describe('LEGACY_PRESET_VALUES', () => {
  it('records what each old preset name meant', () => {
    expect(LEGACY_PRESET_VALUES.margin).toEqual({
      compact: 0.5,
      standard: 0.75,
      generous: 1
    });
    expect(LEGACY_PRESET_VALUES.fontSize).toEqual({
      small: 10,
      standard: 11,
      large: 12
    });
    expect(LEGACY_PRESET_VALUES.lineHeight).toEqual({
      compact: 1.2,
      standard: 1.4,
      relaxed: 1.6
    });
  });

  it('covers only the five knobs that existed in the old shape', () => {
    // The four new knobs have no legacy meaning — they take the
    // current default.
    expect(Object.keys(LEGACY_PRESET_VALUES).sort()).toEqual(
      ['fontSize', 'itemSpacing', 'lineHeight', 'margin', 'sectionSpacing'].sort()
    );
  });
});

describe('clampSetting', () => {
  it('clamps above the maximum', () => {
    expect(clampSetting('margin', 99)).toBe(SETTING_KNOBS.margin.max);
  });

  it('clamps below the minimum', () => {
    expect(clampSetting('margin', -5)).toBe(SETTING_KNOBS.margin.min);
  });

  it('snaps an off-grid value to the nearest step', () => {
    // 0.47 is not on the 0.05 grid; the nearest points are 0.45 and
    // 0.50.
    expect(clampSetting('margin', 0.47)).toBeCloseTo(0.45, 6);
    expect(clampSetting('margin', 0.48)).toBeCloseTo(0.5, 6);
  });

  it('kills floating-point dust', () => {
    // 0.025 * 3 is 0.07500000000000001 in binary floating point.
    expect(clampSetting('bulletGap', 0.075)).toBe(0.075);
  });

  it('falls back to the minimum for a non-finite value', () => {
    expect(clampSetting('fontSize', Number.NaN)).toBe(
      SETTING_KNOBS.fontSize.min
    );
    expect(clampSetting('fontSize', Number.POSITIVE_INFINITY)).toBe(
      SETTING_KNOBS.fontSize.min
    );
  });
});

describe('formatSettingValue', () => {
  it('appends the knob unit', () => {
    expect(formatSettingValue('margin', 0.5)).toBe('0.5in');
    expect(formatSettingValue('fontSize', 10.5)).toBe('10.5pt');
    expect(formatSettingValue('lineHeight', 1.3)).toBe('1.3×');
    expect(formatSettingValue('bulletGap', 0.1)).toBe('0.1rem');
  });
});

describe('printSettingsSchema', () => {
  it('accepts a complete well-formed object', () => {
    const parsed = printSettingsSchema.safeParse({
      paperSize: 'a4',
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
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects a value outside its range', () => {
    const parsed = printSettingsSchema.safeParse({
      ...DEFAULT_PRINT_SETTINGS,
      margin: 4
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects a legacy preset string on the write path', () => {
    // The write path is strict; only the READ path tolerates the old
    // shape.
    const parsed = printSettingsSchema.safeParse({
      ...DEFAULT_PRINT_SETTINGS,
      margin: 'compact'
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects a missing field', () => {
    const { headerGap: _omitted, ...withoutHeaderGap } =
      DEFAULT_PRINT_SETTINGS;
    expect(printSettingsSchema.safeParse(withoutHeaderGap).success).toBe(false);
  });
});

describe('coercePrintSettings', () => {
  it('returns DEFAULT_PRINT_SETTINGS on undefined', () => {
    expect(coercePrintSettings(undefined)).toEqual(DEFAULT_PRINT_SETTINGS);
  });

  it('returns DEFAULT_PRINT_SETTINGS on null', () => {
    expect(coercePrintSettings(null)).toEqual(DEFAULT_PRINT_SETTINGS);
  });

  it('returns DEFAULT_PRINT_SETTINGS on a non-object', () => {
    expect(coercePrintSettings(42)).toEqual(DEFAULT_PRINT_SETTINGS);
    expect(coercePrintSettings('hi')).toEqual(DEFAULT_PRINT_SETTINGS);
    expect(coercePrintSettings(true)).toEqual(DEFAULT_PRINT_SETTINGS);
  });

  it('reads the legacy preset strings as the numbers they meant', () => {
    // A row written before the numeric shape must keep its MEANING.
    expect(
      coercePrintSettings({
        margin: 'compact',
        lineHeight: 'relaxed',
        fontSize: 'small',
        sectionSpacing: 'relaxed',
        itemSpacing: 'compact'
      })
    ).toEqual({
      ...DEFAULT_PRINT_SETTINGS,
      margin: 0.5,
      lineHeight: 1.6,
      fontSize: 10,
      sectionSpacing: 2,
      itemSpacing: 0.5
    });
  });

  it('reads the new numeric shape', () => {
    expect(
      coercePrintSettings({
        paperSize: 'a4',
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
      })
    ).toEqual({
      paperSize: 'a4',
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
    });
  });

  it('falls back only for the fields that are actually bad', () => {
    // This used to be all-or-nothing: any invalid field reset the WHOLE
    // object to defaults. That is a silent data-loss pattern — adding one
    // new field to the schema would have reverted every resume's
    // carefully chosen margin back to standard.
    expect(coercePrintSettings({ margin: 'huge' })).toEqual(
      DEFAULT_PRINT_SETTINGS
    );
    expect(coercePrintSettings({ margin: 0.35 })).toEqual({
      ...DEFAULT_PRINT_SETTINGS,
      margin: 0.35
    });
  });

  it('keeps the other fields when one is missing entirely', () => {
    // A blob written before `headerGap` existed must not lose the
    // user's margin / line-height choices.
    const result = coercePrintSettings({ margin: 0.35, fontSize: 9.5 });
    expect(result.margin).toBe(0.35);
    expect(result.fontSize).toBe(9.5);
    expect(result.headerGap).toBe(DEFAULT_PRINT_SETTINGS.headerGap);
  });

  it('clamps an out-of-range number instead of storing it', () => {
    const result = coercePrintSettings({ margin: 99 });
    expect(result.margin).toBe(SETTING_KNOBS.margin.max);
  });

  it('snaps an off-grid number to the grid', () => {
    expect(coercePrintSettings({ margin: 0.48 }).margin).toBe(0.5);
  });

  it('rejects an unknown paper size', () => {
    expect(coercePrintSettings({ paperSize: 'tabloid' }).paperSize).toBe(
      'letter'
    );
  });
});

describe('printSettingsToCssVars', () => {
  it('emits the documented CSS custom properties in the documented units', () => {
    const cssVars = printSettingsToCssVars(DEFAULT_PRINT_SETTINGS);
    expect(cssVars).toEqual({
      '--resume-margin': '0.5in',
      '--resume-paper-size': 'letter',
      '--resume-paper-width': '8.5in',
      '--resume-line-height': 1.3,
      '--resume-font-size': '10.5pt',
      '--resume-section-spacing': '0.75rem',
      '--resume-item-spacing': '0.625rem',
      '--resume-heading-gap': '0.375rem',
      '--resume-entry-gap': '0.2rem',
      '--resume-bullet-gap': '0.1rem',
      '--resume-indent': '1.25rem',
      '--resume-header-gap': '1rem'
    });
  });

  it('switches the paper size and its width together', () => {
    const cssVars = printSettingsToCssVars({
      ...DEFAULT_PRINT_SETTINGS,
      paperSize: 'a4'
    });
    expect(cssVars['--resume-paper-size']).toBe('A4');
    expect(cssVars['--resume-paper-width']).toBe('8.27in');
  });

  it('reflects a custom value', () => {
    const cssVars = printSettingsToCssVars({
      ...DEFAULT_PRINT_SETTINGS,
      margin: 0.35,
      fontSize: 9.5
    });
    expect(cssVars['--resume-margin']).toBe('0.35in');
    expect(cssVars['--resume-font-size']).toBe('9.5pt');
  });
});

describe('PAPER_SIZE_VALUES', () => {
  it('exposes both paper sizes', () => {
    expect(PAPER_SIZES).toEqual(['letter', 'a4']);
  });

  it('uses the CSS page-size keywords', () => {
    expect(PAPER_SIZE_VALUES.letter.cssSize).toBe('letter');
    expect(PAPER_SIZE_VALUES.a4.cssSize).toBe('A4');
  });

  it('A4 is narrower and taller than Letter', () => {
    expect(PAPER_SIZE_VALUES.a4.widthIn).toBeLessThan(
      PAPER_SIZE_VALUES.letter.widthIn
    );
    expect(PAPER_SIZE_VALUES.a4.heightIn).toBeGreaterThan(
      PAPER_SIZE_VALUES.letter.heightIn
    );
  });
});
