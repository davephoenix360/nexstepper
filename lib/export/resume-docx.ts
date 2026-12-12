/**
 * Word (.docx) export of a resume, generated in the browser.
 *
 * ## Why Word at all
 *
 * Many application portals and recruiters still ask for a .docx, and
 * some ATS parsers read Word more reliably than a PDF. The print path
 * (`window.print()` → Save as PDF) stays the primary render; this is a
 * second, ATS-plain format built from the same data.
 *
 * ## Layout
 *
 * One column, no tables, no text boxes, no images: the shape ATS
 * parsers handle best. Dates sit on a right-aligned tab stop so they
 * line up the way they do on the printed page. Real Word bullets (a
 * numbering definition, not a typed "•") so the candidate can keep
 * editing the list in Word.
 *
 * Paper size and margin follow the resume's print settings, so the Word
 * file and the PDF are the same page.
 *
 * Pure apart from `docx` itself: `buildResumeDocx` returns a `Document`
 * that the caller packs (`Packer.toBlob` in the browser,
 * `Packer.toBuffer` in tests).
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  LevelFormat,
  Paragraph,
  TabStopType,
  TextRun,
  type IRunOptions,
  type ParagraphChild
} from 'docx';

import type { ResumeData } from '@/lib/resume-schema';
import {
  coercePrintSettings,
  type PrintSettings
} from '@/lib/print-settings';

import { buildResumeDocument, type ExportBlock, type ExportRun } from './resume-document';

const TWIPS_PER_INCH = 1440;
const FONT = 'Calibri';
const BULLET_REF = 'resume-bullets';

/** Paper sizes in inches, matching the print stylesheet. */
const PAPER: Record<PrintSettings['paperSize'], { w: number; h: number }> = {
  letter: { w: 8.5, h: 11 },
  a4: { w: 8.27, h: 11.69 }
};

/** Half-points, as Word measures font size. */
const SIZE = {
  name: 40, // 20pt
  headline: 24, // 12pt
  heading: 24, // 12pt
  entry: 22, // 11pt
  body: 21, // 10.5pt
  small: 19 // 9.5pt
} as const;

function textRuns(runs: ExportRun[], base: IRunOptions = {}): ParagraphChild[] {
  return runs.map(
    (r) =>
      new TextRun({
        ...base,
        text: r.text,
        bold: base.bold || r.marks?.includes('bold') || undefined,
        italics: base.italics || r.marks?.includes('italic') || undefined,
        underline: r.marks?.includes('underline') ? {} : undefined
      })
  );
}

function blockToParagraph(block: ExportBlock, rightTab: number): Paragraph {
  switch (block.kind) {
    case 'name':
      return new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 40 },
        children: textRuns(block.runs, { bold: true, size: SIZE.name })
      });
    case 'headline':
      return new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 40 },
        children: textRuns(block.runs, { size: SIZE.headline })
      });
    case 'contact':
      return new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 20 },
        children: textRuns(block.runs, { size: SIZE.small })
      });
    case 'heading':
      return new Paragraph({
        spacing: { before: 200, after: 80 },
        keepNext: true,
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 6, color: '999999', space: 1 }
        },
        children: [
          new TextRun({ text: block.text.toUpperCase(), bold: true, size: SIZE.heading })
        ]
      });
    case 'entry':
    case 'subentry': {
      const base: IRunOptions =
        block.kind === 'entry'
          ? { bold: true, size: SIZE.entry }
          : { italics: true, size: SIZE.body };
      const children = textRuns(block.runs, base);
      if (block.meta) {
        children.push(new TextRun({ text: `\t${block.meta}`, size: SIZE.body }));
      }
      return new Paragraph({
        keepNext: true,
        spacing: { before: block.kind === 'entry' ? 100 : 40 },
        tabStops: [{ type: TabStopType.RIGHT, position: rightTab }],
        children
      });
    }
    case 'paragraph':
      return new Paragraph({
        spacing: { after: 40 },
        children: textRuns(block.runs, {
          size: SIZE.body,
          italics: block.italic || undefined
        })
      });
    case 'bullet':
      return new Paragraph({
        numbering: { reference: BULLET_REF, level: 0 },
        spacing: { after: 20 },
        children: textRuns(block.runs, { size: SIZE.body })
      });
  }
}

export function buildResumeDocx(
  data: ResumeData,
  printSettings?: Partial<PrintSettings> | null
): Document {
  const settings = coercePrintSettings(printSettings);
  const paper = PAPER[settings.paperSize];
  const margin = Math.round(settings.margin * TWIPS_PER_INCH);
  const pageWidth = Math.round(paper.w * TWIPS_PER_INCH);
  const rightTab = pageWidth - margin * 2;

  const blocks = buildResumeDocument(data);
  const title = data.sections.basics.name.trim() || data.name;

  return new Document({
    creator: 'Nexstepper',
    title: title ? `${title} — Resume` : 'Resume',
    styles: {
      default: {
        document: { run: { font: FONT, size: SIZE.body } }
      }
    },
    numbering: {
      config: [
        {
          reference: BULLET_REF,
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: '•',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 360, hanging: 240 } } }
            }
          ]
        }
      ]
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: pageWidth,
              height: Math.round(paper.h * TWIPS_PER_INCH)
            },
            margin: { top: margin, bottom: margin, left: margin, right: margin }
          }
        },
        children: blocks.map((b) => blockToParagraph(b, rightTab))
      }
    ]
  });
}
