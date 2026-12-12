'use client';

/**
 * DocumentTemplate — the one resume layout every template renders.
 *
 * ## Why one component
 *
 * The six templates used to be six components with six layouts, and the
 * Word export was a seventh. The founder compared them side by side and
 * preferred the Word file: a plain, single-column document whose
 * templates differ only in type, header and rules. So that design is now
 * the design, and it lives in ONE place:
 *
 *   - the editor, the preview, the share link and the printed PDF render
 *     this component;
 *   - the Word file is built from the same block list
 *     (`lib/export/resume-document.ts`);
 *   - both read the template's look from `lib/export/template-styles.ts`.
 *
 * A template is a row in that table — font, header alignment, name and
 * heading treatment, rules, accent colour, section order and titles — not
 * a component. Change a row and the editor, the PDF and the Word file all
 * change together.
 *
 * ## The layout (keep in step with `resume-document.ts`)
 *
 *   Header      name / headline / "email | phone | City, Region, CC | url"
 *               / "Network: url-or-handle | …", optional rule under it
 *   Experience  "Company, Location"; italic description; per position an
 *               italic title with the dates on the right; bullets
 *   Projects    "Name | url" + dates; description; bullets;
 *               "Technologies: a, b"
 *   Skills      one row per category, "Category: a, b" (category bold)
 *   Education   "Institution, Location" + dates; "Level, Major, Minor: X";
 *               "GPA: x"; "Courses: …" where the template prints them
 *   Volunteer   "Position, Organization" + dates; summary; bullets
 *   Awards / Certificates / Publications
 *               "Title, Issuer" + date; summary
 *   Languages   one row each, "Language (Fluency)"
 *   Interests   one row each, "Name: a, b"
 *   References  name; italic quote
 *
 * ## Editing
 *
 * Every value is a `Field*` primitive, so the editor keeps its
 * click-to-edit leaves, inline ATS attention icons, rich-text marks,
 * add / remove / drag rows (`EditableSection`) and the per-section
 * "hide from PDF" toggles. Editor chrome is `no-print`, and a row's drag
 * handle sits in the page margin, so the text column on screen is the
 * text column on paper.
 *
 * Type sizes are em of the body size (`--resume-font-size`, the
 * candidate's Font size setting); spacing uses the `--resume-*` print
 * variables. The Word renderer converts the same numbers.
 */

import * as React from 'react';
import { Plus, X } from 'lucide-react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';

import { useSectionPrint } from '@/components/editable/use-section-print';
import { PrintPrefsBar } from '@/components/editable/print-prefs-bar';
import { EditableText } from '@/components/editable/editable-text';
import { PRINTABLE_PART_SLUGS } from '@/lib/print/print-slugs';
import { formatResumeDate } from '@/lib/format/resume-date';
import {
  DOC_SIZES,
  type ExportSectionSlug,
  type ExportStyle
} from '@/lib/export/template-styles';
import {
  EMPTY_AWARD,
  EMPTY_CERTIFICATE,
  EMPTY_EDUCATION,
  EMPTY_INTEREST,
  EMPTY_LANGUAGE,
  EMPTY_POSITION,
  EMPTY_PROJECT,
  EMPTY_PUBLICATION,
  EMPTY_REFERENCE,
  EMPTY_SKILL,
  EMPTY_VOLUNTEER,
  EMPTY_WORK
} from '@/lib/resume-schema/defaults';
import { isResumeSectionEmpty } from '@/lib/resume-schema/resume-data';
import type { ResumeData } from '@/lib/resume-schema';
import { cn } from '@/lib/utils';

import { DateRange } from './date-range';
import { EditableNestedSection, EditableSection } from './editable-section';
import {
  Field,
  FieldArea,
  FieldBullets,
  FieldChips,
  read,
  type FieldMode
} from './field';
import type { TemplateMeta } from './meta';
import { separatorBefore } from './optional-separator';

const isSet = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0;
const has = <T,>(arr: T[] | undefined | null): arr is T[] => Boolean(arr && arr.length > 0);
const str = (data: unknown, path: string): string => {
  const v = read(data, path);
  return typeof v === 'string' ? v : '';
};
const strs = (data: unknown, path: string): string[] => {
  const v = read(data, path);
  return Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : '')) : [];
};
const hex = (c: string | undefined) => (c ? `#${c}` : undefined);
const em = (ratio: number) => `${ratio}em`;

/** Body-size type for dates and inline meta — the Word file sets them at 1em too. */
const DATE_CLASS = 'whitespace-nowrap';

type Ctx = { mode: FieldMode; style: ExportStyle };

/* -------------------------------------------------------------------------- */
/*  Root                                                                       */
/* -------------------------------------------------------------------------- */

