'use client';

/**
 * BulletList — inline editor for a `string[]` that wants to render as
 * a real `<ul>` of bullet items (e.g. Projects.highlights,
 * Volunteer.highlights, Work positions[*].highlights).
 *
 * Sibling of {@link KeywordChips}, which renders the same `string[]`
 * shape as inline pills. We don't try to share the component because
 * the visual models differ:
 *   - chips     → flow inline next to text, single line
 *   - bullets   → block-level list with disc markers
 *
 * UX:
 *  - Each bullet is an <EditableText> (idle = a `<span>`, click → input).
 *  - Hover the row → ✕ button shows; click to remove.
 *  - Empty list shows an "Add a highlight" placeholder + Add button so
 *    the user has an obvious path forward.
 *  - "+ Add bullet" button appends and focuses the new field.
 *
 * Print:
 *  - Renders static bullets (no ✕, no Add) on the PDF — same DOM as the
 *    non-editable path. The Add button has `.no-print`.
 *
 * Always inside a <FormProvider>.
 */

import * as React from 'react';
import { Plus, X } from 'lucide-react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import { normalizeBulletText } from '@/lib/scoring/bullet-issues';
import { cn } from '@/lib/utils';

import { EditableText } from './editable-text';
import { BulletAttention } from './bullet-attention';
import { EMPTY_BULLET_ISSUES, useVariantIssues } from './variant-issues-context';

interface BulletListProps {
  /** Dotted path of the string[] field in RHF form values. */
  path: string;
  /** Placeholder shown in the empty bullet input. */
  placeholder?: string;
  /** Empty-state placeholder shown in front of the Add button when no
   *  bullets exist yet. */
  emptyText?: string;
  /** Visual size — controls list spacing. */
  className?: string;
}

export function BulletList({
  path,
  placeholder = 'Bullet',
  emptyText = 'No bullets yet',
  className
}: BulletListProps) {
  const { control } = useFormContext();
  const { issuesByPath } = useVariantIssues();
  // useFieldArray gives us stable .id for keys — survives removes + reorders.
  const { fields, append, remove } = useFieldArray({ control, name: path });
  // Live values, not the persisted snapshot text. A measured issue becomes
  // stale the moment the user edits that bullet locally; hiding it here keeps
  // the icon honest until the next recompute produces a fresh measurement.
  const watchedBullets = useWatch({ control, name: path }) as unknown;

  function handleAdd() {
    append('');
    // Focus the new bullet after paint.
    requestAnimationFrame(() => {
      const node = document.querySelector(
        `[data-testid="editable-${path}.${fields.length}"]`
      );
      (node as HTMLElement | null)?.click();
    });
  }

  if (fields.length === 0) {
    return (
      <div className="flex flex-wrap items-baseline gap-2 text-[11pt]">
        {/* `print:hidden` strips the "No bullets yet" hint from the
            printed PDF. The Add button has `.no-print` already. Both
            are editor-only affordances and shouldn't appear on the
            final resume. */}
        <span
          className="italic text-zinc-400 print:hidden"
          data-testid={`empty-bullets-${path.replace(/\./g, '-')}`}
        >
          {emptyText}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleAdd}
          className="no-print"
          data-testid={`add-bullet-${path.replace(/\./g, '-')}`}
        >
          <Plus className="mr-1 size-3" />
          Add bullet
        </Button>
      </div>
    );
  }

  return (
    <>
      <ul
        className={cn(
          'list-disc space-y-[var(--resume-bullet-gap)] pl-[var(--resume-indent)] text-[11pt] marker:text-zinc-400',
          className
        )}
        data-testid={`bullet-list-${path.replace(/\./g, '-')}`}
      >
        {fields.map((field, i) => {
          const leafPath = `${path}.${i}`;
          const liveText = Array.isArray(watchedBullets)
            ? watchedBullets[i]
            : undefined;
          const measuredIssues =
            issuesByPath.get(leafPath) ?? EMPTY_BULLET_ISSUES;
          // An edit to the leaf invalidates the persisted measurement. Keep
          // the icon off until recompute measures the new text; a stale
          // handoff would target changed text and fail its freshness check.
          const issues =
            typeof liveText === 'string'
              ? measuredIssues.filter(
                  (issue) =>
                    normalizeBulletText(liveText) ===
                    normalizeBulletText(issue.currentText)
                )
              : EMPTY_BULLET_ISSUES;

          return (
            <li
              key={field.id}
              data-testid={`bullet-${path.replace(/\./g, '-')}-${i}`}
              className="group relative"
            >
              {issues.length > 0 ? (
                <BulletAttention path={leafPath} issues={issues} />
              ) : null}
              <EditableText
                path={leafPath}
                placeholder={placeholder}
                className="inline w-fit"
              />
              <button
                type="button"
                onClick={() => remove(i)}
                aria-label={`Remove bullet ${i + 1}`}
                // no-print: the bullet itself still serializes, but the
                // ✕ button is editor-only. It sits in the page's right
                // margin so it never wraps the line onto a new row.
                className="no-print absolute -right-7 top-0 inline-flex size-5 items-center justify-center rounded text-zinc-400 opacity-40 transition-opacity hover:bg-zinc-200 hover:text-zinc-700 group-hover:opacity-100 hover:opacity-100 focus:opacity-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
              >
                <X className="size-3" />
              </button>
            </li>
          );
        })}
      </ul>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleAdd}
        className="no-print mt-1"
        data-testid={`add-bullet-${path.replace(/\./g, '-')}`}
      >
        <Plus className="mr-1 size-3" />
        Add bullet
      </Button>
    </>
  );
}
