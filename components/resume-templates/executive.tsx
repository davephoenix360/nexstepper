'use client';

/**
 * ExecutiveTemplate — serif, dignified, right-justified header.
 *
 * Visual identity (vs Classic / Modern / Minimal):
 *   - Serif body (Source Serif Pro / Georgia fallback). Readers
 *     associate serif with academic / legal / authority. This
 *     template targets C-suite, VP, Director-track candidates
 *     where the visual signal IS the authority.
 *   - Right-justified header (name + label + contact strip on the
 *     right, summary on the left below). Distinct from the
 *     center-stacked Classic + left-stacked Modern/Minimal.
 *   - Section headers are small caps with a thin underline rule
 *     (1px solid in the template accent color). More weight than
 *     Minimal's letter-spacing; less weight than Modern's accent
 *     bar. Reads as "academic CV".
 *   - Body text 11pt, line-height 1.5 (more generous than
 *     Modern/Minimal's 1.45) for the serif read.
 *   - Same single-column ATS-friendly layout. atsSafe: true.
 *   - maxPages: '2' — executive resumes commonly run 2 pages;
 *     forcing it via meta keeps the picker from accidentally
 *     truncating long histories.
 *
 * Architecture (per the meta + code split in ./meta.ts):
 *   - `meta` lives in `./meta.ts` as EXECUTIVE_TEMPLATE_META.
 *   - `Component` (this file) is the render code.
 *   - Uses the Field abstraction so the same JSX handles both
 *     editor + read-only / preview / PDF paths.
 */

import * as React from 'react';

import { DateRange } from './date-range';
import {
  EditableNestedSection,
  EditableSection
} from './editable-section';
import {
  Field,
  FieldArea,
  FieldBullets,
  FieldChips,
  FieldSeparator,
  type FieldMode
} from './field';
import { SmartSection } from './section';
import { EXECUTIVE_TEMPLATE_META } from './meta';
import {
  EMPTY_EDUCATION,
  EMPTY_POSITION,
  EMPTY_PROJECT,
  EMPTY_PUBLICATION,
  EMPTY_SKILL,
  EMPTY_VOLUNTEER,
  EMPTY_WORK
} from '@/lib/resume-schema/defaults';
import type { ResumeData } from '@/lib/resume-schema';
import { isResumeSectionEmpty } from '@/lib/resume-schema/resume-data';
import { useSectionPrint } from '@/components/editable/use-section-print';
import { PrintPrefsBar } from '@/components/editable/print-prefs-bar';
import { cn } from '@/lib/utils';

/**
 * The contact strip's values, in the order they appear on the line.
 * `FieldSeparator` needs the WHOLE list so it can tell whether
 * anything earlier on the line has content — that is what stops a
 * separator from leading the line when the first value is blank.
 */
const CONTACT_PATHS = [
  'sections.basics.email',
  'sections.basics.phone',
  'sections.basics.location.city'
];

/* -------------------------------------------------------------------------- */
/*  Root                                                                       */
/* -------------------------------------------------------------------------- */

