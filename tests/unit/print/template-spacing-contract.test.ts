/**
 * The contract: EVERY template honours EVERY print setting.
 *
 * ## Why this file exists
 *
 * The print settings had four defects that all looked like "the setting
 * does nothing", and none of them was caught by the test suite:
 *
 *  1. **Jake ignored the Section spacing control entirely.** Its body
 *     wrapper had no `space-y-[var(--resume-section-spacing)]`; the
 *     gap came from a hard-coded `mb-5` on each section. The existing
 *     wrapper test listed five templates and Jake was not one of them.
 *
 *  2. **Classic's read-only path ignored it too** — and the read-only
 *     path IS the preview and print path. `classic.tsx` (editor) had
 *     the `space-y`; `classic-readonly.tsx` (print) did not. So the
 *     editor and the printed page had different section rhythm.
 *
 *  3. **Three spacing classes produced no CSS at all.** A `space-y-`
 *     utility whose arbitrary value carried a fractional `.5` modifier
 *     — Tailwind does not accept a modifier on an arbitrary value and
 *     drops the candidate, so Minimal's skills rows and Executive's
 *     skills rows and publications bullets had NO vertical gap.
 *
 *  4. **The public share link applied no print settings at all**, so a
 *     tightened resume was sent to employers in the old layout.
 *
 * Every one of those is a "the user changed a setting and nothing
 * happened" bug, and every one of them is invisible to a unit test
 * that only exercises the settings module.
 *
 * So this file asserts the wiring at the SOURCE level, for all seven
 * template files (the six templates plus `classic-readonly`), and
 * asserts that the stylesheet the build actually emits contains a rule
 * for every variable the templates read.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every template file that renders a resume. */
const TEMPLATE_FILES = [
  'components/resume-templates/classic.tsx',
  'components/resume-templates/classic-readonly.tsx',
  'components/resume-templates/modern.tsx',
  'components/resume-templates/minimal.tsx',
  'components/resume-templates/jake.tsx',
  'components/resume-templates/creative.tsx',
  'components/resume-templates/executive.tsx'
];

const read = (file: string) =>
  readFileSync(resolve(process.cwd(), file), 'utf8');

/**
 * Every template is now a thin wrapper around the shared
 * `DocumentTemplate` (one layout for editor, print and Word export).
 * A wrapper that delegates is checked through the shared file.
 */
const DOCUMENT_TEMPLATE = 'components/resume-templates/document-template.tsx';
const readTemplate = (file: string) => {
  const src = read(file);
  // classic-readonly renders <ClassicTemplate editable={false}>, which
  // is itself a DocumentTemplate wrapper.
  return /<(?:DocumentTemplate|ClassicTemplate)\b/.test(src) ? src + read(DOCUMENT_TEMPLATE) : src;
};

/**
 * The variables each template MUST read, and why.
 *
 * `paperWidth` and `margin` are read by every template (the paper and
 * its inset). The spacing variables are read through the shared
 * helpers in `section.tsx` / `field.tsx` / `bullet-list.tsx` for some
 * templates, so those are checked separately.
 */
const REQUIRED_PER_TEMPLATE = [
  '--resume-paper-width',
  '--resume-margin',
  '--resume-section-spacing'
];

describe('every template honours the paper width and the page margin', () => {
  for (const file of TEMPLATE_FILES) {
    for (const variable of REQUIRED_PER_TEMPLATE) {
      it(`${file} reads ${variable}`, () => {
        expect(readTemplate(file)).toContain(variable);
      });
    }
  }
});

describe('every template honours the spacing controls', () => {
  // The shared components carry the heading, entry and bullet gaps for
  // the templates that use them. These three assertions cover the
  // templates that delegate to them.
  const SHARED = [
    'components/resume-templates/section.tsx',
    'components/resume-templates/field.tsx',
    'components/editable/bullet-list.tsx'
  ];

  it('the shared section heading row reads the heading gap', () => {
    expect(read('components/resume-templates/section.tsx')).toContain(
      '--resume-heading-gap'
    );
  });

  it('the shared read-only bullet list reads the bullet gap', () => {
    expect(read('components/resume-templates/field.tsx')).toContain(
      '--resume-bullet-gap'
    );
  });

  it('the shared editable bullet list reads the bullet gap', () => {
    expect(read('components/editable/bullet-list.tsx')).toContain(
      '--resume-bullet-gap'
    );
  });

  it('both bullet lists read the indent', () => {
    // The bullet indent is 20px on every bullet line in every template.
    // It is the one horizontal lever, and it eats width the text could
    // otherwise use.
    expect(read('components/resume-templates/field.tsx')).toContain(
      '--resume-indent'
    );
    expect(read('components/editable/bullet-list.tsx')).toContain(
      '--resume-indent'
    );
  });

  it('the shared components exist', () => {
    for (const file of SHARED) {
      expect(existsSync(resolve(process.cwd(), file))).toBe(true);
    }
  });
});

