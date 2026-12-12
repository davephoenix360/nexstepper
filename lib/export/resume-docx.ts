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
 * The look follows the resume's template (`template-styles.ts`): font,
 * header alignment, name and heading case, rules and accent colour.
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
import { exportStyleFor, type ExportStyle } from './template-styles';

const TWIPS_PER_INCH = 1440;
const BULLET_REF = 'resume-bullets';

/** Paper sizes in inches, matching the print stylesheet. */
const PAPER: Record<PrintSettings['paperSize'], { w: number; h: number }> = {
  letter: { w: 8.5, h: 11 },
  a4: { w: 8.27, h: 11.69 }
};

/** Half-points, as Word measures font size. */
const SIZE = {
  entry: 22, // 11pt
  body: 21, // 10.5pt
  small: 19 // 9.5pt
} as const;

const halfPoints = (pt: number) => Math.round(pt * 2);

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

const ALIGN = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT
} as const;

function blockToParagraph(
  block: ExportBlock,
  style: ExportStyle,
  rightTab: number,
  /** True for the last block of the header, which carries the header rule. */
  closesHeader: boolean
): Paragraph {
  const headerBorder =
    closesHeader && style.headerRule
      ? {
          bottom: {
            style: BorderStyle.SINGLE,
            size: style.headerRule.sizeEighths,
            color: style.headerRule.color,
            space: 6
          }
        }
      : undefined;
  const headerAfter = closesHeader ? 160 : undefined;

  switch (block.kind) {
    case 'name':
      return new Paragraph({
        alignment: ALIGN[style.headerAlign],
        spacing: { after: headerAfter ?? 40 },
        border: headerBorder,
        children: textRuns(block.runs, {
          bold: style.name.bold || undefined,
          allCaps: style.name.allCaps || undefined,
          smallCaps: style.name.smallCaps || undefined,
          size: halfPoints(style.name.sizePt)
        })
      });
    case 'headline':
      return new Paragraph({
        alignment: ALIGN[style.headerAlign],
        spacing: { after: headerAfter ?? 40 },
        border: headerBorder,
        children: textRuns(block.runs, {
          size: 24,
          allCaps: style.headline.allCaps || undefined,
          italics: style.headline.italic || undefined
        })
      });
    case 'contact':
      return new Paragraph({
        alignment: ALIGN[style.headerAlign],
        spacing: { after: headerAfter ?? 20 },
        border: headerBorder,
        children: textRuns(block.runs, { size: SIZE.small, color: style.contactColor })
      });
    case 'heading': {
      const h = style.heading;
      return new Paragraph({
        spacing: { before: 200, after: 80 },
        keepNext: true,
        border: h.rule
          ? {
              bottom: {
                style: BorderStyle.SINGLE,
                size: h.rule.sizeEighths,
                color: h.rule.color,
                space: 1
              }
            }
          : undefined,
        children: [
          new TextRun({
            text: block.text,
            bold: h.bold || undefined,
            allCaps: h.allCaps || undefined,
            smallCaps: h.smallCaps || undefined,
            color: h.color,
            size: halfPoints(h.sizePt)
          })
        ]
      });
    }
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

  const style = exportStyleFor(data.template);
  const blocks = buildResumeDocument(data);
  const firstHeading = blocks.findIndex((b) => b.kind === 'heading');
  const headerEnd = (firstHeading < 0 ? blocks.length : firstHeading) - 1;
  const title = data.sections.basics.name.trim() || data.name;

  return new Document({
    creator: 'Nexstepper',
    title: title ? `${title} — Resume` : 'Resume',
    styles: {
      default: {
        document: { run: { font: style.font, size: SIZE.body } }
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
        children: blocks.map((b, i) => blockToParagraph(b, style, rightTab, i === headerEnd))
      }
    ]
  });
}
