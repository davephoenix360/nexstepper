/**
 * How each resume template looks — on screen, in the printed PDF, and
 * in the Word / text exports.
 *
 * ONE table drives every surface. The editor and the share link render
 * through `components/resume-templates/document-template.tsx`, the Word
 * file through `lib/export/resume-docx.ts`, and both read their fonts,
 * sizes, rules and section lists from here — so a template cannot look
 * one way in the editor and another way in the downloaded file.
 *
 * Each template decides:
 *
 *   1. WHICH sections print, in WHAT order, under WHAT titles. Jake puts
 *      Education first and calls Skills "Technical Skills"; Minimal and
 *      Creative print six sections; Executive renames two. Both the
 *      .docx and the .txt follow this.
 *   2. Whether the Education block prints its coursework (only Jake).
 *   3. The typography of the Word file: font family, header alignment,
 *      name size and case, section-heading case, rule and accent colour.
 *      A .txt has no typography, so it takes only (1) and (2).
 *
 * The values are read off the templates themselves
 * (`components/resume-templates/*.tsx`). When a template changes its
 * section list or titles, change it here too —
 * `tests/unit/export/template-styles.test.ts` renders each template and
 * fails if the two disagree on the section order.
 *
 * Word has no web fonts, so each template maps to the closest font Word
 * and Google Docs both ship: Calibri for the sans templates, Georgia for
 * the serif ones (Executive, Jake).
 */

/** The section slugs the templates print, as `sectionSlug` names them. */
export type ExportSectionSlug =
  | 'summary'
  | 'experience'
  | 'projects'
  | 'skills'
  | 'education'
  | 'volunteer'
  | 'awards'
  | 'certificates'
  | 'publications'
  | 'languages'
  | 'interests'
  | 'references';

export type ExportSection = { slug: ExportSectionSlug; title: string };

export type ExportStyle = {
  /** Template id this style belongs to. */
  id: string;
  sections: ExportSection[];
  /** Does the Education block print `courses[]`? */
  printsCourses: boolean;
  /** The Word font name. */
  font: string;
  /** The CSS font stack for the same face. */
  fontStack: string;
  headerAlign: 'left' | 'center' | 'right';
  name: { sizeEm: number; bold: boolean; allCaps?: boolean; smallCaps?: boolean };
  headline: { allCaps?: boolean; italic?: boolean };
  /** Contact line colour (hex, no #). */
  contactColor?: string;
  /** A rule under the whole header block. */
  headerRule?: { color: string; sizeEighths: number };
  heading: {
    sizeEm: number;
    bold: boolean;
    allCaps?: boolean;
    smallCaps?: boolean;
    color: string;
    /** A rule under each section heading. */
    rule?: { color: string; sizeEighths: number };
  };
};

/**
 * Type sizes every template shares, as em of the body size. The HTML
 * document and the Word file both read these.
 */
export const DOC_SIZES = {
  headline: 1.15,
  entry: 1.05,
  small: 0.92
} as const;

const ACCENT = {
  indigo: '6366F1',
  slate: '64748B',
  rose: 'F43F5E'
} as const;

const ZINC_900 = '18181B';
const ZINC_700 = '3F3F46';
const ZINC_500 = '71717A';
const ZINC_300 = 'D4D4D8';

const SANS = "Calibri, Carlito, 'Segoe UI', Arial, sans-serif";
const SANS_LIGHT = "'Calibri Light', Calibri, Carlito, 'Segoe UI', Arial, sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";

const s = (slug: ExportSectionSlug, title: string): ExportSection => ({ slug, title });

/** The shared tail most templates print after the core sections. */
const TAIL: ExportSection[] = [
  s('awards', 'Awards'),
  s('certificates', 'Certificates'),
  s('publications', 'Publications'),
  s('languages', 'Languages'),
  s('interests', 'Interests'),
  s('references', 'References')
];

const CLASSIC: ExportStyle = {
  id: 'classic',
  sections: [
    s('summary', 'Summary'),
    s('experience', 'Experience'),
    s('projects', 'Projects'),
    s('skills', 'Skills'),
    s('education', 'Education'),
    s('volunteer', 'Volunteer'),
    ...TAIL
  ],
  printsCourses: false,
  font: 'Calibri',
  fontStack: SANS,
  headerAlign: 'left',
  name: { sizeEm: 2.29, bold: true },
  headline: {},
  contactColor: '52525B',
  headerRule: { color: ZINC_300, sizeEighths: 6 },
  heading: { sizeEm: 1.0, bold: true, allCaps: true, color: ZINC_700 }
};

