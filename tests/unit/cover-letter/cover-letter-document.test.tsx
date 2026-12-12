import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  CoverLetterDocument,
  letterContactLine,
  letterFontClass
} from '@/components/cover-letter/cover-letter-document';
import { gallerySampleResumeData } from '@/lib/resume-schema/sample';

const basics = gallerySampleResumeData.sections.basics;

describe('CoverLetterDocument', () => {
  it('renders inside a .printable wrapper so print isolation keeps it', () => {
    const html = renderToStaticMarkup(
      <CoverLetterDocument basics={basics} templateId="classic" body="Hello." />
    );
    expect(html).toMatch(/class="printable[ "]/);
  });

  it('renders the letterhead from the resume basics', () => {
    const html = renderToStaticMarkup(
      <CoverLetterDocument basics={basics} templateId="classic" body="Hello." />
    );
    expect(html).toContain(basics.name);
    if (basics.email) expect(html).toContain(basics.email);
  });

  it('renders one <p> per paragraph with the font-size class the print rules re-point', () => {
    const html = renderToStaticMarkup(
      <CoverLetterDocument
        basics={basics}
        templateId="classic"
        body={'Dear team,\n\nFirst.\n\nSincerely,\nAlex'}
        dateLabel="December 12, 2026"
      />
    );
    expect(html).toContain('December 12, 2026');
    expect(html.match(/whitespace-pre-line text-\[11pt\]/g)?.length).toBe(3);
  });

  it('never prints the empty-state placeholder', () => {
    const html = renderToStaticMarkup(
      <CoverLetterDocument basics={basics} templateId="classic" body="" />
    );
    expect(html).toContain('Your letter will appear here.');
    expect(html).toMatch(/print:hidden[^>]*>Your letter will appear here\./);
  });
});

describe('letterFontClass', () => {
  it('uses serif for the serif resume templates and sans otherwise', () => {
    expect(letterFontClass('executive')).toBe('font-serif');
    expect(letterFontClass('jake')).toBe('font-serif');
    expect(letterFontClass('modern')).toBe('font-sans');
    expect(letterFontClass(undefined)).toBe('font-sans');
  });
});

describe('letterContactLine', () => {
  it('joins only the fields that are filled', () => {
    expect(
      letterContactLine({
        ...basics,
        email: 'a@b.co',
        phone: '',
        url: 'alex.dev',
        location: { ...basics.location, city: 'Toronto', region: '' }
      })
    ).toBe('a@b.co · alex.dev · Toronto');
  });
});
