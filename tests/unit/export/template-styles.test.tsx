import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { getTemplate, listTemplates } from '@/components/resume-templates';
import { gallerySampleResumeData } from '@/lib/resume-schema/sample';
import type { ResumeData } from '@/lib/resume-schema';
import { EXPORT_STYLES, exportStyleFor } from '@/lib/export/template-styles';
import { resumeToPlainText } from '@/lib/export/resume-text';

/** A resume with every section filled, so every section a template has renders. */
function fullResume(): ResumeData {
  const d = structuredClone(gallerySampleResumeData);
  d.sections.publications = [
    { name: 'On Shipping', publisher: 'Acme Press', releaseDate: '2022', url: '', summary: 'An essay.' }
  ];
  d.sections.references = [{ name: 'Sam Lee', reference: 'Alex is great.' }];
  if (d.sections.awards.length === 0) {
    d.sections.awards = [{ title: 'Award', date: '2023', awarder: 'Org', summary: '' }];
  }
  return d;
}

/** Section slugs in the order the template's read-only render prints them. */
function renderedOrder(templateId: string): string[] {
  const { Component } = getTemplate(templateId);
  const html = renderToStaticMarkup(<Component data={fullResume()} />);
  const ids = [...html.matchAll(/id="section-([a-z]+)"/g)].map((m) => m[1]);
  return ids.filter((id, i) => ids.indexOf(id) === i);
}

describe('export styles mirror the templates', () => {
  it('has a style for every registered template', () => {
    for (const t of listTemplates()) {
      expect(EXPORT_STYLES[t.meta.id], t.meta.id).toBeDefined();
    }
  });

  for (const t of listTemplates()) {
    it(`${t.meta.id}: same sections, same order as the printed template`, () => {
      const exported = EXPORT_STYLES[t.meta.id].sections.map((s) => s.slug);
      const rendered = renderedOrder(t.meta.id).filter((slug) =>
        (exported as string[]).includes(slug)
      );
      // Every section the template prints (that the export knows) is
      // exported, in the same order.
      expect(exported.filter((slug) => rendered.includes(slug))).toEqual(rendered);
      // And the export does not invent sections the template never prints
      // (summary is rendered without a section id by some templates).
      const extra = exported.filter((slug) => !rendered.includes(slug) && slug !== 'summary');
      expect(extra).toEqual([]);
    });
  }

  it('unknown templates fall back to Classic', () => {
    expect(exportStyleFor('nope').id).toBe('classic');
    expect(exportStyleFor(undefined).id).toBe('classic');
  });
});

describe('the text export follows the template', () => {
  it('Jake: Education first, its own titles, and coursework', () => {
    const data = fullResume();
    data.template = 'jake';
    const text = resumeToPlainText(data);
    expect(text.indexOf('EDUCATION')).toBeLessThan(text.indexOf('EXPERIENCE'));
    expect(text).toContain('TECHNICAL SKILLS');
    expect(text).toContain('LEADERSHIP / EXTRACURRICULAR');
    expect(text).toContain('Courses: ');
  });

  it('Jake: hiding coursework drops it', () => {
    const data = fullResume();
    data.template = 'jake';
    data.print = { hiddenSections: ['coursework'] };
    expect(resumeToPlainText(data)).not.toContain('Courses: ');
  });

  it('Classic prints no coursework, like its template', () => {
    const data = fullResume();
    data.template = 'classic';
    expect(resumeToPlainText(data)).not.toContain('Courses: ');
  });

  it('Minimal prints only its six sections', () => {
    const data = fullResume();
    data.template = 'minimal';
    const text = resumeToPlainText(data);
    expect(text).not.toContain('AWARDS');
    expect(text).not.toContain('LANGUAGES');
    expect(text).toContain('VOLUNTEER');
  });

  it('Executive renames its sections', () => {
    const data = fullResume();
    data.template = 'executive';
    const text = resumeToPlainText(data);
    expect(text).toContain('PUBLICATIONS & SPEAKING');
    expect(text).toContain('BOARD & ADVISORY ROLES');
  });
});
