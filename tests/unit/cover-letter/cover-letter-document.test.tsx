import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import { CoverLetterDocument } from '@/components/cover-letter/cover-letter-document';
import { defaultCoverLetterContent, type CoverLetterContent } from '@/lib/cover-letter/document';
import { gallerySampleResumeData } from '@/lib/resume-schema/sample';

const basics = gallerySampleResumeData.sections.basics;

const letter = (over: Partial<CoverLetterContent> = {}): CoverLetterContent => ({
  ...defaultCoverLetterContent({
    basics,
    templateId: 'classic',
    jobTitle: 'Engineer',
    company: 'Acme',
    body: 'First.\n\nSecond.'
  }),
  ...over
});

const render = (content: CoverLetterContent, templateId = 'classic') =>
  renderToStaticMarkup(
    <CoverLetterDocument content={content} templateId={templateId} todayLabel="December 12, 2026" />
  );

describe('CoverLetterDocument', () => {
  it('renders inside a .printable wrapper so print isolation keeps it', () => {
    expect(render(letter())).toMatch(/class="printable[ "]/);
  });

  it('prints a business letter in order: letterhead, date, recipient, greeting, body, closing', () => {
    const html = render(letter());
    const order = [
      basics.name,
      'December 12, 2026',
      'Hiring Manager',
      'Dear Acme Hiring Team,',
      'First.',
      'Second.',
      'Sincerely,'
    ].map((s) => html.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('renders one paragraph element per body paragraph', () => {
    expect(render(letter()).match(/data-testid="cover-letter-paragraph"/g)?.length).toBe(2);
  });

  it('uses the custom date text when set and hides the date when off', () => {
    expect(render(letter({ date: { show: true, text: '1 March 2027' } }))).toContain('1 March 2027');
    expect(render(letter({ date: { show: false, text: '' } }))).not.toContain('December 12, 2026');
  });

  it('shows the subject and P.S. only when switched on', () => {
    const off = render(letter());
    expect(off).not.toContain('cover-letter-subject');
    expect(off).not.toContain('cover-letter-postscript');
    const on = render(
      letter({
        subject: { show: true, text: 'Re: Application for Engineer' },
        postscript: { show: true, text: 'P.S. See you soon.' }
      })
    );
    expect(on).toContain('Re: Application for Engineer');
    expect(on).toContain('P.S. See you soon.');
  });

  it('prints a typed signature in a script face, or leaves space for a handwritten one', () => {
    const base = letter();
    expect(render(base)).not.toContain('cover-letter-signature');
    const typed = render(
      letter({ closing: { ...base.closing, signature: { style: 'script', text: 'Alex M' } } })
    );
    expect(typed).toMatch(/data-testid="cover-letter-signature"[^>]*>Alex M</);
  });

  it('renders the letterhead lines in the user order and draws the divider only when on', () => {
    const base = letter();
    const lines = [
      { id: 'a', text: 'Second line', style: 'muted' as const },
      { id: 'b', text: 'Big Name', style: 'name' as const }
    ];
    const html = render(letter({ letterhead: { lines, align: 'right', divider: false } }));
    expect(html.indexOf('Second line')).toBeLessThan(html.indexOf('Big Name'));
    expect(html).toContain('text-right');
    expect(html).not.toMatch(/border-bottom/);
    expect(render(letter({ letterhead: { ...base.letterhead, divider: true } }))).toMatch(
      /border-bottom/
    );
  });

  it('keeps em-sized letterhead lines off the 11pt override class', () => {
    const html = render(letter());
    const header = html.slice(
      html.indexOf('cover-letter-letterhead'),
      html.indexOf('</header>')
    );
    expect(header).not.toContain('text-[11pt]');
  });

  it('never prints the empty-body placeholder', () => {
    const html = render(letter({ body: '' }));
    expect(html).toMatch(/print:hidden[^>]*>Your letter will appear here\./);
  });
});