export function DocumentTemplate({
  data,
  editable = false,
  style,
  meta
}: {
  data: ResumeData;
  editable?: boolean;
  style: ExportStyle;
  meta: TemplateMeta;
}) {
  const ctx: Ctx = { mode: { editable, data }, style };
  return (
    <article
      className={cn(
        'mx-auto w-full max-w-[var(--resume-paper-width)] bg-white text-zinc-900',
        'shadow-lg ring-1 ring-zinc-200/60',
        'print:max-w-none print:shadow-none print:ring-0'
      )}
      style={{
        fontFamily: style.fontStack,
        fontSize: 'var(--resume-font-size, 10.5pt)',
        lineHeight: 'var(--resume-line-height, 1.3)'
      }}
      data-template={meta.id}
      data-accent={meta.accent}
      data-editable={editable || undefined}
      data-max-pages={meta.maxPages}
      data-page-size={meta.pageSize}
    >
      <div className="px-[var(--resume-margin)] py-[var(--resume-margin)] print:px-0 print:py-0">
        <DocHeader ctx={ctx} />
        <div className="flex flex-col gap-[var(--resume-section-spacing)]">
          {style.sections.map((section) => (
            <React.Fragment key={section.slug}>
              {SECTION_RENDERERS[section.slug](ctx, section.title)}
            </React.Fragment>
          ))}
        </div>
      </div>
    </article>
  );
}

/* -------------------------------------------------------------------------- */
/*  Joined values — "a, b" / "a | b" with no stray separators                  */
/* -------------------------------------------------------------------------- */

type Part = { key: string; value: string; node: React.ReactNode };

/**
 * Render parts with a separator between the FILLED ones.
 *
 * Read-only: empty parts are dropped, so nothing prints for them. Editor:
 * every part renders (its placeholder is how the candidate finds an empty
 * field), and a separator next to an empty part is `print:hidden`, so the
 * editor's own printout never shows ", ," or a trailing " | ".
 */
function Joined({ mode, parts, sep }: { mode: FieldMode; parts: Part[]; sep: string }) {
  const shown = mode.editable ? parts : parts.filter((p) => isSet(p.value));
  const values = shown.map((p) => p.value);
  return (
    <>
      {shown.map((p, i) => (
        <React.Fragment key={p.key}>
          {i > 0 && (
            <span aria-hidden={true} className={mode.editable ? separatorBefore(values, i) : undefined}>
              {sep}
            </span>
          )}
          {p.node}
        </React.Fragment>
      ))}
    </>
  );
}

function fieldPart(mode: FieldMode, path: string, placeholder: string, className = 'inline'): Part {
  return {
    key: path,
    value: str(mode.data, path),
    node: <Field mode={mode} path={path} as="span" className={className} placeholder={placeholder} />
  };
}

/* -------------------------------------------------------------------------- */
/*  Header                                                                     */
/* -------------------------------------------------------------------------- */

function DocHeader({ ctx }: { ctx: Ctx }) {
  const { mode, style } = ctx;
  const b = mode.data.sections.basics;
  const align =
    style.headerAlign === 'center' ? 'text-center' : style.headerAlign === 'right' ? 'text-right' : 'text-left';

  const locationParts: Part[] = [
    fieldPart(mode, 'sections.basics.location.city', 'City'),
    fieldPart(mode, 'sections.basics.location.region', 'Region'),
    fieldPart(mode, 'sections.basics.location.countryCode', 'Country')
  ];
  const locationValue = locationParts.map((p) => p.value).filter(isSet).join(', ');
  const contactParts: Part[] = [
    fieldPart(mode, 'sections.basics.email', 'you@example.com'),
    fieldPart(mode, 'sections.basics.phone', 'Phone'),
    {
      key: 'location',
      value: locationValue,
      node: (
        <span>
          <Joined mode={mode} parts={locationParts} sep=", " />
        </span>
      )
    },
    fieldPart(mode, 'sections.basics.url', 'your-site.com')
  ];
  const hasContact = mode.editable || contactParts.some((p) => isSet(p.value));
  const hasProfiles = mode.editable || (b.profiles ?? []).some((p) => isSet(p.url) || isSet(p.username));
  const showHeadline = mode.editable || isSet(b.label);

  const smallStyle: React.CSSProperties = { fontSize: em(DOC_SIZES.small), color: hex(style.contactColor) };

  return (
    <header
      className={cn('mb-[var(--resume-header-gap)]', align)}
      style={
        style.headerRule
          ? {
              borderBottom: `${style.headerRule.sizeEighths / 8}pt solid ${hex(style.headerRule.color)}`,
              paddingBottom: '6pt'
            }
          : undefined
      }
    >
      <h1
        className="leading-tight"
        style={{
          fontSize: em(style.name.sizeEm),
          fontWeight: style.name.bold ? 700 : 300,
          textTransform: style.name.allCaps ? 'uppercase' : undefined,
          fontVariant: style.name.smallCaps ? 'small-caps' : undefined
        }}
        data-testid="document-name"
      >
        <Field mode={mode} path="sections.basics.name" as="span" className="inline" placeholder="Your name" />
      </h1>
      {showHeadline && (
        <p
          style={{
            fontSize: em(DOC_SIZES.headline),
            textTransform: style.headline.allCaps ? 'uppercase' : undefined,
            fontStyle: style.headline.italic ? 'italic' : undefined
          }}
        >
          <Field mode={mode} path="sections.basics.label" as="span" className="inline" placeholder="Your professional title" />
        </p>
      )}
      {hasContact && (
        <p style={smallStyle} data-testid="document-contact-line">
          <Joined mode={mode} parts={contactParts} sep=" | " />
        </p>
      )}
      {hasProfiles && (
        <p style={smallStyle} data-testid="document-profiles-line">
          {mode.editable ? <ProfilesEditor mode={mode} /> : <ProfilesReadOnly mode={mode} />}
        </p>
      )}
    </header>
  );
}

