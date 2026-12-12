import { describe, expect, it } from 'vitest';

import {
  coerceCoverLetterContent,
  coverLetterToPlainText,
  defaultCoverLetterContent,
  letterheadLinesFrom,
  moveItem,
  splitLetterText
} from '@/lib/cover-letter/document';
import { gallerySampleResumeData } from '@/lib/resume-schema/sample';

const basics = gallerySampleResumeData.sections.basics;

describe('defaultCoverLetterContent', () => {
  it('builds a standard business letter from the resume and job', () => {
    const c = defaultCoverLetterContent({
      basics,
      templateId: 'jake',
      jobTitle: 'Engineer',
      company: 'Acme',
      body: 'Hi.'
    });
    expect(c.letterhead.lines[0]).toMatchObject({ text: basics.name, style: 'name' });
    expect(c.letterhead.align).toBe('center'); // Jake centres its header
    expect(c.date).toEqual({ show: true, text: '' });
    expect(c.recipient.text).toBe('Hiring Manager\nAcme');
    expect(c.subject).toEqual({ show: false, text: 'Re: Application for Engineer' });
    expect(c.greeting).toBe('Dear Acme Hiring Team,');
    expect(c.closing.signOff).toBe('Sincerely,');
    expect(c.closing.lines.map((l) => l.text)).toEqual([basics.name]);
    expect(c.body).toBe('Hi.');
    expect(coerceCoverLetterContent(c)).toEqual(c);
  });

  it('falls back to a generic greeting with no company', () => {
    const c = defaultCoverLetterContent({ basics, templateId: 'classic' });
    expect(c.greeting).toBe('Dear Hiring Manager,');
    expect(c.recipient.text).toBe('Hiring Manager');
  });
});

describe('letterheadLinesFrom', () => {
  it('skips empty parts and gives every line a unique id', () => {
    const lines = letterheadLinesFrom({ ...basics, label: '', phone: '', url: '' });
    expect(lines.map((l) => l.style)).not.toContain('title');
    expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
  });
});

describe('coerceCoverLetterContent', () => {
  it('treats malformed or over-long content as absent', () => {
    expect(coerceCoverLetterContent(null)).toBeNull();
    expect(coerceCoverLetterContent({ version: 2 })).toBeNull();
    const c = defaultCoverLetterContent({ basics });
    expect(coerceCoverLetterContent({ ...c, greeting: 'x'.repeat(201) })).toBeNull();
  });
});

describe('splitLetterText', () => {
  it('pulls the greeting off the top and drops a trailing sign-off and name', () => {
    expect(
      splitLetterText('Dear Hiring Manager,\n\nFirst.\n\nSecond.\n\nSincerely,\nAlex Morgan')
    ).toEqual({ greeting: 'Dear Hiring Manager,', body: 'First.\n\nSecond.' });
  });

  it('handles a greeting on the same paragraph and a sign-off inside the last one', () => {
    expect(splitLetterText('Hello team,\nFirst.\n\nLast line.\nBest regards,\nAlex')).toEqual({
      greeting: 'Hello team,',
      body: 'First.\n\nLast line.'
    });
  });

  it('leaves a letter with neither untouched', () => {
    expect(splitLetterText('Just a paragraph.\n\nAnother.')).toEqual({
      greeting: null,
      body: 'Just a paragraph.\n\nAnother.'
    });
  });

  it('does not treat a sentence that starts with "Best" as a sign-off', () => {
    expect(splitLetterText('Best of all, I shipped it.').body).toBe('Best of all, I shipped it.');
  });
});

describe('coverLetterToPlainText', () => {
  it('writes the letter in print order, honouring the switches', () => {
    const c = defaultCoverLetterContent({ basics, company: 'Acme', body: 'Body.' });
    const text = coverLetterToPlainText(
      { ...c, postscript: { show: true, text: 'P.S. Hi' } },
      'December 12, 2026'
    );
    const parts = text.split('\n\n');
    expect(parts[0].split('\n')[0]).toBe(basics.name);
    expect(parts).toContain('December 12, 2026');
    expect(text.indexOf('Dear Acme')).toBeLessThan(text.indexOf('Body.'));
    expect(text.indexOf('Body.')).toBeLessThan(text.indexOf('Sincerely,'));
    expect(text.endsWith('P.S. Hi')).toBe(true);
    expect(coverLetterToPlainText({ ...c, date: { show: false, text: '' } }, 'X')).not.toContain(
      '\n\nX\n\n'
    );
  });
});

describe('moveItem', () => {
  it('moves an item and ignores out-of-range indexes', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
  });
});
