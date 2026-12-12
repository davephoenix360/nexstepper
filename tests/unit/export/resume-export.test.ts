import { inflateRawSync } from 'node:zlib';

import { Packer } from 'docx';
import { describe, expect, it } from 'vitest';

import { blankResumeData, sampleResumeData, type ResumeData } from '@/lib/resume-schema';
import {
  buildResumeDocument,
  exportFileBaseName,
  formatDateRange,
  runsText
} from '@/lib/export/resume-document';
import { buildResumeDocx } from '@/lib/export/resume-docx';
import { resumeToPlainText } from '@/lib/export/resume-text';

/** A deep copy of the sample, so a test can change it freely. */
function sample(): ResumeData {
  return structuredClone(sampleResumeData);
}

/** Read one file out of a zip (a .docx is a zip) via its central directory. */
function readZipEntry(buf: Buffer, name: string): string | null {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const entryName = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (entryName === name) {
      const lNameLen = buf.readUInt16LE(localOffset + 26);
      const lExtraLen = buf.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + lNameLen + lExtraLen;
      const raw = buf.subarray(start, start + compSize);
      return (method === 0 ? raw : inflateRawSync(raw)).toString('utf8');
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

describe('formatDateRange', () => {
  it('mirrors the template DateRange rules', () => {
    // ISO dates (what the parser stores) read as "Mon YYYY", like a
    // person would write them; anything typed is kept as typed.
    expect(formatDateRange('2020-03-15', '2023-01-01')).toBe('Mar 2020 – Jan 2023');
    expect(formatDateRange('2019', '2022')).toBe('2019 – 2022');
    expect(formatDateRange('May 2022', '')).toBe('May 2022 – Present');
    expect(formatDateRange('', '2024')).toBe('2024');
    expect(formatDateRange('', '')).toBe('');
  });
});

describe('resumeToPlainText', () => {
  it('prints the header, sections in Classic order, and bullets', () => {
    const text = resumeToPlainText(sample());
    const lines = text.split('\n');

    expect(lines[0]).toBe('Richard Hendriks');
    expect(lines[1]).toBe('Programmer');
    expect(text).toContain('rhendriks@mail.com | (912) 555-4321 | San Francisco, California, US');
    expect(text).toContain('Twitter: https://twitter.com/rhendriks');
    expect(text).toContain('CEO / Super Coder (Dec 2013 – Dec 2014)');
    expect(text).toContain(
      '- Built an algorithm that compresses data so efficiently it triggered a lawsuit from Big Content.'
    );

    const order = ['SUMMARY', 'EXPERIENCE', 'SKILLS', 'EDUCATION'].map((h) => lines.indexOf(h));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('leaves out sections hidden from print', () => {
    const data = sample();
    data.print = { hiddenSections: ['summary', 'experience'] };
    const text = resumeToPlainText(data);
    expect(text).not.toContain('SUMMARY');
    expect(text).not.toContain('EXPERIENCE');
    expect(text).not.toContain('Pied Piper');
    expect(text).toContain('EDUCATION');
  });

  it('prints no heading for an empty section', () => {
    const data = sample();
    data.sections.volunteer = [
      { organization: '', position: '', url: '', startDate: '', endDate: '', summary: '', highlights: [''] }
    ];
    expect(resumeToPlainText(data)).not.toContain('VOLUNTEER');
  });

  it('exports a blank resume without crashing or inventing text', () => {
    expect(resumeToPlainText(blankResumeData()).trim()).toBe('');
  });

  it('keeps the stored text byte-identical when formatting marks exist', () => {
    const data = sample();
    const path = 'sections.work.0.positions.0.highlights.0';
    data.formatting = { [path]: [{ text: 'algorithm', start: 9, marks: ['bold'] }] };
    expect(resumeToPlainText(data)).toContain(
      '- Built an algorithm that compresses data so efficiently it triggered a lawsuit from Big Content.'
    );
  });
});

describe('buildResumeDocument', () => {
  it('carries formatting marks as runs on the right words', () => {
    const data = sample();
    const path = 'sections.work.0.positions.0.highlights.0';
    data.formatting = { [path]: [{ text: 'algorithm', start: 9, marks: ['bold', 'underline'] }] };
    const bullet = buildResumeDocument(data).find((b) => b.kind === 'bullet');
    expect(bullet && bullet.kind === 'bullet').toBe(true);
    if (bullet?.kind !== 'bullet') return;
    const marked = bullet.runs.filter((r) => r.marks?.length);
    expect(marked).toEqual([{ text: 'algorithm', marks: ['bold', 'underline'] }]);
    expect(runsText(bullet.runs)).toBe(data.sections.work[0].positions[0].highlights[0]);
  });

  it('drops a mark whose text is gone instead of marking the wrong words', () => {
    const data = sample();
    const path = 'sections.basics.summary';
    data.formatting = { [path]: [{ text: 'not in the summary', start: 0, marks: ['bold'] }] };
    const summary = buildResumeDocument(data).find((b) => b.kind === 'paragraph');
    if (summary?.kind !== 'paragraph') throw new Error('no summary');
    expect(summary.runs.every((r) => !r.marks)).toBe(true);
  });
});

describe('exportFileBaseName', () => {
  it('uses the candidate name, safely', () => {
    expect(exportFileBaseName(sample())).toBe('Richard_Hendriks_Resume');
    const data = sample();
    data.sections.basics.name = 'Zoë O’Brien / Dev';
    expect(exportFileBaseName(data)).toBe('Zoe_O_Brien_Dev_Resume');
  });

  it('falls back to the resume name, then to "Resume"', () => {
    const data = blankResumeData();
    data.name = 'SWE Acme';
    expect(exportFileBaseName(data)).toBe('SWE_Acme_Resume');
    data.name = '***';
    expect(exportFileBaseName(data)).toBe('Resume');
  });
});

describe('buildResumeDocx', () => {
  it('packs a valid .docx holding the resume text and real bullets', async () => {
    const buf = await Packer.toBuffer(buildResumeDocx(sample()));
    expect(buf.subarray(0, 2).toString()).toBe('PK');
    const xml = readZipEntry(Buffer.from(buf), 'word/document.xml');
    expect(xml).not.toBeNull();
    expect(xml).toContain('Richard Hendriks');
    // Headings are stored as typed and set in capitals by Word (<w:caps/>),
    // so copy-paste out of the file keeps the real text.
    expect(xml).toMatch(/<w:caps\/>.*Experience/s);
    expect(xml).toContain('Pied Piper');
    expect(xml).toContain('<w:numPr>');
    // Letter paper at the default margin.
    expect(xml).toMatch(/<w:pgSz w:w="12240" w:h="15840"/);
  });

  it('follows the paper size and margin from print settings', async () => {
    const buf = await Packer.toBuffer(
      buildResumeDocx(sample(), { paperSize: 'a4', margin: 1 })
    );
    const xml = readZipEntry(Buffer.from(buf), 'word/document.xml') ?? '';
    expect(xml).toMatch(/<w:pgSz w:w="11909" w:h="16834"/);
    expect(xml).toMatch(/w:left="1440"/);
  });

  it('writes bold and underline marks as Word run properties', async () => {
    const data = sample();
    data.formatting = {
      'sections.work.0.positions.0.highlights.0': [
        { text: 'algorithm', start: 9, marks: ['bold', 'underline'] }
      ]
    };
    const buf = await Packer.toBuffer(buildResumeDocx(data));
    const xml = readZipEntry(Buffer.from(buf), 'word/document.xml') ?? '';
    expect(xml).toMatch(/<w:b\/>.*<w:u w:val="single"\/>.*algorithm/s);
  });
});
