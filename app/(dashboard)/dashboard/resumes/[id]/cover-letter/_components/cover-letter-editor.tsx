'use client';

import { useMemo, useState, useTransition, type ReactNode } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  Loader2,
  Printer,
  RotateCcw,
  Save,
  Sparkles,
  Wand2
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { CoverLetterDocument } from '@/components/cover-letter/cover-letter-document';
import { PrintSettingsVars } from '@/components/editable/print-settings-vars';
import {
  formatLetterDate,
  letterheadLinesFrom,
  type CoverLetterContent
} from '@/lib/cover-letter/document';
import {
  COVER_LETTER_MAX_CHARS,
  COVER_LETTER_MAX_INSTRUCTIONS,
  COVER_LETTER_PRESETS
} from '@/lib/cover-letter/shared';
import { triggerPrint } from '@/lib/print/safe-print';
import type { PrintSettingsCssVars } from '@/lib/print-settings';
import type { ResumeData } from '@/lib/resume-schema';
import { cn } from '@/lib/utils';
import Link from 'next/link';

import { generateCoverLetterAction, saveCoverLetterAction } from '../actions';
import { LetterLineList } from './letter-line-list';

const SIGN_OFFS = [
  'Sincerely,',
  'Best regards,',
  'Kind regards,',
  'Respectfully,',
  'Thank you for your consideration,',
  'Warm regards,'
];

/**
 * Cover letter editor — the letter's parts on the left, the printable
 * letter on the right, updating as you type.
 *
 * Plan: docs/plans/cover-letters.md §"Document structure".
 *
 * The letter is a standard business letter (letterhead, date,
 * recipient, optional subject, greeting, body, closing, optional P.S.).
 * Every part is editable; the letterhead and the lines under the
 * signature are lists the user can add to, restyle, and reorder by
 * dragging. The AI only writes the greeting and body; everything else
 * is the user's and survives a regenerate.
 */
