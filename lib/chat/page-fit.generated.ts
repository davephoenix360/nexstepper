/**
 * MEASURED page-fit data — GENERATED, do not edit by hand.
 *
 * Produced by:
 *   node scripts/measure-page-counts.cjs --content=minimal
 *   node scripts/measure-page-formula.cjs
 *   node scripts/build-page-fit-table.cjs
 *
 * ## Where these numbers come from
 *
 * Every one of them is a real measurement: resumes were rendered through
 * the real templates under the real print CSS, printed to PDF, and the
 * PDF pages were counted. Nothing here is an estimate of an estimate.
 *
 * Two measurement details matter, and both were bugs first:
 *
 *   1. The DOM has to be measured at the PAPER CONTENT WIDTH (paper width
 *      minus the page margin), because that is the width the text wraps
 *      at when it prints. Measuring at the 8.5in screen width reports a
 *      shorter resume than the one that prints.
 *   2. The `@page` margin only applies once the per-resume CSS variable
 *      has been mirrored onto the root element. Until that happens the
 *      page box silently falls back to 0.4in — so a harness that prints
 *      too early measures the wrong margin for every single sample.
 *
 * ## The accuracy field
 *
 * `accuracy` is how often `ceil(height / usable)` reproduced the REAL
 * page count across the 27 measured content shapes for that template and
 * setting. It is reported rather than hidden: the assistant should say
 * "about" when it quotes a page count.
 *
 * Source: docs/plans/resume-length-guidelines.md
 */
export type PageFitSetting = 'standard' | 'compact' | 'tightest';

export interface PageFitFormula {
  template: string;
  setting: PageFitSetting;
  /** Inches of content with no job history: header, skills, education. */
  fixed: number;
  /** Inches one more work entry adds, before its bullets. */
  perRole: number;
  /** Inches one more bullet adds to a work entry. */
  perBullet: number;
  /** Inches of content that fit on one page at this setting. */
  usable: number;
  /** Width the content was measured at, in inches. */
  contentWidthIn: number | null;
  /** How often the formula reproduced the real page count. */
  accuracy: string | null;
}

export const PAGE_FIT_FORMULAS: PageFitFormula[] = [
  {
    "template": "classic",
    "setting": "standard",
    "fixed": 5.04,
    "perRole": 0.63,
    "perBullet": 0.25,
    "usable": 10,
    "contentWidthIn": 7.5,
    "accuracy": "27/27"
  },
  {
    "template": "classic",
    "setting": "compact",
    "fixed": 3.94,
    "perRole": 0.44,
    "perBullet": 0.16,
    "usable": 10.3,
    "contentWidthIn": 7.8,
    "accuracy": "27/27"
  },
  {
    "template": "classic",
    "setting": "tightest",
    "fixed": 3.66,
    "perRole": 0.41,
    "perBullet": 0.14,
    "usable": 10.3,
    "contentWidthIn": 7.8,
    "accuracy": "26/27"
  },
  {
    "template": "minimal",
    "setting": "standard",
    "fixed": 4.74,
    "perRole": 0.61,
    "perBullet": 0.26,
    "usable": 10,
    "contentWidthIn": 7.5,
    "accuracy": "27/27"
  },
  {
    "template": "minimal",
    "setting": "compact",
    "fixed": 3.53,
    "perRole": 0.42,
    "perBullet": 0.19,
    "usable": 10.3,
    "contentWidthIn": 7.8,
    "accuracy": "27/27"
  },
  {
    "template": "minimal",
    "setting": "tightest",
    "fixed": 3.29,
    "perRole": 0.4,
    "perBullet": 0.17,
    "usable": 10.3,
    "contentWidthIn": 7.8,
    "accuracy": "27/27"
  },
  {
    "template": "modern",
    "setting": "standard",
    "fixed": 5.16,
    "perRole": 0.63,
    "perBullet": 0.29,
    "usable": 10,
    "contentWidthIn": 7.5,
    "accuracy": "26/27"
  },
  {
    "template": "modern",
    "setting": "compact",
    "fixed": 3.84,
    "perRole": 0.48,
    "perBullet": 0.16,
    "usable": 10.3,
    "contentWidthIn": 7.8,
    "accuracy": "27/27"
  },
  {
    "template": "modern",
    "setting": "tightest",
    "fixed": 3.56,
    "perRole": 0.46,
    "perBullet": 0.14,
    "usable": 10.3,
    "contentWidthIn": 7.8,
    "accuracy": "27/27"
  },
  {
    "template": "executive",
    "setting": "standard",
    "fixed": 4.79,
    "perRole": 0.64,
    "perBullet": 0.29,
    "usable": 10,
    "contentWidthIn": 7.5,
    "accuracy": "27/27"
  },
  {
    "template": "executive",
    "setting": "compact",
    "fixed": 3.69,
    "perRole": 0.44,
    "perBullet": 0.21,
    "usable": 10.3,
    "contentWidthIn": 7.8,
    "accuracy": "27/27"
  },
  {
    "template": "executive",
    "setting": "tightest",
    "fixed": 3.46,
    "perRole": 0.41,
    "perBullet": 0.19,
    "usable": 10.3,
    "contentWidthIn": 7.8,
    "accuracy": "27/27"
  },
  {
    "template": "creative",
    "setting": "standard",
    "fixed": 4.75,
    "perRole": 0.64,
    "perBullet": 0.29,
    "usable": 10,
    "contentWidthIn": 7.5,
    "accuracy": "27/27"
  },
  {
    "template": "creative",
    "setting": "compact",
    "fixed": 3.56,
    "perRole": 0.44,
    "perBullet": 0.21,
    "usable": 10.3,
    "contentWidthIn": 7.8,
    "accuracy": "27/27"
  },
  {
    "template": "creative",
    "setting": "tightest",
    "fixed": 3.35,
    "perRole": 0.42,
    "perBullet": 0.19,
    "usable": 10.3,
    "contentWidthIn": 7.8,
    "accuracy": "27/27"
  },
  {
    "template": "jake",
    "setting": "standard",
    "fixed": 5.88,
    "perRole": 0.64,
    "perBullet": 0.25,
    "usable": 10,
    "contentWidthIn": 7.5,
    "accuracy": "26/27"
  },
  {
    "template": "jake",
    "setting": "compact",
    "fixed": 4.48,
    "perRole": 0.46,
    "perBullet": 0.16,
    "usable": 10.3,
    "contentWidthIn": 7.8,
    "accuracy": "27/27"
  },
  {
    "template": "jake",
    "setting": "tightest",
    "fixed": 4.16,
    "perRole": 0.43,
    "perBullet": 0.14,
    "usable": 10.3,
    "contentWidthIn": 7.8,
    "accuracy": "27/27"
  }
];

