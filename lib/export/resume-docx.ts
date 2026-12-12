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
  LineRuleType,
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
import { DOC_SIZES, exportStyleFor, type ExportStyle } from './template-styles';

const TWIPS_PER_INCH = 1440;
const BULLET_REF = 'resume-bullets';

/** Paper sizes in inches, matching the print stylesheet. */
const PAPER: Record<PrintSettings['paperSize'], { w: number; h: number }> = {
  letter: { w: 8.5, h: 11 },
  a4: { w: 8.27, h: 11.69 }
};

/**
 * The page geometry, from the candidate's print settings — the same
 * numbers the browser uses through the `--resume-*` CSS variables, so
 * the Word file and the PDF set the same type on the same spacing.
 *
 * Units: Word measures font size in half-points and spacing in twips
 * (1/20 pt). The CSS spacing variables are in rem (1rem = 16px = 12pt).
 */
type Geometry = {
  /** Half-points for a size given in em of the body size. */
  em: (ratio: number) => number;
  /** Twips for a spacing given in rem. */
  rem: (r: number) => number;
  settings: PrintSettings;
  /** Minimum line height for body text, twips. */
  line: number;
};

function geometry(settings: PrintSettings): Geometry {
  return {
    em: (ratio) => Math.round(settings.fontSize * ratio * 2),
    rem: (r) => Math.round(r * 12 * 20),
    settings,
    line: Math.round(settings.fontSize * settings.lineHeight * 20)
  };
}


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
  prev: ExportBlock | undefined,
  style: ExportStyle,
  g: Geometry,
  rightTab: number,
  /** True for the last block of the header, which carries the header rule. */
  closesHeader: boolean
): Paragraph {
  const s = g.settings;
  const line = { line: g.line, lineRule: LineRuleType.AT_LEAST };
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
  const headerAfter = closesHeader ? g.rem(s.headerGap) : 0;
  const afterHeading = prev?.kind === 'heading';

  switch (block.kind) {
    case 'name':
      return new Paragraph({
        alignment: ALIGN[style.headerAlign],
        spacing: { after: headerAfter || 40 },
        border: headerBorder,
        children: textRuns(block.runs, {
          bold: style.name.bold || undefined,
          allCaps: style.name.allCaps || undefined,
          smallCaps: style.name.smallCaps || undefined,
          size: g.em(style.name.sizeEm)
        })
      });
    case 'headline':
      return new Paragraph({
        alignment: ALIGN[style.headerAlign],
        spacing: { ...line, after: headerAfter || 40 },
        border: headerBorder,
        children: textRuns(block.runs, {
          size: g.em(DOC_SIZES.headline),
          allCaps: style.headline.allCaps || undefined,
          italics: style.headline.italic || undefined
        })
      });
    case 'contact':
      return new Paragraph({
        alignment: ALIGN[style.headerAlign],
        spacing: { ...line, after: headerAfter || 0 },
        border: headerBorder,
        children: textRuns(block.runs, { size: g.em(DOC_SIZES.small), color: style.contactColor })
      });
    case 'heading': {
      const h = style.heading;
      return new Paragraph({
        // The first section sits on the header gap; the rest on the
        // section spacing — the same rhythm as the browser's space-y.
        spacing: {
          ...line,
          before: prev && prev.kind !== 'name' && prev.kind !== 'headline' && prev.kind !== 'contact'
            ? g.rem(s.sectionSpacing)
            : 0,
          after: g.rem(s.headingGap)
        },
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
            size: g.em(h.sizeEm)
          })
        ]
      });
    }
    case 'entry':
    case 'subentry': {
      const base: IRunOptions =
        block.kind === 'entry'
          ? { bold: true, size: g.em(DOC_SIZES.entry) }
          : { italics: true, size: g.em(1) };
      const children = textRuns(block.runs, base);
      if (block.meta) {
        children.push(new TextRun({ text: `\t${block.meta}`, size: g.em(1) }));
      }
      const before = afterHeading
        ? 0
        : block.kind === 'entry'
          ? g.rem(s.itemSpacing)
          : g.rem(s.entryGap);
      return new Paragraph({
        keepNext: true,
        spacing: { ...line, before },
        tabStops: [{ type: TabStopType.RIGHT, position: rightTab }],
        children
      });
    }
    case 'paragraph':
      return new Paragraph({
        spacing: {
          ...line,
          before:
            block.row && prev?.kind === 'paragraph' && prev.row
              ? g.rem(s.itemSpacing * 0.5)
              : 0
        },
        children: textRuns(block.runs, {
          size: g.em(1),
          italics: block.italic || undefined
        })
      });
    case 'bullet':
      return new Paragraph({
        numbering: { reference: BULLET_REF, level: 0 },
        spacing: {
          ...line,
          before: prev?.kind === 'bullet' ? g.rem(s.bulletGap) : g.rem(s.entryGap)
        },
        children: textRuns(block.runs, { size: g.em(1) })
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
  const g = geometry(settings);
  const indent = g.rem(settings.indent);
  const blocks = buildResumeDocument(data);
  const firstHeading = blocks.findIndex((b) => b.kind === 'heading');
  const headerEnd = (firstHeading < 0 ? blocks.length : firstHeading) - 1;
  const title = data.sections.basics.name.trim() || data.name;

  return new Document({
    creator: 'Nexstepper',
    title: title ? `${title} — Resume` : 'Resume',
    styles: {
      default: {
        document: { run: { font: style.font, size: g.em(1) } }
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
              // The bullet hangs in the indent, like the browser's
              // list-outside marker inside pl-[--resume-indent].
              style: { paragraph: { indent: { left: indent, hanging: Math.min(indent, 220) } } }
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
        children: blocks.map((b, i) =>
          blockToParagraph(b, blocks[i - 1], style, g, rightTab, i === headerEnd)
        )
      }
    ]
  });
}