export function ExecutiveTemplate({
  data,
  editable = false
}: {
  data: ResumeData;
  editable?: boolean;
}) {
  const accent = EXECUTIVE_TEMPLATE_META.accent;
  const mode: FieldMode = { editable, data };

  return (
    <div
      data-template="executive"
      data-accent={accent}
      data-editable={editable || undefined}
      data-max-pages={EXECUTIVE_TEMPLATE_META.maxPages}
      data-page-size={EXECUTIVE_TEMPLATE_META.pageSize}
      className="mx-auto w-full max-w-[var(--resume-paper-width)] bg-white text-zinc-900 shadow-lg ring-1 ring-zinc-200/60 print:max-w-none print:shadow-none print:ring-0"
    >
      <div className="px-[var(--resume-margin)] py-[var(--resume-margin)] print:px-0 print:py-0">
        <ExecutiveHeader mode={mode} accent={accent} />
        <ExecutiveSummary mode={mode} />
        <ExecutiveBody mode={mode} />
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Header — right-justified name + label + contact strip                      */
/* -------------------------------------------------------------------------- */

function ExecutiveHeader({
  mode,
  accent
}: {
  mode: FieldMode;
  accent: string;
}) {
  return (
    <header className="mb-[var(--resume-header-gap)] border-b border-zinc-300 pb-4">
      <div className="flex items-baseline justify-between gap-4">
        {/* Left: label (the role the candidate is targeting). */}
        <Field
          mode={mode}
          path="sections.basics.label"
          as="p"
          className="text-[10pt] font-medium uppercase tracking-[0.2em] text-zinc-600"
          placeholder="Senior Software Engineer"
        />
        {/* Right: name (h1) — the visual anchor. */}
        <Field
          mode={mode}
          path="sections.basics.name"
          as="h1"
          className="text-right text-[24pt] font-serif font-semibold leading-none tracking-tight text-zinc-900"
          placeholder="Your name"
        />
      </div>
      {/* Contact strip — single line, right-aligned, small caps. */}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[9.5pt] uppercase tracking-[0.12em] text-zinc-600">
        <Field
          mode={mode}
          path="sections.basics.email"
          placeholder="email@example.com"
        />
        <FieldSeparator
          mode={mode}
          paths={CONTACT_PATHS}
          index={1}
          className="text-zinc-400"
        />
        <Field
          mode={mode}
          path="sections.basics.phone"
          placeholder="(555) 123-4567"
        />
        <FieldSeparator
          mode={mode}
          paths={CONTACT_PATHS}
          index={2}
          className="text-zinc-400"
        />
        <Field
          mode={mode}
          path="sections.basics.location.city"
          placeholder="City"
        />
      </div>
      {/* Accent rule under the contact strip. */}
      <div
        className="mt-3 h-[1px] w-full"
        style={{ background: `var(--accent-${accent}, #64748b)` }}
        data-testid="executive-header-rule"
      />
    </header>
  );
}

/* -------------------------------------------------------------------------- */
/*  Summary — under the header, full width                                     */
/* -------------------------------------------------------------------------- */

function ExecutiveSummary({ mode }: { mode: FieldMode }) {
  const summary = (mode.data.sections.basics as { summary?: string })?.summary;
  if (!mode.editable && !summary) return null;
  return (
    <section className="mb-6">
      <h2 className="mb-[var(--resume-heading-gap)] text-[10pt] font-serif font-medium uppercase tracking-[0.18em] text-zinc-700">
        Summary
      </h2>
      <FieldArea
        mode={mode}
        path="sections.basics.summary"
        rows={4}
        className="font-serif leading-[1.55] text-zinc-800"
        placeholder="A couple of lines summarizing who you are."
      />
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Body                                                                       */
/* -------------------------------------------------------------------------- */

function ExecutiveBody({ mode }: { mode: FieldMode }) {
  return (
    <div className="space-y-[var(--resume-section-spacing)]">
      <ExecutiveSection mode={mode} title="Experience" id="section-experience" sectionSlug="experience">
        <ExecutiveExperience mode={mode} />
      </ExecutiveSection>

      <ExecutiveSection mode={mode} title="Education" id="section-education" sectionSlug="education">
        <ExecutiveEducation mode={mode} />
      </ExecutiveSection>

      <ExecutiveSection mode={mode} title="Skills" id="section-skills" sectionSlug="skills">
        <ExecutiveSkills mode={mode} />
      </ExecutiveSection>

      <ExecutiveSection mode={mode} title="Projects" id="section-projects" sectionSlug="projects">
        <ExecutiveProjects mode={mode} />
      </ExecutiveSection>

      <ExecutiveSection
        mode={mode}
        title="Publications & Speaking"
        id="section-publications"
        sectionSlug="publications"
      >
        <ExecutivePublications mode={mode} />
      </ExecutiveSection>

      <ExecutiveSection
        mode={mode}
        title="Board & Advisory Roles"
        id="section-volunteer"
        sectionSlug="volunteer"
      >
        <ExecutiveVolunteer mode={mode} />
      </ExecutiveSection>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Section wrapper — small caps + accent rule                                */
/* -------------------------------------------------------------------------- */

function ExecutiveSection({
  mode,
  title,
  id,
  sectionSlug,
  children
}: {
  mode: FieldMode;
  title: string;
  /**
   * Stable DOM id for the inline-issue surface (e.g.
   * "section-experience"). Optional — callers that don't pass
   * it get the legacy un-anchored header.
   */
  id?: string;
  /**
   * Print-hide slug from `SECTION_TABLE`. When provided, the
   * section gets `print:hidden opacity-60` when the slug is
   * in `data.print.hiddenSections`, and the editor's view
   * renders a `<PrintPrefsBar>` next to the title.
   */
  sectionSlug?: string;
  children: React.ReactNode;
}) {
  // Suppress the entire section (header + content) when the child
  // rendered null in read-only mode. Without this guard, "Publications
  // & Speaking" or "Board & Advisory Roles" would appear in the PDF
  // as a header band with no body underneath. Same null-detection
  // convention as SmartSection; child renderers MUST return null
  // (not an empty fragment) when they have no data in read-only.
  //
  // The hook is called BEFORE this early return: a conditional return
  // above a hook changes the number of hooks called between renders,
  // which React forbids ("Rendered fewer hooks than expected"). The
  // hook is safe in read-only mode — `useSectionPrint` branches to the
  // no-form path when `mode.editable` is false.
  const { hidden } = useSectionPrint(sectionSlug ?? '__no_section__', mode);
  // THE EMPTY-SECTION RULE — see `SmartSection` for the full
  // rationale. A heading is chrome and always prints, so a section
  // with nothing in it would print a bare heading. Emptiness is
  // decided from the DATA, because the per-section renderers are
  // passed as React elements and a parent cannot ask whether a
  // child rendered null.
  const empty = isResumeSectionEmpty(mode.data, sectionSlug);
  if (!mode.editable && (children === null || children === undefined || empty)) {
    return null;
  }
  const sectionClassName = cn(
    sectionSlug && hidden && 'print:hidden opacity-60',
    empty && 'print:hidden'
  );
  return (
    <section className={sectionClassName}>
      <div className="mb-[var(--resume-heading-gap)] flex items-center justify-between gap-2 border-b border-zinc-300 pb-1">
        <h2
          id={id}
          className="text-[10pt] font-serif font-semibold uppercase tracking-[0.18em] text-zinc-800 print:break-after-avoid"
        >
          {title}
        </h2>
        {sectionSlug && mode.editable && (
          <PrintPrefsBar
            sectionSlug={sectionSlug}
            mode={mode}
            className="no-print"
          />
        )}
      </div>
      {children}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Experience                                                                 */
/* -------------------------------------------------------------------------- */

function ExecutiveExperience({ mode }: { mode: FieldMode }) {
  if (!mode.editable && (mode.data.sections.work ?? []).length === 0)
    return null;

  const renderRow = (i: number) => {
    const w = mode.data.sections.work[i] ?? EMPTY_WORK;
    return (
      <div data-testid={`work-entry-${i}`}>
        <div className="flex items-baseline justify-between gap-3 print:break-inside-avoid">
          <Field
            mode={mode}
            path={`sections.work.${i}.company`}
            as="h3"
            className="font-serif text-[12pt] font-semibold text-zinc-900"
            placeholder="Company"
          />
          <Field
            mode={mode}
            path={`sections.work.${i}.location`}
            className="text-[9.5pt] uppercase tracking-[0.1em] text-zinc-500"
            placeholder="Location"
          />
        </div>
        {mode.editable ? (
          <EditableNestedSection
            path={`sections.work.${i}.positions`}
            addLabel="Add a position"
            testIdPrefix={`work-${i}-position`}
            defaultRow={EMPTY_POSITION}
          >
            {(j) => (
              <ExecutivePositionRow
                mode={mode}
                workIndex={i}
                positionIndex={j}
              />
            )}
          </EditableNestedSection>
        ) : (
          ((w.positions ?? []) as Array<{ title?: string }>).map((p, j) => (
            <div key={`work-${i}-pos-${j}`} className="mt-[var(--resume-entry-gap)]">
              <ExecutivePositionRow
                mode={mode}
                workIndex={i}
                positionIndex={j}
              />
            </div>
          ))
        )}
      </div>
    );
  };

  return (
    <div className="space-y-[var(--resume-item-gap-wide)]">
      {mode.editable ? (
        <EditableSection
          path="sections.work"
          addLabel="Add experience"
          testIdPrefix="work-entry"
          defaultRow={EMPTY_WORK}
        >
          {renderRow}
        </EditableSection>
      ) : (
        (mode.data.sections.work ?? []).map((_, i) => (
          <div key={`work-${i}`}>{renderRow(i)}</div>
        ))
      )}
    </div>
  );
}

function ExecutivePositionRow({
  mode,
  workIndex,
  positionIndex
}: {
  mode: FieldMode;
  workIndex: number;
  positionIndex: number;
}) {
  const p =
    mode.data.sections.work[workIndex]?.positions?.[positionIndex] ??
    EMPTY_POSITION;
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <Field
          mode={mode}
          path={`sections.work.${workIndex}.positions.${positionIndex}.title`}
          as="p"
          className="font-serif italic text-zinc-700"
          placeholder="Position"
        />
        <span className="text-[9.5pt] uppercase tracking-[0.1em] text-zinc-500">
          <DateRange
            editable={mode.editable}
            start={p.startDate ?? ''}
            end={p.endDate ?? ''}
            startPath={`sections.work.${workIndex}.positions.${positionIndex}.startDate`}
            endPath={`sections.work.${workIndex}.positions.${positionIndex}.endDate`}
          />
        </span>
      </div>
      <FieldBullets
        mode={mode}
        path={`sections.work.${workIndex}.positions.${positionIndex}.highlights`}
        className="mt-[var(--resume-entry-gap)] font-serif text-zinc-800"
        itemClassName="leading-[1.55]"
      />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  Education                                                                  */
/* -------------------------------------------------------------------------- */

function ExecutiveEducation({ mode }: { mode: FieldMode }) {
  if (!mode.editable && (mode.data.sections.education ?? []).length === 0)
    return null;
  const renderRow = (i: number) => {
    const e = mode.data.sections.education[i] ?? EMPTY_EDUCATION;
    return (
      <div data-testid={`edu-entry-${i}`}>
        <div className="flex items-baseline justify-between gap-3 print:break-inside-avoid">
          <Field
            mode={mode}
            path={`sections.education.${i}.institution`}
            as="h3"
            className="font-serif text-[12pt] font-semibold text-zinc-900"
            placeholder="Institution"
          />
          <span className="text-[9.5pt] uppercase tracking-[0.1em] text-zinc-500">
            <DateRange
              editable={mode.editable}
              start={e.startDate ?? ''}
              end={e.endDate ?? ''}
              startPath={`sections.education.${i}.startDate`}
              endPath={`sections.education.${i}.endDate`}
            />
          </span>
        </div>
        <p className="mt-0.5 font-serif text-zinc-800">
          <Field
            mode={mode}
            path={`sections.education.${i}.degree.degreeLevel`}
            placeholder="Degree"
          />
          <Field
            mode={mode}
            path={`sections.education.${i}.degree.majors.0`}
            className="ml-1"
            placeholder="Major"
          />
          <Field
            mode={mode}
            path={`sections.education.${i}.location`}
            className="ml-2 text-zinc-500"
            placeholder="Location"
          />
        </p>
      </div>
    );
  };
  return (
    <div className="space-y-[var(--resume-item-gap)]">
      {mode.editable ? (
        <EditableSection
          path="sections.education"
          addLabel="Add education"
          testIdPrefix="edu-entry"
          defaultRow={EMPTY_EDUCATION}
        >
          {renderRow}
        </EditableSection>
      ) : (
        (mode.data.sections.education ?? []).map((_, i) => (
          <div key={`edu-${i}`}>{renderRow(i)}</div>
        ))
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Skills                                                                     */
/* -------------------------------------------------------------------------- */

function ExecutiveSkills({ mode }: { mode: FieldMode }) {
  if (!mode.editable && (mode.data.sections.skills ?? []).length === 0)
    return null;
  const renderRow = (i: number) => (
    <div
      className="flex items-baseline gap-2 font-serif"
      data-testid={`skill-entry-${i}`}
    >
      <Field
        mode={mode}
        path={`sections.skills.${i}.name`}
        as="span"
        className="font-semibold text-zinc-900"
        placeholder="Category"
      />
      <FieldChips
        mode={mode}
        path={`sections.skills.${i}.keywords`}
        chipClassName="bg-transparent border-zinc-300 px-2 py-0.5 font-serif text-[10.5pt]"
        size="xs"
      />
    </div>
  );
  return (
    <div className="space-y-[var(--resume-item-gap-tight)]">
      {mode.editable ? (
        <EditableSection
          path="sections.skills"
          addLabel="Add skill category"
          testIdPrefix="skill-entry"
          defaultRow={EMPTY_SKILL}
        >
          {renderRow}
        </EditableSection>
      ) : (
        (mode.data.sections.skills ?? []).map((_, i) => (
          <div key={`skill-${i}`}>{renderRow(i)}</div>
        ))
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Projects                                                                   */
/* -------------------------------------------------------------------------- */

function ExecutiveProjects({ mode }: { mode: FieldMode }) {
  if (!mode.editable && (mode.data.sections.projects ?? []).length === 0)
    return null;
  const renderRow = (i: number) => {
    const p = mode.data.sections.projects[i] ?? EMPTY_PROJECT;
    return (
      <div data-testid={`proj-entry-${i}`}>
        <div className="flex items-baseline justify-between gap-3 print:break-inside-avoid">
          <Field
            mode={mode}
            path={`sections.projects.${i}.name`}
            as="h3"
            className="font-serif text-[12pt] font-semibold text-zinc-900"
            placeholder="Project"
          />
          <span className="text-[9.5pt] uppercase tracking-[0.1em] text-zinc-500">
            <DateRange
              editable={mode.editable}
              start={p.startDate ?? ''}
              end={p.endDate ?? ''}
              startPath={`sections.projects.${i}.startDate`}
              endPath={`sections.projects.${i}.endDate`}
            />
          </span>
        </div>
        <FieldArea
          mode={mode}
          path={`sections.projects.${i}.description`}
          rows={2}
          className="mt-0.5 font-serif text-zinc-800"
          placeholder="Short description"
          readOnlyAs="p"
        />
        <FieldBullets
          mode={mode}
          path={`sections.projects.${i}.highlights`}
          className="mt-[var(--resume-entry-gap)] font-serif text-zinc-800"
        />
        <FieldChips
          mode={mode}
          path={`sections.projects.${i}.keywords`}
          chipClassName="bg-transparent border-zinc-300 px-2 py-0.5 font-serif text-[10.5pt]"
          size="xs"
        />
      </div>
    );
  };
  return (
    <div className="space-y-[var(--resume-item-gap-wide)]">
      {mode.editable ? (
        <EditableSection
          path="sections.projects"
          addLabel="Add project"
          testIdPrefix="proj-entry"
          defaultRow={EMPTY_PROJECT}
        >
          {renderRow}
        </EditableSection>
      ) : (
        (mode.data.sections.projects ?? []).map((_, i) => (
          <div key={`proj-${i}`}>{renderRow(i)}</div>
        ))
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Publications & Speaking (mapped from sections.publications)                */
/* -------------------------------------------------------------------------- */

function ExecutivePublications({ mode }: { mode: FieldMode }) {
  if (!mode.editable && (mode.data.sections.publications ?? []).length === 0)
    return null;
  const renderRow = (i: number) => (
    <li
      className="print:break-inside-avoid"
      data-testid={`pub-entry-${i}`}
    >
      <Field
        mode={mode}
        path={`sections.publications.${i}.name`}
        as="span"
        className="font-semibold text-zinc-900"
        placeholder="Title"
      />
      <Field
        mode={mode}
        path={`sections.publications.${i}.publisher`}
        as="span"
        className="ml-1 italic"
        placeholder="Publisher"
      />
      <Field
        mode={mode}
        path={`sections.publications.${i}.releaseDate`}
        as="span"
        className="ml-2 text-[9.5pt] uppercase tracking-[0.1em] text-zinc-500"
        placeholder="Year"
      />
    </li>
  );
  return (
    <ul className="space-y-[var(--resume-item-gap-tight)] font-serif leading-[1.5] text-zinc-800">
      {mode.editable ? (
        <EditableSection
          path="sections.publications"
          addLabel="Add publication"
          testIdPrefix="pub-entry"
          defaultRow={EMPTY_PUBLICATION}
        >
          {renderRow}
        </EditableSection>
      ) : (
        (mode.data.sections.publications ?? []).map((_, i) => (
          <div key={`pub-${i}`}>{renderRow(i)}</div>
        ))
      )}
    </ul>
  );
}

/* -------------------------------------------------------------------------- */
/*  Board & Advisory Roles (mapped from sections.volunteer)                    */
/* -------------------------------------------------------------------------- */

function ExecutiveVolunteer({ mode }: { mode: FieldMode }) {
  if (!mode.editable && (mode.data.sections.volunteer ?? []).length === 0)
    return null;
  const renderRow = (i: number) => {
    const v = mode.data.sections.volunteer[i] ?? EMPTY_VOLUNTEER;
    return (
      <div>
        <div className="flex items-baseline justify-between gap-3 print:break-inside-avoid">
          <Field
            mode={mode}
            path={`sections.volunteer.${i}.organization`}
            as="h3"
            className="font-serif text-[12pt] font-semibold text-zinc-900"
            placeholder="Organization"
          />
          <span className="text-[9.5pt] uppercase tracking-[0.1em] text-zinc-500">
            <DateRange
              editable={mode.editable}
              start={v.startDate ?? ''}
              end={v.endDate ?? ''}
              startPath={`sections.volunteer.${i}.startDate`}
              endPath={`sections.volunteer.${i}.endDate`}
            />
          </span>
        </div>
        <Field
          mode={mode}
          path={`sections.volunteer.${i}.position`}
          as="p"
          className="mt-0.5 font-serif italic text-zinc-700"
          placeholder="Role"
        />
        <FieldArea
          mode={mode}
          path={`sections.volunteer.${i}.summary`}
          rows={2}
          className="mt-[var(--resume-entry-gap)] font-serif text-zinc-800"
          placeholder="Summary"
          readOnlyAs="p"
        />
      </div>
    );
  };
  return (
    <div className="space-y-[var(--resume-item-gap)]">
      {mode.editable ? (
        <EditableSection
          path="sections.volunteer"
          addLabel="Add volunteer role"
          testIdPrefix="vol-entry"
          defaultRow={EMPTY_VOLUNTEER}
        >
          {renderRow}
        </EditableSection>
      ) : (
        (mode.data.sections.volunteer ?? []).map((_, i) => (
          <div key={`vol-${i}`}>{renderRow(i)}</div>
        ))
      )}
    </div>
  );
}
