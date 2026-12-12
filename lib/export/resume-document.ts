/**
 * The resume as a flat list of blocks, for the file exports.
 *
 * ## Why a block model
 *
 * Word (.docx) and plain-text (.txt) exports must say the SAME thing
 * as the printed PDF: same sections, same order, same hidden-section
 * choices, same "an empty section prints nothing" rule. Building one
 * neutral list of blocks from `ResumeData` and then rendering it twice
 * keeps both formats in step — a rule fixed here is fixed for both.
 *
 * Which sections print, in what order and under what titles, follows
 * the resume's template (`template-styles.ts`): Jake leads with
 * Education, Minimal prints six sections, Executive renames two.
 *
 * ## The text is unchanged
 *
 * Like the rich-text overlay, nothing here alters a stored character.
 * Bold / italic / underline marks are carried as runs so the Word file
 * keeps the candidate's formatting; the plain-text export simply joins
 * the run texts back together.
 *
 * Pure and DOM-free: runs in the browser at click time and in tests.
 */

import {
  isResumeSectionEmpty,
  isSectionHiddenFromPrint,
  type ResumeData
} from '@/lib/resume-schema/resume-data';
import type { RichMark } from '@/lib/resume-schema/rich-text';
import { resolveSpans, toSegments } from '@/lib/rich-text/resolve';
import {
  basicsPath,
  entryItemPath,
  entryPath,
  positionPath,
  profilePath,
  projectDescriptionPath,
  projectHighlightPath,
  projectKeywordPath,
  skillKeywordPath,
  skillNamePath,
  workCompanyPath,
  workHighlightPath
} from '@/lib/rich-text/paths';
import { PRINTABLE_PART_SLUGS } from '@/lib/print/print-slugs';

import { exportStyleFor, type ExportSectionSlug } from './template-styles';

/** One run of text with the marks that apply to all of it. */
export type ExportRun = { text: string; marks?: RichMark[] };

export type ExportBlock =
  | { kind: 'name'; runs: ExportRun[] }
  | { kind: 'headline'; runs: ExportRun[] }
  | { kind: 'contact'; runs: ExportRun[] }
  | { kind: 'heading'; text: string }
  /** An entry's title row: "Acme Corp" on the left, "2020 – Present" on the right. */
  | { kind: 'entry'; runs: ExportRun[]; meta?: string }
  /** A sub-row inside an entry (a position under a company). */
  | { kind: 'subentry'; runs: ExportRun[]; meta?: string }
  | { kind: 'paragraph'; runs: ExportRun[]; italic?: boolean }
  | { kind: 'bullet'; runs: ExportRun[] };

const isSet = (v: string | undefined | null): v is string =>
  typeof v === 'string' && v.trim().length > 0;

/**
 * Same rule as the templates' `DateRange`: a date that starts with a
 * four-digit year collapses to the year; anything else is kept as the
 * candidate typed it.
 */
function formatDate(d: string | undefined): string {
  if (!d || !d.trim()) return '';
  const m = /^(\d{4})/.exec(d.trim());
  return m ? m[1] : d.trim();
}

/**
 * "2020 – 2023", "2022 – Present", or "2024" alone when only the end
 * is set. Empty when neither is. Mirrors `DateRange`.
 */
export function formatDateRange(start?: string, end?: string): string {
  const s = formatDate(start);
  const e = formatDate(end);
  if (!s && !e) return '';
  if (!s) return e;
  return `${s} – ${e || 'Present'}`;
}

/** A single location string, as printed: "Toronto, ON, CA". */
function formatLocation(data: ResumeData): string {
  const loc = data.sections.basics.location;
  return [loc.city, loc.region, loc.countryCode].filter(isSet).join(', ');
}

/** Plain text of a list of runs. */
export function runsText(runs: ExportRun[]): string {
  return runs.map((r) => r.text).join('');
}

