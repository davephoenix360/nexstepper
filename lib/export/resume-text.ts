/**
 * Plain-text (.txt) export of a resume.
 *
 * The format recruiters paste into a job portal's "paste your resume"
 * box: no markup, upper-case section headings, "- " bullets, and the
 * dates on the entry line. Formatting marks are dropped (a .txt file has
 * nowhere to put them); the text itself is exactly what was stored.
 *
 * Built from the same block list as the Word export, so the two say the
 * same thing. See `resume-document.ts`.
 */

import type { ResumeData } from '@/lib/resume-schema';

import { buildResumeDocument, runsText, type ExportBlock } from './resume-document';

function blockLines(block: ExportBlock): string[] {
  switch (block.kind) {
    case 'heading':
      return ['', block.text.toUpperCase()];
    case 'name':
    case 'headline':
    case 'contact':
    case 'paragraph':
      return [runsText(block.runs)];
    case 'entry':
    case 'subentry': {
      const title = runsText(block.runs);
      if (!block.meta) return [title];
      return [title ? `${title} (${block.meta})` : block.meta];
    }
    case 'bullet':
      return [`- ${runsText(block.runs)}`];
  }
}

export function resumeToPlainText(data: ResumeData): string {
  const lines = buildResumeDocument(data).flatMap(blockLines);
  // A heading adds a blank line above itself; drop it when the heading
  // opens the file (a resume with no header). Plain LF line endings:
  // every portal accepts them and current Notepad reads them.
  while (lines.length > 0 && lines[0] === '') lines.shift();
  return `${lines.join('\n')}\n`;
}