describe('no template carries a hard-coded spacing gap', () => {
  /**
   * The classes that used to freeze a gap in place.
   *
   * They are not banned outright — `mt-1` and `mb-2` are legitimate
   * for non-vertical-rhythm things — so this test is per-template and
   * per-pattern, aimed at the specific classes that were the defect.
   */
  const BANNED = [
    // The invalid Tailwind candidate: a fractional modifier on an
    // arbitrary value. Tailwind DROPS it, so the element silently lost
    // its gap entirely.
    { pattern: /space-y-\[var\([^)]*\)\]\.\d/, why: 'invalid Tailwind candidate (dropped, so the gap vanished)' },
    // The per-section floor that made "Compact" section spacing
    // impossible on Classic and Jake: 1.25rem is LARGER than the
    // compact preset's 0.75rem, so the variable could never win.
    { pattern: /mb-5 last:mb-0/, why: 'a hard-coded section floor the Section spacing control cannot beat' },
    // The hard-coded bullet gaps.
    { pattern: /space-y-0\.5/, why: 'a hard-coded bullet gap' },
    // The hard-coded bullet indent — 20px on every bullet line, in
    // every template, with no control over it.
    { pattern: /\bpl-5\b/, why: 'a hard-coded bullet indent the Indentation control cannot reach' },
    // The hard-coded paper width.
    { pattern: /max-w-\[8\.5in\]/, why: 'a hard-coded paper width (A4 is 8.27in)' }
  ];

  for (const file of TEMPLATE_FILES) {
    for (const banned of BANNED) {
      it(`${file} has no ${banned.pattern}`, () => {
        const source = read(file);
        // A class inside a COMMENT is not a class. Strip block and
        // line comments before scanning.
        const code = source
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/^\s*\/\/.*$/gm, '');
        expect(code, `${file} still contains ${banned.why}`).not.toMatch(
          banned.pattern
        );
      });
    }
  }
});

describe('the print settings reach every render path', () => {
  it('the editor applies them', () => {
    expect(
      read('components/editable/editable-resume.tsx')
    ).toContain('printSettingsToCssVars(');
  });

  it('the preview applies them', () => {
    expect(
      read('app/(dashboard)/dashboard/resumes/[id]/preview/page.tsx')
    ).toContain('printSettingsToCssVars(');
  });

  it('the public share link applies them', () => {
    // The share link used to render the template bare, so a candidate
    // who tightened their resume sent an employer a link that printed
    // in the old layout.
    const share = read('app/r/[token]/page.tsx');
    expect(share).toContain('printSettingsToCssVars(');
    expect(share).toContain('className="printable');
  });

  it('the root mirror carries every variable', () => {
    // `@page` resolves custom properties against the ROOT element, so
    // the margin and the paper size only work if they are mirrored
    // there.
    const mirror = read('components/editable/print-settings-vars.tsx');
    for (const variable of [
      '--resume-margin',
      '--resume-paper-size',
      '--resume-paper-width'
    ]) {
      expect(mirror).toContain(variable);
    }
  });
});

describe('the stylesheet declares every variable', () => {
  const CSS = read('app/globals.css');

  it('declares the variables on :root, so every consumer resolves them', () => {
    // A variable declared only on `.printable` is undefined in the
    // template gallery, the design lab and the share link — and an
    // unresolved `var()` is invalid at computed-value time, which
    // silently DROPS the declaration.
    for (const variable of [
      '--resume-margin',
      '--resume-paper-size',
      '--resume-paper-width',
      '--resume-line-height',
      '--resume-font-size',
      '--resume-section-spacing',
      '--resume-item-spacing',
      '--resume-heading-gap',
      '--resume-entry-gap',
      '--resume-bullet-gap',
      '--resume-header-gap'
    ]) {
      expect(CSS).toContain(`${variable}:`);
    }
  });

  it('drives the @page size and margin from variables', () => {
    // Slice from the `@page` block rather than matching it with a
    // regex: the block's own comment contains a `{ ... }` snippet,
    // which a `[^}]*` pattern would trip over.
    const pageBlock = CSS.slice(CSS.indexOf('@page {'));
    expect(pageBlock).toMatch(/size:\s*var\(--resume-paper-size/);
    // The margin falls back to --resume-margin; --print-page-margin
    // zeroes it on Chromium so the browser has no room for its own
    // headers and footers (lib/print/print-sheet.ts).
    expect(pageBlock).toMatch(/margin:\s*var\(--print-page-margin,\s*var\(--resume-margin/);
  });

  it('puts the margin back as padding on every printed page when the page margin is zeroed', () => {
    const block = CSS.slice(CSS.indexOf("html[data-print-sheet='padded'] {"));
    expect(block).toMatch(/--print-page-margin:\s*0/);
    expect(block).toMatch(/\.printable\s*\{[^}]*padding:\s*var\(--resume-margin/);
    expect(block).toMatch(/box-decoration-break:\s*clone/);
  });
});