export function CoverLetterEditor({
  resumeId,
  basics,
  templateId,
  printVars,
  initialContent,
  hasJobDescription,
  aiLockedMessage
}: {
  resumeId: string;
  basics: ResumeData['sections']['basics'];
  templateId: string | undefined | null;
  printVars: PrintSettingsCssVars;
  initialContent: CoverLetterContent;
  hasJobDescription: boolean;
  /**
   * Set when this Free user has used their AI letter allowance and this
   * variant's letter is not one of them. The server enforces the same
   * rule in `generateCoverLetterAction`; this only explains it upfront.
   */
  aiLockedMessage?: string | null;
}) {
  const [content, setContent] = useState<CoverLetterContent>(initialContent);
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(initialContent));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [isGenerating, startGenerating] = useTransition();
  const [isSaving, startSaving] = useTransition();
  const [lockedMessage, setLockedMessage] = useState<string | null>(aiLockedMessage ?? null);
  const aiLocked = lockedMessage !== null;

  // Rendered in the browser's locale; the date line opts out of the
  // hydration text check (see CoverLetterDocument).
  const todayLabel = formatLetterDate(new Date());

  const json = useMemo(() => JSON.stringify(content), [content]);
  const dirty = json !== savedJson;
  const hasBody = content.body.trim().length > 0;
  const busy = isGenerating || isSaving;

  function patch<K extends keyof CoverLetterContent>(key: K, value: CoverLetterContent[K]) {
    setContent((c) => ({ ...c, [key]: value }));
  }

  function generate(instructions: string) {
    setError(null);
    setStatus(null);
    startGenerating(async () => {
      const result = await generateCoverLetterAction({
        resumeId,
        instructions,
        content,
        todayLabel
      });
      if (!result.ok) {
        if (result.code === 'pro_required') {
          setLockedMessage(result.error);
          return;
        }
        setError(result.error);
        return;
      }
      setContent(result.content);
      setSavedJson(JSON.stringify(result.content));
      setNote('');
      setStatus(instructions ? 'Revised and saved.' : 'New draft written and saved.');
    });
  }

  function save() {
    setError(null);
    setStatus(null);
    startSaving(async () => {
      const result = await saveCoverLetterAction({ resumeId, content, todayLabel });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setContent(result.content);
      setSavedJson(JSON.stringify(result.content));
      setStatus('Saved.');
    });
  }

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="no-print flex w-full flex-col gap-3 lg:w-[28rem] lg:shrink-0">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            onClick={save}
            disabled={busy || !dirty}
            data-testid="cover-letter-save"
          >
            {isSaving ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : (
              <Save className="mr-2 size-4" />
            )}
            Save
          </Button>
          <Button type="button" variant="outline" onClick={() => triggerPrint()}>
            <Printer className="mr-2 size-4" />
            Print / PDF
          </Button>
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {error ? (
              <span className="text-destructive">{error}</span>
            ) : dirty ? (
              'Unsaved changes'
            ) : (
              (status ?? '')
            )}
          </span>
        </div>

        {/* AI */}
        <Panel title="Write with AI" defaultOpen testId="panel-ai">
          {!hasJobDescription ? (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
              This variant has no job description yet. Add one in the
              editor&apos;s job panel to generate a letter. You can still write
              one by hand.
            </p>
          ) : null}
          {aiLocked ? (
            <div
              className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-2.5 text-xs"
              data-testid="cover-letter-upgrade"
            >
              <p>{lockedMessage}</p>
              <Button asChild size="sm">
                <Link href="/pricing">See Pro</Link>
              </Button>
            </div>
          ) : null}
          <Button
            type="button"
            size="sm"
            onClick={() => generate('')}
            disabled={busy || !hasJobDescription || aiLocked}
            data-testid="cover-letter-generate"
          >
            {isGenerating ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : (
              <Sparkles className="mr-2 size-4" />
            )}
            {hasBody ? 'Rewrite the body' : 'Write my cover letter'}
          </Button>
          {hasBody && hasJobDescription && !aiLocked ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {COVER_LETTER_PRESETS.map((preset) => (
                  <Button
                    key={preset.id}
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-7 text-xs"
                    disabled={busy}
                    onClick={() => generate(preset.instructions)}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (note.trim()) generate(note.trim());
                }}
              >
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={COVER_LETTER_MAX_INSTRUCTIONS}
                  placeholder="e.g. Mention I'm relocating to Toronto in March"
                  aria-label="What should change in the letter"
                  disabled={busy}
                  className="h-8 text-sm"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  disabled={busy || !note.trim()}
                  aria-label="Revise the letter"
                >
                  <Wand2 className="size-4" />
                </Button>
              </form>
            </>
          ) : null}
          <p className="text-xs text-muted-foreground">
            The AI writes the greeting and body only, from facts in this resume
            and job description. Your letterhead, recipient and closing are
            kept.
          </p>
        </Panel>

        {/* Letterhead */}
        <Panel title="Letterhead" testId="panel-letterhead">
          <LetterLineList
            label="Letterhead"
            lines={content.letterhead.lines}
            onChange={(lines) => patch('letterhead', { ...content.letterhead, lines })}
            addLabel="Add line"
            placeholder="e.g. linkedin.com/in/you"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1" role="group" aria-label="Letterhead alignment">
              {(
                [
                  ['left', AlignLeft],
                  ['center', AlignCenter],
                  ['right', AlignRight]
                ] as const
              ).map(([align, Icon]) => (
                <Button
                  key={align}
                  type="button"
                  size="sm"
                  variant={content.letterhead.align === align ? 'secondary' : 'ghost'}
                  className="size-7 p-0"
                  aria-label={`Align ${align}`}
                  aria-pressed={content.letterhead.align === align}
                  onClick={() => patch('letterhead', { ...content.letterhead, align })}
                >
                  <Icon className="size-4" />
                </Button>
              ))}
            </div>
            <ToggleRow
              label="Divider line"
              checked={content.letterhead.divider}
              onChange={(divider) => patch('letterhead', { ...content.letterhead, divider })}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={() =>
                patch('letterhead', {
                  ...content.letterhead,
                  lines: letterheadLinesFrom(basics)
                })
              }
            >
              <RotateCcw className="mr-1 size-3.5" />
              Reset from resume
            </Button>
          </div>
        </Panel>

        {/* Date, recipient, subject */}
        <Panel title="Date, recipient & subject" testId="panel-address">
          <ToggleRow
            label="Date"
            checked={content.date.show}
            onChange={(show) => patch('date', { ...content.date, show })}
          />
          {content.date.show ? (
            <Input
              value={content.date.text}
              onChange={(e) => patch('date', { ...content.date, text: e.target.value })}
              placeholder={`Today (${todayLabel})`}
              aria-label="Date"
              maxLength={100}
              className="h-8 text-sm"
            />
          ) : null}
          <ToggleRow
            label="Recipient address"
            checked={content.recipient.show}
            onChange={(show) => patch('recipient', { ...content.recipient, show })}
          />
          {content.recipient.show ? (
            <Textarea
              value={content.recipient.text}
              onChange={(e) => patch('recipient', { ...content.recipient, text: e.target.value })}
              placeholder={'Jane Smith\nHiring Manager\nAcme Corp\n123 Main St, Toronto, ON'}
              aria-label="Recipient address"
              rows={4}
              maxLength={600}
              className="text-sm"
            />
          ) : null}
          <ToggleRow
            label="Subject line"
            checked={content.subject.show}
            onChange={(show) => patch('subject', { ...content.subject, show })}
          />
          {content.subject.show ? (
            <Input
              value={content.subject.text}
              onChange={(e) => patch('subject', { ...content.subject, text: e.target.value })}
              placeholder="Re: Application for Software Engineer (Job #1234)"
              aria-label="Subject line"
              maxLength={200}
              className="h-8 text-sm"
            />
          ) : null}
        </Panel>

        {/* Greeting & body */}
        <Panel title="Greeting & body" defaultOpen testId="panel-body">
          <Field label="Greeting" htmlFor="cl-greeting">
            <Input
              id="cl-greeting"
              value={content.greeting}
              onChange={(e) => patch('greeting', e.target.value)}
              placeholder="Dear Hiring Manager,"
              maxLength={200}
              className="h-8 text-sm"
            />
          </Field>
          <Field label="Body" htmlFor="cover-letter-body">
            <Textarea
              id="cover-letter-body"
              value={content.body}
              onChange={(e) => patch('body', e.target.value)}
              maxLength={COVER_LETTER_MAX_CHARS}
              rows={14}
              className="min-h-64 text-sm leading-relaxed"
              placeholder="Generate a draft, or write your letter here. Leave a blank line between paragraphs."
              disabled={isGenerating}
            />
            <p className="text-right text-xs text-muted-foreground">
              {content.body.length.toLocaleString()} /{' '}
              {COVER_LETTER_MAX_CHARS.toLocaleString()}
            </p>
          </Field>
        </Panel>

        {/* Closing */}
        <Panel title="Closing & signature" testId="panel-closing">
          <Field label="Sign-off" htmlFor="cl-signoff">
            <Input
              id="cl-signoff"
              list="cl-signoffs"
              value={content.closing.signOff}
              onChange={(e) =>
                patch('closing', { ...content.closing, signOff: e.target.value })
              }
              placeholder="Sincerely,"
              maxLength={100}
              className="h-8 text-sm"
            />
            <datalist id="cl-signoffs">
              {SIGN_OFFS.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
          <ToggleRow
            label="Typed signature (handwriting style)"
            checked={content.closing.signature.style === 'script'}
            onChange={(on) =>
              patch('closing', {
                ...content.closing,
                signature: { ...content.closing.signature, style: on ? 'script' : 'none' }
              })
            }
          />
          {content.closing.signature.style === 'script' ? (
            <Input
              value={content.closing.signature.text}
              onChange={(e) =>
                patch('closing', {
                  ...content.closing,
                  signature: { ...content.closing.signature, text: e.target.value }
                })
              }
              placeholder="Your name"
              aria-label="Signature text"
              maxLength={100}
              className="h-8 text-sm"
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              Off: a blank space is left for a handwritten signature.
            </p>
          )}
          <p className="pt-1 text-xs font-medium">Lines under the signature</p>
          <LetterLineList
            label="Closing"
            lines={content.closing.lines}
            onChange={(lines) => patch('closing', { ...content.closing, lines })}
            addLabel="Add line"
            placeholder="e.g. Senior Software Engineer"
          />
        </Panel>

        {/* P.S. */}
        <Panel title="P.S. & enclosures" testId="panel-postscript">
          <ToggleRow
            label="Show after the signature"
            checked={content.postscript.show}
            onChange={(show) => patch('postscript', { ...content.postscript, show })}
          />
          {content.postscript.show ? (
            <Textarea
              value={content.postscript.text}
              onChange={(e) => patch('postscript', { ...content.postscript, text: e.target.value })}
              placeholder={'P.S. I will be in Toronto the week of March 3.\n\nEnclosure: Resume'}
              aria-label="P.S. and enclosures"
              rows={3}
              maxLength={1000}
              className="text-sm"
            />
          ) : null}
        </Panel>
      </div>

      <div className="min-w-0 flex-1">
        <PrintSettingsVars vars={printVars} />
        <CoverLetterDocument
          content={content}
          templateId={templateId}
          todayLabel={todayLabel}
          style={printVars}
        />
      </div>
    </div>
  );
}

function Panel({
  title,
  defaultOpen = false,
  testId,
  children
}: {
  title: string;
  defaultOpen?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <details
      open={defaultOpen}
      className="group rounded-lg border border-border bg-card"
      data-testid={testId}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-2.5 border-t border-border px-3 py-3">{children}</div>
    </details>
  );
}

function ToggleRow({
  label,
  checked,
  onChange
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={cn('flex cursor-pointer items-center gap-2 text-xs')}>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
      <span>{label}</span>
    </label>
  );
}

function Field({
  label,
  htmlFor,
  children
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="text-xs font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}
