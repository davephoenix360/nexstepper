'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, Download, FileText, FileType2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import type { ResumeData } from '@/lib/resume-schema';
import type { PrintSettings } from '@/lib/print-settings';

export type ExportFormat = 'docx' | 'txt';

const MIME: Record<ExportFormat, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain;charset=utf-8'
};

/** Hand a Blob to the browser as a file download. */
function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Safari reads the blob asynchronously after the click; revoking in
  // the same tick can cancel the download.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Build the file for `format` from the resume as it is NOW.
 *
 * The export modules are imported on demand so `docx` (a few hundred KB)
 * only loads for someone who actually downloads a Word file.
 */
async function buildExport(
  format: ExportFormat,
  data: ResumeData,
  printSettings: PrintSettings | undefined
): Promise<{ blob: Blob; fileName: string }> {
  const { exportFileBaseName } = await import('@/lib/export/resume-document');
  const base = exportFileBaseName(data);
  if (format === 'txt') {
    const { resumeToPlainText } = await import('@/lib/export/resume-text');
    return {
      blob: new Blob([resumeToPlainText(data)], { type: MIME.txt }),
      fileName: `${base}.txt`
    };
  }
  const [{ Packer }, { buildResumeDocx }] = await Promise.all([
    import('docx'),
    import('@/lib/export/resume-docx')
  ]);
  const blob = await Packer.toBlob(buildResumeDocx(data, printSettings));
  return { blob: new Blob([blob], { type: MIME.docx }), fileName: `${base}.docx` };
}

/**
 * "Download" menu: Word (.docx) and plain text (.txt).
 *
 * Generated entirely in the browser from the editor's live form values,
 * so the file matches what is on screen even before the autosave lands,
 * and nothing about the resume leaves the page to make it.
 */
export function ExportMenu({
  getData,
  printSettings,
  disabled,
  canExportWord = false
}: {
  /** Returns the resume as currently edited. */
  getData: () => ResumeData;
  printSettings?: PrintSettings;
  disabled?: boolean;
  /**
   * Word export is Pro (docs/plans/pro-packaging.md). Free users see the
   * item with a Pro badge that leads to /pricing. The file is built in
   * the browser, so this is a product gate, not a security boundary.
   */
  canExportWord?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<ExportFormat | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handleExport(format: ExportFormat) {
    setError(null);
    setBusy(format);
    try {
      const { blob, fileName } = await buildExport(format, getData(), printSettings);
      saveBlob(blob, fileName);
    } catch (e) {
      console.error('[export] failed', e);
      setError('Could not create the file. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <span className="inline-flex flex-col items-end">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || busy !== null}
            data-testid="export-menu-trigger"
          >
            <Download className="mr-2 size-4" />
            {busy ? 'Preparing…' : 'Download'}
            <ChevronDown className="ml-1 size-3.5 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() =>
              canExportWord ? void handleExport('docx') : router.push('/pricing')
            }
            data-testid="export-docx"
          >
            <FileType2 className="mr-2 size-4" />
            Word (.docx)
            {canExportWord ? null : (
              <span
                className="ml-auto pl-3 text-xs font-medium text-primary"
                data-testid="export-docx-pro"
              >
                Pro
              </span>
            )}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => void handleExport('txt')}
            data-testid="export-txt"
          >
            <FileText className="mr-2 size-4" />
            Plain text (.txt)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {error ? (
        <span role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  );
}
