'use client';

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  LETTER_LINE_STYLES,
  LETTER_LINE_STYLE_LABELS,
  MAX_LETTER_LINES,
  moveItem,
  newLineId,
  type LetterLine,
  type LetterLineStyle
} from '@/lib/cover-letter/document';

/**
 * An editable list of letter lines — the letterhead and the lines under
 * the signature. Each line has its own text and style; lines can be
 * added, removed, and reordered by dragging the handle (mouse, touch,
 * or keyboard: focus the handle, Space, arrow keys, Space).
 */
export function LetterLineList({
  label,
  lines,
  onChange,
  addLabel,
  placeholder
}: {
  /** Used in the accessible names ("Drag letterhead line 2"). */
  label: string;
  lines: LetterLine[];
  onChange: (lines: LetterLine[]) => void;
  addLabel: string;
  placeholder?: string;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = lines.findIndex((l) => l.id === active.id);
    const to = lines.findIndex((l) => l.id === over.id);
    onChange(moveItem(lines, from, to));
  }

  const update = (id: string, patch: Partial<LetterLine>) =>
    onChange(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  return (
    <div className="space-y-2">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={lines.map((l) => l.id)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-1.5" aria-label={`${label} lines`}>
            {lines.map((line, i) => (
              <SortableLine
                key={line.id}
                line={line}
                index={i}
                label={label}
                placeholder={placeholder}
                onText={(text) => update(line.id, { text })}
                onStyle={(style) => update(line.id, { style })}
                onRemove={() => onChange(lines.filter((l) => l.id !== line.id))}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {lines.length < MAX_LETTER_LINES ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={() =>
            onChange([...lines, { id: newLineId(), text: '', style: 'text' }])
          }
        >
          <Plus className="mr-1 size-3.5" />
          {addLabel}
        </Button>
      ) : null}
    </div>
  );
}

function SortableLine({
  line,
  index,
  label,
  placeholder,
  onText,
  onStyle,
  onRemove
}: {
  line: LetterLine;
  index: number;
  label: string;
  placeholder?: string;
  onText: (text: string) => void;
  onStyle: (style: LetterLineStyle) => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: line.id });

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1
      }}
      className="flex items-center gap-1.5"
      data-testid="letter-line"
    >
      <button
        type="button"
        className="inline-flex size-7 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
        aria-label={`Drag ${label} line ${index + 1} to reorder`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" aria-hidden="true" />
      </button>
      <Input
        value={line.text}
        onChange={(e) => onText(e.target.value)}
        placeholder={placeholder ?? 'Text'}
        aria-label={`${label} line ${index + 1}`}
        className="h-8 min-w-0 flex-1 text-sm"
        maxLength={300}
      />
      <select
        value={line.style}
        onChange={(e) => onStyle(e.target.value as LetterLineStyle)}
        aria-label={`${label} line ${index + 1} style`}
        className="h-8 w-[7.5rem] shrink-0 rounded-md border border-input bg-transparent px-1.5 text-xs dark:bg-input/30"
      >
        {LETTER_LINE_STYLES.map((s) => (
          <option key={s} value={s}>
            {LETTER_LINE_STYLE_LABELS[s]}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${label} line ${index + 1}`}
        className="inline-flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-destructive focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Trash2 className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  );
}
