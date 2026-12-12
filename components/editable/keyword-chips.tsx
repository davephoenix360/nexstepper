'use client';

/**
 * KeywordChips — inline editor for an array of strings rendered as
 * "chip"-style pills. Used for Skills keywords, Education majors/minors,
 * Projects keywords, and Languages list. All four sections share the
 * same shape (a string[] under a dotted path in RHF), so the
 * component is generic.
 *
 * UX:
 *  - Each existing value renders as a chip with `cursor-text` so the
 *    user knows it's clickable.
 *  - Click → swap the text into an <input>. Blur or Enter commits.
 *  - Hover a chip → ✕ button appears; click removes.
 *  - Trailing `+ Add` button appends an empty chip and focuses it.
 *  - Empty chips (after the user deletes the text but before the ✕)
 *    hide themselves once the value normalizes to "" on blur — no
 *    dangling zero-length chips in the rendered output.
 *
 * Always inside a <FormProvider>.
 */

import * as React from 'react';
import { Plus, X } from 'lucide-react';
import { useFieldArray, useFormContext } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { EditableText } from './editable-text';

interface KeywordChipsProps {
  /** Dotted path of an array-of-strings field in RHF form values. */
  path: string;
  /** Placeholder shown in the input of an empty chip. */
  placeholder?: string;
  /** Visual size — defaults to small (sits inline with text). */
  size?: 'xs' | 'sm';
  /** Optional fixed height for the wrap container. */
  className?: string;
  /**
   * Document mode: the chips flow as inline text at the surrounding
   * size ("React, Next.js, Tailwind"), with a small "+" after them —
   * exactly as the line prints. The shared document template uses it.
   */
  inline?: boolean;
}

export function KeywordChips({
  path,
  placeholder = 'keyword',
  size = 'xs',
  className,
  inline = false
}: KeywordChipsProps) {
  const { control } = useFormContext();
  // useFieldArray gives us stable .id for keys — survives removes + reorders.
  const { fields, append, remove } = useFieldArray({ control, name: path });

  function handleAdd() {
    append('');
    // Focus the new chip after paint — requestAnimationFrame is cheap
    // and survives one render cycle which is enough for the new
    // EditableText to mount.
    requestAnimationFrame(() => {
      const el = document.querySelector(
        `[data-testid="chip-input-${path}.${fields.length}"]`
      );
      (el as HTMLElement | null)?.click();
    });
  }

  if (inline) {
    return (
      <span className={className} data-testid={`keyword-chips-${path.replace(/\./g, '-')}`}>
        {fields.map((field, i) => (
          <Chip
            key={field.id}
            path={`${path}.${i}`}
            placeholder={placeholder}
            size={size}
            isLast={i === fields.length - 1}
            onRemove={() => remove(i)}
            inline
          />
        ))}
        <button
          type="button"
          onClick={handleAdd}
          aria-label={`Add ${placeholder}`}
          className="no-print ml-1 inline-flex items-center rounded border border-dashed border-zinc-300 px-1 align-middle text-xs leading-4 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700"
          data-testid={`add-chip-${path.replace(/\./g, '-')}`}
        >
          <Plus className="size-3" />
        </button>
      </span>
    );
  }

  return (
    <div
      className={cn(
        'flex flex-wrap items-baseline gap-x-0 gap-y-0.5',
        size === 'sm' && 'gap-y-1',
        className
      )}
      data-testid={`keyword-chips-${path.replace(/\./g, '-')}`}
    >
      {fields.map((field, i) => (
        <Chip
          key={field.id}
          path={`${path}.${i}`}
          placeholder={placeholder}
          size={size}
          isLast={i === fields.length - 1}
          onRemove={() => remove(i)}
        />
      ))}
      <Button
        type="button"
        variant="outline"
        // Add-button is always rendered as 'sm'. The prop
        // accepts `'xs' | 'sm'` to size the surrounding row via
        // the parent's `size={size}` prop on line 87; the button
        // itself does not scale between sizes. (Old code had
        // `size={size === 'sm' ? 'sm' : 'sm'}` which silently
        // always resolved to 'sm' anyway.)
        size="sm"
        onClick={handleAdd}
        className="no-print"
        data-testid={`add-chip-${path.replace(/\./g, '-')}`}
      >
        <Plus className={size === 'sm' ? 'mr-1 size-3' : 'size-3'} />
        Add
      </Button>
    </div>
  );
}

function Chip({
  path,
  placeholder,
  size,
  isLast,
  onRemove,
  inline = false
}: {
  path: string;
  placeholder: string;
  size: 'xs' | 'sm';
  isLast: boolean;
  onRemove: () => void;
  inline?: boolean;
}) {
  if (inline) {
    return (
      <span className="group/chip relative" data-testid={`chip-${path.replace(/\./g, '-')}`}>
        <EditableText path={path} placeholder={placeholder} className="inline" />
        {/* Absolutely placed so the hidden button takes no width: the
            line reads "React, Next.js" exactly as it prints. */}
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove"
          className="no-print absolute -right-1.5 -top-2 z-10 inline-flex size-3.5 items-center justify-center rounded-full bg-white text-zinc-400 opacity-0 shadow-sm ring-1 ring-zinc-200 transition-opacity hover:text-zinc-700 group-hover/chip:opacity-100 focus:opacity-100 focus:outline-none"
        >
          <X className="size-2.5" />
        </button>
        {!isLast && <span aria-hidden="true">, </span>}
      </span>
    );
  }
  return (
    <span
      className={cn(
        // No box. The editor now reads as the comma-separated text the
        // resume actually prints, while each entry stays independently
        // clickable (rename) and hoverable (remove). The border and
        // background that made these look like UI chrome were the thing
        // users kept asking us to remove — and removing the box
        // outright would have thrown away the affordance too.
        'group inline-flex items-baseline rounded px-0.5 -mx-0.5 transition-colors hover:bg-zinc-100',
        size === 'sm' && 'text-sm'
      )}
      data-testid={`chip-${path.replace(/\./g, '-')}`}
    >
      <EditableText
        path={path}
        placeholder={placeholder}
        className={cn(
          'inline w-fit',
          size === 'sm' ? 'text-sm' : 'text-xs'
        )}
      />
      {!isLast && <span aria-hidden="true">,</span>}
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove"
        // no-print — the ✕ is an editing affordance only. The comma
        // beside it deliberately ISN'T hidden: it has to survive into
        // the PDF, which is the whole point of the change.
        className="no-print ml-0.5 inline-flex size-4 items-center justify-center rounded text-zinc-400 opacity-40 transition-opacity hover:bg-zinc-300 hover:text-zinc-700 group-hover:opacity-100 hover:opacity-100 focus:opacity-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}