/**
 * "Network: url" — the link when there is one (a reader needs the URL,
 * not just "LinkedIn"), else the handle. Same rule as the Word export.
 */
function profileValuePath(mode: FieldMode, i: number): string {
  const p = mode.data.sections.basics.profiles?.[i];
  return isSet(p?.url) || !isSet(p?.username)
    ? `sections.basics.profiles.${i}.url`
    : `sections.basics.profiles.${i}.username`;
}

function ProfilesReadOnly({ mode }: { mode: FieldMode }) {
  const profiles = mode.data.sections.basics.profiles ?? [];
  const parts: Part[] = profiles.map((p, i) => {
    const valuePath = profileValuePath(mode, i);
    const value = str(mode.data, valuePath);
    return {
      key: `profile-${i}`,
      value,
      node: (
        <span>
          {isSet(p.network) && (
            <>
              <Field mode={mode} path={`sections.basics.profiles.${i}.network`} as="span" className="inline" />
              {': '}
            </>
          )}
          <Field mode={mode} path={valuePath} as="span" className="inline" />
        </span>
      )
    };
  });
  return (
    <span>
      <Joined mode={mode} parts={parts} sep=" | " />
    </span>
  );
}

/** Editor path — one `useFieldArray` for the whole list, add / remove inline. */
function ProfilesEditor({ mode }: { mode: FieldMode }) {
  const { control } = useFormContext();
  const { fields, append, remove } = useFieldArray({ control, name: 'sections.basics.profiles' });
  const profiles = mode.data.sections.basics.profiles ?? [];
  const values = fields.map((_, i) => str(mode.data, profileValuePath(mode, i)));
  return (
    <>
      {fields.map((field, i) => (
        <span key={field.id} className="group/profile relative" data-testid={`profile-row-${i}`}>
          {i > 0 && (
            <span aria-hidden={true} className={separatorBefore(values, i)}>
              {' | '}
            </span>
          )}
          <Field mode={mode} path={`sections.basics.profiles.${i}.network`} as="span" className="inline" placeholder="Network" />
          <span className={isSet(profiles[i]?.network) ? undefined : 'print:hidden'}>{': '}</span>
          <Field mode={mode} path={profileValuePath(mode, i)} as="span" className="inline" placeholder="linkedin.com/in/you" />
          <button
            type="button"
            onClick={() => remove(i)}
            aria-label={`Remove profile ${i + 1}`}
            title={`Remove profile ${i + 1}`}
            data-testid={`remove-profile-${i}`}
            className="no-print absolute -right-1.5 -top-2 z-10 inline-flex size-3.5 items-center justify-center rounded-full bg-white text-zinc-400 opacity-0 shadow-sm ring-1 ring-zinc-200 transition-opacity hover:text-zinc-700 group-hover/profile:opacity-100 focus:opacity-100 focus:outline-none"
          >
            <X className="size-2.5" />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={() => append({ network: '', username: '', url: '' })}
        aria-label="Add a profile (LinkedIn, GitHub, ...)"
        data-testid={`add-profile-${fields.length}`}
        className="no-print ml-1 inline-flex items-center gap-1 rounded border border-dashed border-zinc-300 px-1 align-middle text-xs leading-4 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700"
      >
        <Plus className="size-3" />
        Profile
      </button>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  Section chrome                                                             */
/* -------------------------------------------------------------------------- */

function DocSection({
  ctx,
  slug,
  title,
  children
}: {
  ctx: Ctx;
  slug: ExportSectionSlug;
  title: string;
  children: React.ReactNode;
}) {
  const { mode, style } = ctx;
  const { hidden } = useSectionPrint(slug, mode);
  const empty = isResumeSectionEmpty(mode.data, slug);
  // Read-only: an empty section renders nothing — not even its heading.
  // Editor: it stays on screen (the "+ Add" button lives in it) and
  // drops out of the printout. A section the user hid from print shows
  // faded on screen (both modes) and is `print:hidden` — the same
  // contract the per-template layouts had.
  if (!mode.editable && empty) return null;
  const h = style.heading;
  return (
    <section
      id={`section-${slug}`}
      data-section={slug}
      className={cn(hidden && 'print:hidden opacity-60', empty && 'print:hidden')}
    >
      <div
        className="mb-[var(--resume-heading-gap)] flex items-center justify-between gap-2 print:break-after-avoid"
        style={
          h.rule
            ? { borderBottom: `${h.rule.sizeEighths / 8}pt solid ${hex(h.rule.color)}`, paddingBottom: '1pt' }
            : undefined
        }
      >
        <h2
          style={{
            fontSize: em(h.sizeEm),
            fontWeight: h.bold ? 700 : 400,
            textTransform: h.allCaps ? 'uppercase' : undefined,
            fontVariant: h.smallCaps ? 'small-caps' : undefined,
            color: hex(h.color)
          }}
        >
          {title}
        </h2>
        {mode.editable && <PrintPrefsBar sectionSlug={slug} mode={mode} className="no-print" />}
      </div>
      {children}
    </section>
  );
}

/** A list of entries: editable rows in the editor, a plain stack otherwise. */
function Rows({
  mode,
  path,
  addLabel,
  testIdPrefix,
  defaultRow,
  gap = 'normal',
  children
}: {
  mode: FieldMode;
  path: string;
  addLabel: string;
  testIdPrefix: string;
  defaultRow: unknown;
  gap?: 'normal' | 'tight';
  children: (i: number) => React.ReactNode;
}) {
  if (mode.editable) {
    return (
      <EditableSection path={path} addLabel={addLabel} testIdPrefix={testIdPrefix} defaultRow={defaultRow} gap={gap}>
        {children}
      </EditableSection>
    );
  }
  const items = (read(mode.data, path) as unknown[] | undefined) ?? [];
  return (
    <div className={gap === 'tight' ? 'flex flex-col gap-[var(--resume-item-gap-tight)]' : 'flex flex-col gap-[var(--resume-item-gap)]'}>
      {items.map((_, i) => (
        <div key={`${path}-${i}`} data-testid={`${testIdPrefix}-${i}`}>
          {children(i)}
        </div>
      ))}
    </div>
  );
}

/** "Title …… dates" — the entry line every dated section shares. */
function EntryLine({
  children,
  dates,
  sub
}: {
  children: React.ReactNode;
  dates?: React.ReactNode;
  /** A position under a company: italic, body size. */
  sub?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 print:break-inside-avoid print:break-after-avoid">
      <span
        className={sub ? 'italic' : 'font-bold'}
        style={sub ? undefined : { fontSize: em(DOC_SIZES.entry) }}
      >
        {children}
      </span>
      {dates}
    </div>
  );
}

function Dates({ mode, base, single }: { mode: FieldMode; base: string; single?: string }) {
  if (single) {
    const path = `${base}.${single}`;
    const value = str(mode.data, path);
    if (mode.editable) {
      return (
        <EditableText path={path} className={DATE_CLASS} placeholder="Date" formatting={false} display={formatResumeDate} />
      );
    }
    return isSet(value) ? <span className={DATE_CLASS}>{formatResumeDate(value)}</span> : null;
  }
  return (
    <DateRange
      editable={mode.editable}
      start={str(mode.data, `${base}.startDate`)}
      end={str(mode.data, `${base}.endDate`)}
      startPath={`${base}.startDate`}
      endPath={`${base}.endDate`}
      className={DATE_CLASS}
    />
  );
}

const BULLETS_CLASS =
  'mt-[var(--resume-entry-gap)] marker:text-current list-outside list-disc space-y-[var(--resume-bullet-gap)] pl-[var(--resume-indent)]';

/** A labelled line ("GPA: 3.8") — the label prints only with a value. */
function Labelled({ mode, label, value, children }: { mode: FieldMode; label: string; value: boolean; children: React.ReactNode }) {
  if (!mode.editable && !value) return null;
  return (
    <p className={cn(!value && 'print:hidden')}>
      {label}
      {children}
    </p>
  );
}

/* -------------------------------------------------------------------------- */
/*  Sections                                                                   */
/* -------------------------------------------------------------------------- */

function Summary({ ctx, title }: { ctx: Ctx; title: string }) {
  const { mode } = ctx;
  if (!mode.editable && !isSet(mode.data.sections.basics.summary)) return null;
  return (
    <DocSection ctx={ctx} slug="summary" title={title}>
      <FieldArea
        mode={mode}
        path="sections.basics.summary"
        className="block w-full"
        placeholder="Two or three lines on who you are and what you're looking for."
        readOnlyAs="p"
      />
    </DocSection>
  );
}

function Experience({ ctx, title }: { ctx: Ctx; title: string }) {
  const { mode } = ctx;
  if (!mode.editable && !has(mode.data.sections.work)) return null;
  return (
    <DocSection ctx={ctx} slug="experience" title={title}>
      <Rows mode={mode} path="sections.work" addLabel="Add experience" testIdPrefix="work-entry" defaultRow={EMPTY_WORK}>
        {(i) => <WorkEntry mode={mode} index={i} />}
      </Rows>
    </DocSection>
  );
}

function WorkEntry({ mode, index }: { mode: FieldMode; index: number }) {
  const base = `sections.work.${index}`;
  const w = mode.data.sections.work[index] ?? EMPTY_WORK;
  return (
    <div>
      <EntryLine>
        <Joined
          mode={mode}
          sep=", "
          parts={[fieldPart(mode, `${base}.company`, 'Company'), fieldPart(mode, `${base}.location`, 'Location')]}
        />
      </EntryLine>
      {(mode.editable || isSet(w.description)) && (
        <Field mode={mode} path={`${base}.description`} as="p" className="italic" placeholder="One line about the company (optional)" />
      )}
      {mode.editable ? (
        <EditableNestedSection
          path={`${base}.positions`}
          addLabel="Add a position"
          testIdPrefix={`work-${index}-position`}
          defaultRow={EMPTY_POSITION}
          gap="none"
        >
          {(j) => <Position mode={mode} workIndex={index} positionIndex={j} />}
        </EditableNestedSection>
      ) : (
        (w.positions ?? []).map((_, j) => <Position key={`p-${j}`} mode={mode} workIndex={index} positionIndex={j} />)
      )}
    </div>
  );
}

function Position({ mode, workIndex, positionIndex }: { mode: FieldMode; workIndex: number; positionIndex: number }) {
  const base = `sections.work.${workIndex}.positions.${positionIndex}`;
  return (
    <div className="mt-[var(--resume-entry-gap)]">
      <EntryLine sub dates={<Dates mode={mode} base={base} />}>
        <Field mode={mode} path={`${base}.title`} as="span" className="inline" placeholder="Job title" />
      </EntryLine>
      <FieldBullets
        mode={mode}
        path={`${base}.highlights`}
        placeholder="A concrete, quantified accomplishment."
        className={BULLETS_CLASS}
      />
    </div>
  );
}

function Projects({ ctx, title }: { ctx: Ctx; title: string }) {
  const { mode } = ctx;
  if (!mode.editable && !has(mode.data.sections.projects)) return null;
  return (
    <DocSection ctx={ctx} slug="projects" title={title}>
      <Rows mode={mode} path="sections.projects" addLabel="Add project" testIdPrefix="project-entry" defaultRow={EMPTY_PROJECT}>
        {(i) => {
          const base = `sections.projects.${i}`;
          const p = mode.data.sections.projects[i] ?? EMPTY_PROJECT;
          const hasKeywords = strs(mode.data, `${base}.keywords`).some(isSet);
          return (
            <div>
              <EntryLine dates={<Dates mode={mode} base={base} />}>
                <Joined
                  mode={mode}
                  sep=" | "
                  parts={[fieldPart(mode, `${base}.name`, 'Project name'), fieldPart(mode, `${base}.url`, 'Link (optional)')]}
                />
              </EntryLine>
              {(mode.editable || isSet(p.description)) && (
                <FieldArea mode={mode} path={`${base}.description`} className="block w-full" placeholder="What it is, in one line." readOnlyAs="p" />
              )}
              <FieldBullets
                mode={mode}
                path={`${base}.highlights`}
                placeholder="What you built and what it achieved."
                className={BULLETS_CLASS}
              />
              <Labelled mode={mode} label="Technologies: " value={hasKeywords}>
                <FieldChips mode={mode} path={`${base}.keywords`} placeholder="technology" inline />
              </Labelled>
            </div>
          );
        }}
      </Rows>
    </DocSection>
  );
}

/** "Category: a, b" — skills and interests share it. */
function CategoryRow({ mode, namePath, keywordsPath, boldName }: { mode: FieldMode; namePath: string; keywordsPath: string; boldName?: boolean }) {
  const name = str(mode.data, namePath);
  const hasKeywords = strs(mode.data, keywordsPath).some(isSet);
  return (
    <p className="print:break-inside-avoid">
      {(mode.editable || isSet(name)) && (
        <Field mode={mode} path={namePath} as="span" className={cn('inline', boldName && 'font-bold')} placeholder="Category" />
      )}
      <span aria-hidden={true} className={isSet(name) && hasKeywords ? undefined : mode.editable ? 'print:hidden' : 'hidden'}>
        {': '}
      </span>
      <FieldChips mode={mode} path={keywordsPath} placeholder="keyword" inline />
    </p>
  );
}

function Skills({ ctx, title }: { ctx: Ctx; title: string }) {
  const { mode } = ctx;
  if (!mode.editable && !has(mode.data.sections.skills)) return null;
  return (
    <DocSection ctx={ctx} slug="skills" title={title}>
      <Rows mode={mode} path="sections.skills" addLabel="Add skill category" testIdPrefix="skill-entry" defaultRow={EMPTY_SKILL} gap="tight">
        {(i) => (
          <CategoryRow mode={mode} namePath={`sections.skills.${i}.name`} keywordsPath={`sections.skills.${i}.keywords`} boldName />
        )}
      </Rows>
    </DocSection>
  );
}

function Education({ ctx, title }: { ctx: Ctx; title: string }) {
  const { mode } = ctx;
  if (!mode.editable && !has(mode.data.sections.education)) return null;
  return (
    <DocSection ctx={ctx} slug="education" title={title}>
      <Rows mode={mode} path="sections.education" addLabel="Add education" testIdPrefix="education-entry" defaultRow={EMPTY_EDUCATION}>
        {(i) => <EducationEntry ctx={ctx} index={i} />}
      </Rows>
    </DocSection>
  );
}

function EducationEntry({ ctx, index }: { ctx: Ctx; index: number }) {
  const { mode, style } = ctx;
  const base = `sections.education.${index}`;
  const e = mode.data.sections.education[index] ?? EMPTY_EDUCATION;
  const majors = strs(mode.data, `${base}.degree.majors`);
  const minors = strs(mode.data, `${base}.degree.minors`);

  // The degree line — level, each major, each minor ("Minor: X").
  const degreeParts: Part[] = mode.editable
    ? [
        fieldPart(mode, `${base}.degree.degreeLevel`, 'Degree'),
        {
          key: 'majors',
          value: majors.filter(isSet).join(', '),
          node: <FieldChips mode={mode} path={`${base}.degree.majors`} placeholder="major" inline />
        },
        {
          key: 'minors',
          value: minors.filter(isSet).join(', '),
          node: (
            <span>
              <span className={minors.some(isSet) ? undefined : 'print:hidden'}>Minor: </span>
              <FieldChips mode={mode} path={`${base}.degree.minors`} placeholder="minor" inline />
            </span>
          )
        }
      ]
    : [
        fieldPart(mode, `${base}.degree.degreeLevel`, ''),
        ...majors.map((m, j) => fieldPart(mode, `${base}.degree.majors.${j}`, '')),
        ...minors.map((m, j) => ({
          key: `minor-${j}`,
          value: m,
          node: (
            <span>
              {'Minor: '}
              <Field mode={mode} path={`${base}.degree.minors.${j}`} as="span" className="inline" />
            </span>
          )
        }))
      ];
  const hasDegree = degreeParts.some((p) => isSet(p.value));

  return (
    <div>
      <EntryLine dates={<Dates mode={mode} base={base} />}>
        <Joined
          mode={mode}
          sep=", "
          parts={[fieldPart(mode, `${base}.institution`, 'Institution'), fieldPart(mode, `${base}.location`, 'Location')]}
        />
      </EntryLine>
      {(mode.editable || hasDegree) && (
        <p>
          <Joined mode={mode} sep=", " parts={degreeParts} />
        </p>
      )}
      <Labelled mode={mode} label="GPA: " value={isSet(e.gpa)}>
        <Field mode={mode} path={`${base}.gpa`} as="span" className="inline" placeholder="3.8 / 4.0" />
      </Labelled>
      {style.printsCourses && <Coursework mode={mode} path={`${base}.courses`} />}
    </div>
  );
}

/**
 * "Courses: a, b" — only for templates that print coursework (Jake), and
 * hideable on its own through the `coursework` print slug.
 */
function Coursework({ mode, path }: { mode: FieldMode; path: string }) {
  const { hidden } = useSectionPrint(PRINTABLE_PART_SLUGS.coursework, mode);
  const courses = strs(mode.data, path).filter(isSet);
  // Hidden from print: still shown (faded) on screen, like a section.
  if (!mode.editable && courses.length === 0) return null;
  const empty = courses.length === 0;
  return (
    <p
      className={cn('relative', (empty || hidden) && 'print:hidden', hidden && 'opacity-60')}
      data-testid="document-coursework"
      data-hidden={hidden ? 'yes' : 'no'}
    >
      <span>Courses: </span>
      {mode.editable ? <CourseworkEditor mode={mode} path={path} /> : <FieldChips mode={mode} path={path} inline />}
      {mode.editable && (
        <PrintPrefsBar sectionSlug={PRINTABLE_PART_SLUGS.coursework} mode={mode} className="no-print absolute right-0 top-0" />
      )}
    </p>
  );
}

function CourseworkEditor({ mode, path }: { mode: FieldMode; path: string }) {
  const form = useFormContext();
  const watched = useWatch({ control: form.control, name: path });
  const courses = Array.isArray(watched) ? (watched as string[]) : [];
  const set = (next: string[]) => form.setValue(path, next, { shouldDirty: true, shouldTouch: true });
  return (
    <>
      {courses.map((_, i) => (
        <span key={`course-${i}`} className="group relative">
          {i > 0 && <span aria-hidden={true}>{', '}</span>}
          <Field mode={mode} path={`${path}.${i}`} as="span" className="inline" placeholder="Course" />
          <button
            type="button"
            onClick={() => set(courses.filter((__, k) => k !== i))}
            aria-label={`Remove course ${i + 1}`}
            className="no-print absolute -right-1.5 -top-2 z-10 inline-flex size-3.5 items-center justify-center rounded-full bg-white text-zinc-400 opacity-0 shadow-sm ring-1 ring-zinc-200 group-hover:opacity-100 focus:opacity-100"
          >
            <X className="size-2.5" />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={() => set([...courses, ''])}
        className="no-print ml-1 inline-flex items-center gap-1 rounded border border-dashed border-zinc-300 px-1 align-middle text-xs leading-4 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700"
      >
        <Plus className="size-3" />
        Course
      </button>
    </>
  );
}

function Volunteer({ ctx, title }: { ctx: Ctx; title: string }) {
  const { mode } = ctx;
  if (!mode.editable && !has(mode.data.sections.volunteer)) return null;
  return (
    <DocSection ctx={ctx} slug="volunteer" title={title}>
      <Rows mode={mode} path="sections.volunteer" addLabel="Add volunteer role" testIdPrefix="volunteer-entry" defaultRow={EMPTY_VOLUNTEER}>
        {(i) => {
          const base = `sections.volunteer.${i}`;
          const v = mode.data.sections.volunteer[i] ?? EMPTY_VOLUNTEER;
          return (
            <div>
              <EntryLine dates={<Dates mode={mode} base={base} />}>
                <Joined
                  mode={mode}
                  sep=", "
                  parts={[fieldPart(mode, `${base}.position`, 'Role'), fieldPart(mode, `${base}.organization`, 'Organization')]}
                />
              </EntryLine>
              {(mode.editable || isSet(v.summary)) && (
                <FieldArea mode={mode} path={`${base}.summary`} className="block w-full" placeholder="One line on the role (optional)" readOnlyAs="p" />
              )}
              <FieldBullets mode={mode} path={`${base}.highlights`} placeholder="What you did." className={BULLETS_CLASS} />
            </div>
          );
        }}
      </Rows>
    </DocSection>
  );
}

/** Awards, certificates and publications: "Title, Issuer …… date" + summary. */
function SimpleDated({
  ctx,
  title,
  slug,
  section,
  titleField,
  issuerField,
  dateField,
  summaryField,
  addLabel,
  testIdPrefix,
  defaultRow,
  titlePlaceholder
}: {
  ctx: Ctx;
  title: string;
  slug: ExportSectionSlug;
  section: 'awards' | 'certificates' | 'publications';
  titleField: string;
  issuerField: string;
  dateField: string;
  summaryField?: string;
  addLabel: string;
  testIdPrefix: string;
  defaultRow: unknown;
  titlePlaceholder: string;
}) {
  const { mode } = ctx;
  if (!mode.editable && !has<unknown>(mode.data.sections[section])) return null;
  return (
    <DocSection ctx={ctx} slug={slug} title={title}>
      <Rows mode={mode} path={`sections.${section}`} addLabel={addLabel} testIdPrefix={testIdPrefix} defaultRow={defaultRow}>
        {(i) => {
          const base = `sections.${section}.${i}`;
          return (
            <div>
              <EntryLine dates={<Dates mode={mode} base={base} single={dateField} />}>
                <Joined
                  mode={mode}
                  sep=", "
                  parts={[fieldPart(mode, `${base}.${titleField}`, titlePlaceholder), fieldPart(mode, `${base}.${issuerField}`, 'Issuer')]}
                />
              </EntryLine>
              {summaryField && (mode.editable || isSet(str(mode.data, `${base}.${summaryField}`))) && (
                <FieldArea mode={mode} path={`${base}.${summaryField}`} className="block w-full" placeholder="One line (optional)" readOnlyAs="p" />
              )}
            </div>
          );
        }}
      </Rows>
    </DocSection>
  );
}

function Languages({ ctx, title }: { ctx: Ctx; title: string }) {
  const { mode } = ctx;
  if (!mode.editable && !has(mode.data.sections.languages)) return null;
  return (
    <DocSection ctx={ctx} slug="languages" title={title}>
      <Rows mode={mode} path="sections.languages" addLabel="Add language" testIdPrefix="language-entry" defaultRow={EMPTY_LANGUAGE} gap="tight">
        {(i) => {
          const base = `sections.languages.${i}`;
          const fluency = str(mode.data, `${base}.fluency`);
          if (!mode.editable && !isSet(str(mode.data, `${base}.language`))) return null;
          return (
            <p>
              <Field mode={mode} path={`${base}.language`} as="span" className="inline" placeholder="Language" />
              {(mode.editable || isSet(fluency)) && (
                <span className={isSet(fluency) ? undefined : 'print:hidden'}>
                  {' ('}
                  <Field mode={mode} path={`${base}.fluency`} as="span" className="inline" placeholder="Fluency" />
                  {')'}
                </span>
              )}
            </p>
          );
        }}
      </Rows>
    </DocSection>
  );
}

function Interests({ ctx, title }: { ctx: Ctx; title: string }) {
  const { mode } = ctx;
  if (!mode.editable && !has(mode.data.sections.interests)) return null;
  return (
    <DocSection ctx={ctx} slug="interests" title={title}>
      <Rows mode={mode} path="sections.interests" addLabel="Add interest" testIdPrefix="interest-entry" defaultRow={EMPTY_INTEREST} gap="tight">
        {(i) => <CategoryRow mode={mode} namePath={`sections.interests.${i}.name`} keywordsPath={`sections.interests.${i}.keywords`} />}
      </Rows>
    </DocSection>
  );
}

function References({ ctx, title }: { ctx: Ctx; title: string }) {
  const { mode } = ctx;
  if (!mode.editable && !has(mode.data.sections.references)) return null;
  return (
    <DocSection ctx={ctx} slug="references" title={title}>
      <Rows mode={mode} path="sections.references" addLabel="Add reference" testIdPrefix="reference-entry" defaultRow={EMPTY_REFERENCE}>
        {(i) => {
          const base = `sections.references.${i}`;
          return (
            <div>
              <EntryLine>
                <Field mode={mode} path={`${base}.name`} as="span" className="inline" placeholder="Name" />
              </EntryLine>
              {(mode.editable || isSet(str(mode.data, `${base}.reference`))) && (
                <FieldArea mode={mode} path={`${base}.reference`} className="block w-full italic" placeholder="A short quote" readOnlyAs="p" />
              )}
            </div>
          );
        }}
      </Rows>
    </DocSection>
  );
}

const SECTION_RENDERERS: Record<ExportSectionSlug, (ctx: Ctx, title: string) => React.ReactNode> = {
  summary: (ctx, title) => <Summary ctx={ctx} title={title} />,
  experience: (ctx, title) => <Experience ctx={ctx} title={title} />,
  projects: (ctx, title) => <Projects ctx={ctx} title={title} />,
  skills: (ctx, title) => <Skills ctx={ctx} title={title} />,
  education: (ctx, title) => <Education ctx={ctx} title={title} />,
  volunteer: (ctx, title) => <Volunteer ctx={ctx} title={title} />,
  awards: (ctx, title) => (
    <SimpleDated ctx={ctx} title={title} slug="awards" section="awards" titleField="title" issuerField="awarder" dateField="date" summaryField="summary" addLabel="Add award" testIdPrefix="award-entry" defaultRow={EMPTY_AWARD} titlePlaceholder="Award" />
  ),
  certificates: (ctx, title) => (
    <SimpleDated ctx={ctx} title={title} slug="certificates" section="certificates" titleField="name" issuerField="issuer" dateField="date" addLabel="Add certificate" testIdPrefix="certificate-entry" defaultRow={EMPTY_CERTIFICATE} titlePlaceholder="Certificate" />
  ),
  publications: (ctx, title) => (
    <SimpleDated ctx={ctx} title={title} slug="publications" section="publications" titleField="name" issuerField="publisher" dateField="releaseDate" summaryField="summary" addLabel="Add publication" testIdPrefix="publication-entry" defaultRow={EMPTY_PUBLICATION} titlePlaceholder="Publication" />
  ),
  languages: (ctx, title) => <Languages ctx={ctx} title={title} />,
  interests: (ctx, title) => <Interests ctx={ctx} title={title} />,
  references: (ctx, title) => <References ctx={ctx} title={title} />
};