export const EXPORT_STYLES: Record<string, ExportStyle> = {
  classic: CLASSIC,
  modern: {
    id: 'modern',
    sections: [
      s('summary', 'Summary'),
      s('experience', 'Experience'),
      s('projects', 'Projects'),
      s('education', 'Education'),
      s('skills', 'Skills'),
      s('volunteer', 'Volunteer'),
      ...TAIL
    ],
    printsCourses: false,
    font: 'Calibri',
    fontStack: SANS,
    headerAlign: 'left',
    name: { sizeEm: 2.67, bold: true },
    headline: { allCaps: true },
    contactColor: '52525B',
    headerRule: { color: ZINC_900, sizeEighths: 16 },
    heading: { sizeEm: 1.05, bold: true, allCaps: true, color: ZINC_900, rule: { color: ACCENT.indigo, sizeEighths: 8 } }
  },
  minimal: {
    id: 'minimal',
    sections: [
      s('summary', 'Summary'),
      s('experience', 'Experience'),
      s('skills', 'Skills'),
      s('education', 'Education'),
      s('projects', 'Projects'),
      s('volunteer', 'Volunteer')
    ],
    printsCourses: false,
    font: 'Calibri Light',
    fontStack: SANS_LIGHT,
    headerAlign: 'left',
    name: { sizeEm: 2.29, bold: false },
    headline: {},
    contactColor: ZINC_500,
    headerRule: { color: ACCENT.slate, sizeEighths: 4 },
    heading: { sizeEm: 0.95, bold: false, smallCaps: true, color: ZINC_500 }
  },
  executive: {
    id: 'executive',
    sections: [
      s('summary', 'Summary'),
      s('experience', 'Experience'),
      s('education', 'Education'),
      s('skills', 'Skills'),
      s('projects', 'Projects'),
      s('publications', 'Publications & Speaking'),
      s('volunteer', 'Board & Advisory Roles')
    ],
    printsCourses: false,
    font: 'Georgia',
    fontStack: SERIF,
    headerAlign: 'right',
    name: { sizeEm: 2.29, bold: true },
    headline: { allCaps: true },
    contactColor: '52525B',
    headerRule: { color: ZINC_300, sizeEighths: 6 },
    heading: { sizeEm: 0.95, bold: true, allCaps: true, color: '27272A', rule: { color: ACCENT.slate, sizeEighths: 6 } }
  },
  creative: {
    id: 'creative',
    sections: [
      s('summary', 'Summary'),
      s('experience', 'Experience'),
      s('skills', 'Skills'),
      s('education', 'Education'),
      s('projects', 'Projects'),
      s('volunteer', 'Volunteer')
    ],
    printsCourses: false,
    font: 'Calibri',
    fontStack: SANS,
    headerAlign: 'left',
    name: { sizeEm: 2.67, bold: true },
    headline: { allCaps: true },
    contactColor: ACCENT.rose,
    heading: { sizeEm: 1.05, bold: true, allCaps: true, color: ZINC_900, rule: { color: ACCENT.rose, sizeEighths: 12 } }
  },
  jake: {
    id: 'jake',
    sections: [
      s('summary', 'Summary'),
      s('education', 'Education'),
      s('experience', 'Experience'),
      s('projects', 'Projects'),
      s('skills', 'Technical Skills'),
      s('volunteer', 'Leadership / Extracurricular'),
      ...TAIL
    ],
    printsCourses: true,
    font: 'Georgia',
    fontStack: SERIF,
    headerAlign: 'center',
    name: { sizeEm: 2.48, bold: true, allCaps: false, smallCaps: true },
    headline: { italic: true },
    heading: { sizeEm: 1.14, bold: false, smallCaps: true, color: ZINC_900, rule: { color: ZINC_700, sizeEighths: 6 } }
  }
};

/** The export style for a template id; unknown ids get Classic, like `getTemplate`. */
export function exportStyleFor(templateId: string | undefined | null): ExportStyle {
  return (templateId && EXPORT_STYLES[templateId]) || CLASSIC;
}