/** The largest number of work entries that still printed on one page. */
export const ROLES_THAT_FIT: Record<string, Record<string, number>> = {
  "classic": {
    "standard": 3,
    "compact": 6,
    "tightest": 7
  },
  "creative": {
    "standard": 3,
    "compact": 6,
    "tightest": 7
  },
  "executive": {
    "standard": 3,
    "compact": 6,
    "tightest": 6
  },
  "jake": {
    "standard": 3,
    "compact": 6,
    "tightest": 7
  },
  "minimal": {
    "standard": 3,
    "compact": 6,
    "tightest": 7
  },
  "modern": {
    "standard": 3,
    "compact": 6,
    "tightest": 7
  }
};

export const PAGE_FIT_TABLE = `How many roles fit on ONE page (measured — real resumes printed and counted):

| template | default settings | tightened layout | tightest preset |
|---|---|---|---|
| Classic | 3 roles | 6 roles | 7 roles |
| Creative | 3 roles | 6 roles | 7 roles |
| Executive | 3 roles | 6 roles | 6 roles |
| Jake | 3 roles | 6 roles | 7 roles |
| Minimal | 3 roles | 6 roles | 7 roles |
| Modern | 3 roles | 6 roles | 7 roles |

That is at three bullets per role. Fewer bullets per role fits more roles; more bullets fits fewer.

The height formula, so you can estimate a resume that is not in the table above:

\`\`\`
height_inches = fixed + roles x (perRole + bullets_per_role x perBullet)
pages         = ceil(height_inches / usable_inches_per_page)
\`\`\`

| template | setting | fixed | per role | per bullet | usable page |
|---|---|---|---|---|---|
| Classic | standard | 5.04in | 0.63in | 0.25in | 10.0in |
| Classic | compact | 3.94in | 0.44in | 0.16in | 10.3in |
| Classic | tightest | 3.66in | 0.41in | 0.14in | 10.3in |
| Minimal | standard | 4.74in | 0.61in | 0.26in | 10.0in |
| Minimal | compact | 3.53in | 0.42in | 0.19in | 10.3in |
| Minimal | tightest | 3.29in | 0.40in | 0.17in | 10.3in |
| Modern | standard | 5.16in | 0.63in | 0.29in | 10.0in |
| Modern | compact | 3.84in | 0.48in | 0.16in | 10.3in |
| Modern | tightest | 3.56in | 0.46in | 0.14in | 10.3in |
| Executive | standard | 4.79in | 0.64in | 0.29in | 10.0in |
| Executive | compact | 3.69in | 0.44in | 0.21in | 10.3in |
| Executive | tightest | 3.46in | 0.41in | 0.19in | 10.3in |
| Creative | standard | 4.75in | 0.64in | 0.29in | 10.0in |
| Creative | compact | 3.56in | 0.44in | 0.21in | 10.3in |
| Creative | tightest | 3.35in | 0.42in | 0.19in | 10.3in |
| Jake | standard | 5.88in | 0.64in | 0.25in | 10.0in |
| Jake | compact | 4.48in | 0.46in | 0.16in | 10.3in |
| Jake | tightest | 4.16in | 0.43in | 0.14in | 10.3in |

\`fixed\` is the skeleton — name, contact, summary, skills and education with no job history. Add the other sections from the section table below.`;
