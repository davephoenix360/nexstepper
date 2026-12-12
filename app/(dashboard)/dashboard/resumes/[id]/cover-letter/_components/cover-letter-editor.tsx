'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { Loader2, Printer, Save, Sparkles, Wand2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { CoverLetterDocument } from '@/components/cover-letter/cover-letter-document';
import { PrintSettingsVars } from '@/components/editable/print-settings-vars';
import {
  COVER_LETTER_MAX_CHARS,
  COVER_LETTER_MAX_INSTRUCTIONS,
  COVER_LETTER_PRESETS
} from '@/lib/cover-letter/shared';
import { triggerPrint } from '@/lib/print/safe-print';
import type { PrintSettingsCssVars } from '@/lib/print-settings';
import type { ResumeData } from '@/lib/resume-schema';

import {
  generateCoverLetterAction,
  saveCoverLetterAction
} from '../actions';

/**
 * Cover letter editor — plain-text editing on the left, the printable
 * letter on the right.
 *
 * Plan: docs/plans/cover-letters.md
 *
 * - "Write my cover letter" / "Regenerate" asks the AI for a fresh
 *   draft from the variant's resume and job description.
 * - A note ("shorter", "mention my move to Toronto") or a preset chip
 *   revises the CURRENT draft, including unsaved edits, so a user can
 *   hand-edit and then ask for a tweak without losing their changes.
 * - AI output is saved as soon as it lands (the server writes it);
 *   hand edits are saved with Save. Print prints what is on screen.
 */
export function CoverLetterEditor({
  resumeId,
  basics,
  templateId,
  printVars,
  initialBody,
  hasJobDescription,
  aiLockedMessage
}: {
  resumeId: string;
  basics: ResumeData['sections']['basics'];
  templateId: string | undefined | null;
  printVars: PrintSettingsCssVars;
  initialBody: string;
  hasJobDescription: boolean;
  /**
   * Set when this Free user has used their AI letter allowance and this
   * variant's letter is not one of them. The server enforces the same
   * rule in `generateCoverLetterAction`; this only explains it upfront.
   */
  aiLockedMessage?: string | null;
}) {
  const [body, setBody] = useState(initialBody);
  const [savedBody, setSavedBody] = useState(initialBody);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [isGenerating, startGenerating] = useTransition();
  const [isSaving, startSaving] = useTransition();
  const [lockedMessage, setLockedMessage] = useState<string | null>(aiLockedMessage ?? null);
  const aiLocked = lockedMessage !== null;

  // Today's date in the user's locale. The server may render a
  // different locale or day than the browser; the date line opts out
  // of the hydration text check (see CoverLetterDocument).
  const dateLabel = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  const dirty = body !== savedBody;
  const hasDraft = body.trim().length > 0;
  const busy = isGenerating || isSaving;

  function generate(instructions: string) {
    setError(null);
    setStatus(null);
    startGenerating(async () => {
      const result = await generateCoverLetterAction({
        resumeId,
        instructions,
        // Only send the draft when revising; a fresh write ignores it.
        currentBody: instructions ? body : ''
      });
      if (!result.ok) {
        if (result.code === 'pro_required') {
          setLockedMessage(result.error);
          return;
        }
        setError(result.error);
        return;
      }
      setBody(result.body);
      setSavedBody(result.body);
      setNote('');
      setStatus(instructions ? 'Revised and saved.' : 'New draft written and saved.');
    });
  }

  function save() {
    setError(null);
    setStatus(null);
    startSaving(async () => {
      const result = await saveCoverLetterAction({ resumeId, body });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSavedBody(result.body);
      setStatus('Saved.');
    });
  }

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="no-print flex w-full flex-col gap-4 lg:w-[26rem] lg:shrink-0">
        {!hasJobDescription ? (
          <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
            This variant has no job description yet. Add one in the editor&apos;s
            job panel, then come back to generate a letter. You can still write
            one by hand below.
          </p>
        ) : null}

        {aiLocked ? (
          <div
            className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-3 text-sm"
            data-testid="cover-letter-upgrade"
          >
            <p>{lockedMessage}</p>
            <Button asChild size="sm">
              <Link href="/pricing">See Pro</Link>
            </Button>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => generate('')}
            disabled={busy || !hasJobDescription || aiLocked}
            data-testid="cover-letter-generate"
          >
            {isGenerating ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : (
              <Sparkles className="mr-2 size-4" />
            )}
            {hasDraft ? 'Regenerate' : 'Write my cover letter'}
          </Button>
          <Button
            type="button"
            variant="outline"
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
          <Button
            type="button"
            variant="outline"
            onClick={() => triggerPrint()}
            disabled={!hasDraft}
          >
            <Printer className="mr-2 size-4" />
            Print
          </Button>
        </div>

        {hasDraft && hasJobDescription && !aiLocked ? (
          <div className="space-y-2 rounded-md border border-border p-3">
            <p className="text-sm font-medium">Ask for a change</p>
            <div className="flex flex-wrap gap-2">
              {COVER_LETTER_PRESETS.map((preset) => (
                <Button
                  key={preset.id}
                  type="button"
                  size="sm"
                  variant="secondary"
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
            <p className="text-xs text-muted-foreground">
              The AI only uses facts from this resume and job description. To add
              something new, state it in your note.
            </p>
          </div>
        ) : null}

        <div className="space-y-1">
          <label htmlFor="cover-letter-body" className="text-sm font-medium">
            Letter
          </label>
          <Textarea
            id="cover-letter-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={COVER_LETTER_MAX_CHARS}
            rows={18}
            className="min-h-80 font-sans text-sm leading-relaxed"
            placeholder="Generate a draft, or write your letter here. Leave a blank line between paragraphs."
            disabled={isGenerating}
          />
          <div className="flex justify-between text-xs text-muted-foreground">
            <span aria-live="polite">
              {error ? (
                <span className="text-destructive">{error}</span>
              ) : dirty ? (
                'Unsaved changes'
              ) : (
                status ?? ''
              )}
            </span>
            <span>
              {body.length.toLocaleString()} / {COVER_LETTER_MAX_CHARS.toLocaleString()}
            </span>
          </div>
        </div>
      </div>

      <div className="min-w-0 flex-1">
        <PrintSettingsVars vars={printVars} />
        <CoverLetterDocument
          basics={basics}
          templateId={templateId}
          body={body}
          dateLabel={dateLabel}
          style={printVars}
        />
      </div>
    </div>
  );
}