export function buildResumeDocument(data: ResumeData): ExportBlock[] {
  const { sections } = data;
  const style = exportStyleFor(data.template);
  const b = sections.basics;
  const blocks: ExportBlock[] = [];

  /**
   * The runs of one stored leaf, with the formatting overlay applied.
   * Spans are re-anchored first, so a mark whose text moved is dropped
   * rather than applied to the wrong words.
   */
  const leaf = (path: string, value: string): ExportRun[] => {
    const { spans } = resolveSpans(value, data.formatting?.[path]);
    return toSegments(value, spans).map((s) =>
      s.marks.length > 0 ? { text: s.text, marks: s.marks } : { text: s.text }
    );
  };
  const plain = (text: string): ExportRun => ({ text });

  /** Join leaves with a separator, skipping blanks. */
  const joinRuns = (parts: ExportRun[][], sep: string): ExportRun[] => {
    const out: ExportRun[] = [];
    parts
      .filter((p) => runsText(p).trim().length > 0)
      .forEach((p, i) => {
        if (i > 0) out.push(plain(sep));
        out.push(...p);
      });
    return out;
  };

  const show = (slug: string) =>
    !isSectionHiddenFromPrint(data, slug) && !isResumeSectionEmpty(data, slug);

  // --- Header -----------------------------------------------------------
  if (isSet(b.name)) blocks.push({ kind: 'name', runs: leaf(basicsPath('name'), b.name) });
  if (isSet(b.label)) {
    blocks.push({ kind: 'headline', runs: leaf(basicsPath('label'), b.label) });
  }

  const location = formatLocation(data);
  const contact = joinRuns(
    [
      isSet(b.email) ? leaf(basicsPath('email'), b.email) : [],
      isSet(b.phone) ? leaf(basicsPath('phone'), b.phone) : [],
      location ? [plain(location)] : [],
      isSet(b.url) ? leaf(basicsPath('url'), b.url) : []
    ],
    ' | '
  );
  if (contact.length > 0) blocks.push({ kind: 'contact', runs: contact });

  // Profiles print the link when there is one (a Word / ATS reader needs
  // the URL, not just "LinkedIn"), otherwise "Network: username".
  const profiles = joinRuns(
    b.profiles.map((p, i) => {
      if (!isSet(p.network) && !isSet(p.url)) return [];
      if (isSet(p.url)) {
        return [
          ...(isSet(p.network) ? [...leaf(profilePath(i, 'network'), p.network), plain(': ')] : []),
          ...leaf(profilePath(i, 'url'), p.url)
        ];
      }
      return [
        ...leaf(profilePath(i, 'network'), p.network),
        ...(isSet(p.username) ? [plain(': '), ...leaf(profilePath(i, 'username'), p.username)] : [])
      ];
    }),
    ' | '
  );
  if (profiles.length > 0) blocks.push({ kind: 'contact', runs: profiles });

  // --- Sections, in the template's order, under the template's titles ---
  const sectionBodies: Record<ExportSectionSlug, () => void> = {
    summary: () => {
      blocks.push({ kind: 'paragraph', runs: leaf(basicsPath('summary'), b.summary) });
    },
    experience: () => {
      sections.work.forEach((w, i) => {
        const titleRuns = joinRuns(
          [
            isSet(w.company) ? leaf(workCompanyPath(i), w.company) : [],
            isSet(w.location) ? leaf(entryPath('work', i, 'location'), w.location) : []
          ],
          ', '
        );
        if (titleRuns.length > 0) blocks.push({ kind: 'entry', runs: titleRuns });
        if (isSet(w.description)) {
          blocks.push({
            kind: 'paragraph',
            italic: true,
            runs: leaf(entryPath('work', i, 'description'), w.description)
          });
        }
        w.positions.forEach((p, j) => {
          const dates = formatDateRange(p.startDate, p.endDate);
          if (isSet(p.title) || dates) {
            blocks.push({
              kind: 'subentry',
              runs: isSet(p.title) ? leaf(positionPath(i, j, 'title'), p.title) : [],
              meta: dates || undefined
            });
          }
          p.highlights.forEach((h, k) => {
            if (isSet(h)) blocks.push({ kind: 'bullet', runs: leaf(workHighlightPath(i, j, k), h) });
          });
        });
      });
    },
    projects: () => {
      sections.projects.forEach((p, i) => {
        const dates = formatDateRange(p.startDate, p.endDate);
        const titleRuns = joinRuns(
          [
            isSet(p.name) ? leaf(entryPath('projects', i, 'name'), p.name) : [],
            isSet(p.url) ? leaf(entryPath('projects', i, 'url'), p.url) : []
          ],
          ' | '
        );
        if (titleRuns.length > 0 || dates) {
          blocks.push({ kind: 'entry', runs: titleRuns, meta: dates || undefined });
        }
        if (isSet(p.description)) {
          blocks.push({ kind: 'paragraph', runs: leaf(projectDescriptionPath(i), p.description) });
        }
        p.highlights.forEach((h, k) => {
          if (isSet(h)) blocks.push({ kind: 'bullet', runs: leaf(projectHighlightPath(i, k), h) });
        });
        const keywords = joinRuns(
          p.keywords.map((kw, k) => (isSet(kw) ? leaf(projectKeywordPath(i, k), kw) : [])),
          ', '
        );
        if (keywords.length > 0) {
          blocks.push({ kind: 'paragraph', runs: [plain('Technologies: '), ...keywords] });
        }
      });
    },
    skills: () => {
      sections.skills.forEach((s, i) => {
        const keywords = joinRuns(
          s.keywords.map((kw, k) => (isSet(kw) ? leaf(skillKeywordPath(i, k), kw) : [])),
          ', '
        );
        if (!isSet(s.name) && keywords.length === 0) return;
        const name = isSet(s.name)
          ? leaf(skillNamePath(i), s.name).map((r) => ({
              ...r,
              marks: Array.from(new Set<RichMark>(['bold', ...(r.marks ?? [])]))
            }))
          : [];
        blocks.push({
          kind: 'paragraph',
          runs: [...name, ...(name.length && keywords.length ? [plain(': ')] : []), ...keywords]
        });
      });
    },
    education: () => {
      sections.education.forEach((e, i) => {
        const dates = formatDateRange(e.startDate, e.endDate);
        const titleRuns = joinRuns(
          [
            isSet(e.institution) ? leaf(entryPath('education', i, 'institution'), e.institution) : [],
            isSet(e.location) ? leaf(entryPath('education', i, 'location'), e.location) : []
          ],
          ', '
        );
        if (titleRuns.length > 0 || dates) {
          blocks.push({ kind: 'entry', runs: titleRuns, meta: dates || undefined });
        }
        const degree = joinRuns(
          [
            isSet(e.degree.degreeLevel)
              ? leaf(entryPath('education', i, 'degree.degreeLevel'), e.degree.degreeLevel)
              : [],
            ...e.degree.majors.map((m, j) =>
              isSet(m) ? leaf(entryItemPath('education', i, 'degree.majors', j), m) : []
            ),
            ...e.degree.minors.map((m, j) =>
              isSet(m)
                ? [plain('Minor: '), ...leaf(entryItemPath('education', i, 'degree.minors', j), m)]
                : []
            )
          ],
          ', '
        );
        if (degree.length > 0) blocks.push({ kind: 'paragraph', runs: degree });
        if (isSet(e.gpa)) {
          blocks.push({
            kind: 'paragraph',
            runs: [plain('GPA: '), ...leaf(entryPath('education', i, 'gpa'), e.gpa)]
          });
        }
        const courses = joinRuns(
          e.courses.map((c, j) => (isSet(c) ? leaf(entryItemPath('education', i, 'courses', j), c) : [])),
          ', '
        );
        const printCourses =
          style.printsCourses &&
          !isSectionHiddenFromPrint(data, PRINTABLE_PART_SLUGS.coursework);
        if (printCourses && courses.length > 0) {
          blocks.push({ kind: 'paragraph', runs: [plain('Courses: '), ...courses] });
        }
      });
    },
    volunteer: () => {
      sections.volunteer.forEach((v, i) => {
        const dates = formatDateRange(v.startDate, v.endDate);
        const titleRuns = joinRuns(
          [
            isSet(v.position) ? leaf(entryPath('volunteer', i, 'position'), v.position) : [],
            isSet(v.organization) ? leaf(entryPath('volunteer', i, 'organization'), v.organization) : []
          ],
          ', '
        );
        if (titleRuns.length > 0 || dates) {
          blocks.push({ kind: 'entry', runs: titleRuns, meta: dates || undefined });
        }
        if (isSet(v.summary)) {
          blocks.push({ kind: 'paragraph', runs: leaf(entryPath('volunteer', i, 'summary'), v.summary) });
        }
        v.highlights.forEach((h, k) => {
          if (isSet(h)) {
            blocks.push({ kind: 'bullet', runs: leaf(entryItemPath('volunteer', i, 'highlights', k), h) });
          }
        });
      });
    },
    awards: () => {
      sections.awards.forEach((a, i) => {
        const titleRuns = joinRuns(
          [
            isSet(a.title) ? leaf(entryPath('awards', i, 'title'), a.title) : [],
            isSet(a.awarder) ? leaf(entryPath('awards', i, 'awarder'), a.awarder) : []
          ],
          ', '
        );
        const date = formatDate(a.date);
        if (titleRuns.length > 0 || date) {
          blocks.push({ kind: 'entry', runs: titleRuns, meta: date || undefined });
        }
        if (isSet(a.summary)) {
          blocks.push({ kind: 'paragraph', runs: leaf(entryPath('awards', i, 'summary'), a.summary) });
        }
      });
    },
    certificates: () => {
      sections.certificates.forEach((c, i) => {
        const titleRuns = joinRuns(
          [
            isSet(c.name) ? leaf(entryPath('certificates', i, 'name'), c.name) : [],
            isSet(c.issuer) ? leaf(entryPath('certificates', i, 'issuer'), c.issuer) : []
          ],
          ', '
        );
        const date = formatDate(c.date);
        if (titleRuns.length > 0 || date) {
          blocks.push({ kind: 'entry', runs: titleRuns, meta: date || undefined });
        }
      });
    },
    publications: () => {
      sections.publications.forEach((p, i) => {
        const titleRuns = joinRuns(
          [
            isSet(p.name) ? leaf(entryPath('publications', i, 'name'), p.name) : [],
            isSet(p.publisher) ? leaf(entryPath('publications', i, 'publisher'), p.publisher) : []
          ],
          ', '
        );
        const date = formatDate(p.releaseDate);
        if (titleRuns.length > 0 || date) {
          blocks.push({ kind: 'entry', runs: titleRuns, meta: date || undefined });
        }
        if (isSet(p.summary)) {
          blocks.push({ kind: 'paragraph', runs: leaf(entryPath('publications', i, 'summary'), p.summary) });
        }
      });
    },
    languages: () => {
      const langs = joinRuns(
        sections.languages.map((l, i) => {
          if (!isSet(l.language)) return [];
          return [
            ...leaf(entryPath('languages', i, 'language'), l.language),
            ...(isSet(l.fluency)
              ? [plain(' ('), ...leaf(entryPath('languages', i, 'fluency'), l.fluency), plain(')')]
              : [])
          ];
        }),
        ', '
      );
      if (langs.length > 0) blocks.push({ kind: 'paragraph', runs: langs });
    },
    interests: () => {
      sections.interests.forEach((it, i) => {
        const keywords = joinRuns(
          it.keywords.map((kw, k) =>
            isSet(kw) ? leaf(entryItemPath('interests', i, 'keywords', k), kw) : []
          ),
          ', '
        );
        if (!isSet(it.name) && keywords.length === 0) return;
        blocks.push({
          kind: 'paragraph',
          runs: [
            ...(isSet(it.name) ? leaf(entryPath('interests', i, 'name'), it.name) : []),
            ...(isSet(it.name) && keywords.length ? [plain(': ')] : []),
            ...keywords
          ]
        });
      });
    },
    references: () => {
      sections.references.forEach((r, i) => {
        if (isSet(r.name)) blocks.push({ kind: 'entry', runs: leaf(entryPath('references', i, 'name'), r.name) });
        if (isSet(r.reference)) {
          blocks.push({
            kind: 'paragraph',
            italic: true,
            runs: leaf(entryPath('references', i, 'reference'), r.reference)
          });
        }
      });
    }
  };

  for (const section of style.sections) {
    if (!show(section.slug)) continue;
    blocks.push({ kind: 'heading', text: section.title });
    sectionBodies[section.slug]();
  }

  return blocks;
}

/**
 * A safe download filename from the resume's person name, falling back
 * to the resume's display name. "Jane Doe" → "Jane_Doe_Resume".
 */
export function exportFileBaseName(data: ResumeData): string {
  const source = isSet(data.sections.basics.name) ? data.sections.basics.name : data.name;
  const cleaned = source
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return cleaned ? `${cleaned}_Resume` : 'Resume';
}
