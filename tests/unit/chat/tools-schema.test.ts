/**
 * Tests for the chat tool schemas (lib/chat/tools/types.ts).
 *
 * The point of the surgical rewrite is that the model is never asked to
 * identify anything by an opaque id and never has to echo existing content
 * back. These tests lock that contract in, because a regression here is
 * invisible until a user watches the agent silently fail to edit anything.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { templateRegistry } from '@/components/resume-templates';

import { CHAT_TOOLS } from '@/lib/chat/tools';
import { SECTION_TABLE } from '@/lib/inline-issue/map-path-to-section';

import {
  CLEARABLE_SECTIONS,
  editResumeArgsSchema,
  estimatePageCountArgsSchema,
  getAtsScoreArgsSchema,
  getPrintSettingsArgsSchema,
  PRINTABLE_SECTION_SLUGS,
  replaceWorkHighlightSchema,
  switchTemplateArgsSchema,
  updatePrintHiddenSectionsArgsSchema,
  updatePrintSettingsArgsSchema,
  validateResumeArgsSchema
} from '@/lib/chat/tools/types';

describe('editResumeArgsSchema — no identifier the model cannot see', () => {
  it('accepts a bare setBasics with no ids anywhere', () => {
    const parsed = editResumeArgsSchema.safeParse({
      setBasics: { summary: 'A sharper summary.' }
    });

    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.setBasics?.summary).toBe('A sharper summary.');
  });

  it('accepts a full multi-operation call with nothing required', () => {
    const parsed = editResumeArgsSchema.safeParse({
      setBasics: { summary: 'New.', headline: 'Staff Engineer' },
      addWork: [{ company: 'Globex', role: 'Engineer' }],
      updateWork: [{ matchCompany: 'Acme', set: { role: 'Senior' } }],
      addSkills: [{ category: 'Backend', keywords: ['Go'] }],
      removeWork: [{ company: 'OldCo' }],
      clearSection: ['projects']
    });

    expect(parsed.success).toBe(true);
  });

  it('rejects a role with no company rather than writing a broken entry', () => {
    const parsed = editResumeArgsSchema.safeParse({
      addWork: [{ role: 'Engineer' }]
    });

    expect(parsed.success).toBe(false);
  });

  it('preserves skill keywords rather than collapsing them to a name+level pair', () => {
    // The old shape was `{id, name, level}`, so keywords never round-tripped
    // and the category rendered blank in the PDF.
    const parsed = editResumeArgsSchema.safeParse({
      addSkills: [{ category: 'Backend', keywords: ['Go', 'Postgres', 'Redis'] }]
    });

    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.addSkills?.[0].keywords).toEqual([
      'Go',
      'Postgres',
      'Redis'
    ]);
  });

  it('uses `url` (the real ResumeData key) and not `link`', () => {
    const withUrl = editResumeArgsSchema.safeParse({
      addProject: [{ name: 'Project', url: 'https://example.com' }]
    });
    expect(withUrl.success).toBe(true);
    expect(withUrl.success && withUrl.data.addProject?.[0].url).toBe('https://example.com');
  });

  it('refuses to let the agent clear `basics`', () => {
    // A misparse should never be able to wipe a user's name and contact
    // details as a side effect.
    expect(CLEARABLE_SECTIONS).not.toContain('basics');
    const parsed = editResumeArgsSchema.safeParse({ clearSection: ['basics'] });
    expect(parsed.success).toBe(false);
  });

  it('accepts every advertised clearable section', () => {
    for (const slug of CLEARABLE_SECTIONS) {
      const parsed = editResumeArgsSchema.safeParse({ clearSection: [slug] });
      expect(parsed.success, `clearSection: ${slug}`).toBe(true);
    }
  });

  it('rejects an unknown section slug', () => {
    expect(editResumeArgsSchema.safeParse({ clearSection: ['nonsense'] }).success).toBe(false);
  });
});

describe('replaceWorkHighlightSchema — exact path is the only selector', () => {
  it('accepts the dotted path carried by a BulletIssue', () => {
    const parsed = replaceWorkHighlightSchema.safeParse({
      path: 'sections.work.0.positions.1.highlights.2',
      oldText: 'worked on the thing',
      newText: 'Led a migration that cut deploy time by 40%.'
    });

    expect(parsed.success).toBe(true);
  });

  it('refuses company/title selectors and non-work paths', () => {
    const selectors = {
      matchCompany: 'Halcyon Systems',
      matchRole: 'Software Engineer',
      oldText: 'worked on the thing',
      newText: 'Led a migration.'
    };

    expect(replaceWorkHighlightSchema.safeParse(selectors).success).toBe(false);
    expect(
      replaceWorkHighlightSchema.safeParse({
        ...selectors,
        path: 'sections.work[0].positions[1].highlights[2]'
      }).success
    ).toBe(false);
    expect(
      replaceWorkHighlightSchema.safeParse({
        ...selectors,
        path: 'sections.projects.0.highlights.2'
      }).success
    ).toBe(false);
  });

  it('requires the freshness text and a replacement', () => {
    expect(
      replaceWorkHighlightSchema.safeParse({
        path: 'sections.work.0.positions.1.highlights.2'
      }).success
    ).toBe(false);
  });
});

describe('switchTemplateArgsSchema', () => {
  it('accepts every template in the registry', () => {
    // Derived from `templateRegistry`, not a hand-written list. The old
    // list was a `z.enum([...])` of five ids, so the model could not even
    // NAME a template that was missing from it — the AI SDK validates
    // tool arguments against this schema before the executor ever runs.
    for (const id of Object.keys(templateRegistry)) {
      const parsed = switchTemplateArgsSchema.safeParse({ templateId: id });
      expect(parsed.success, `templateId: ${id}`).toBe(true);
    }
  });

  it('accepts the jake template (the regression)', () => {
    expect(switchTemplateArgsSchema.safeParse({ templateId: 'jake' }).success).toBe(true);
  });

  it('rejects a template that does not exist', () => {
    expect(switchTemplateArgsSchema.safeParse({ templateId: 'neon' }).success).toBe(false);
  });
});

describe('getAtsScoreArgsSchema', () => {
  it('accepts an empty call — the tool targets the attached resume', () => {
    const parsed = getAtsScoreArgsSchema.safeParse({});
    expect(parsed.success).toBe(true);
  });

  it('rejects a resume id, so the agent cannot ask about a resume it cannot see', () => {
    // The chat session is attached to one resume. Accepting an id would
    // let the model request a score for a document it has no context for.
    expect(getAtsScoreArgsSchema.safeParse({ resumeId: 'r-1' }).success).toBe(false);
  });
});

describe('updatePrintHiddenSectionsArgsSchema', () => {
  it('accepts a hide request', () => {
    const parsed = updatePrintHiddenSectionsArgsSchema.safeParse({
      hide: ['projects']
    });
    expect(parsed.success).toBe(true);
  });

  it('accepts a show request', () => {
    expect(
      updatePrintHiddenSectionsArgsSchema.safeParse({ show: ['projects'] }).success
    ).toBe(true);
  });

  it('rejects a call with neither hide nor show — it would do nothing', () => {
    expect(updatePrintHiddenSectionsArgsSchema.safeParse({}).success).toBe(false);
  });

  it('rejects a slug that is not a real section', () => {
    expect(
      updatePrintHiddenSectionsArgsSchema.safeParse({ hide: ['not-a-section'] })
        .success
    ).toBe(false);
  });

  it('rejects the basics slug — the header has no section to hide', () => {
    expect(
      updatePrintHiddenSectionsArgsSchema.safeParse({ hide: ['basics'] }).success
    ).toBe(false);
  });

  it('rejects unknown keys', () => {
    expect(
      updatePrintHiddenSectionsArgsSchema.safeParse({
        hide: ['projects'],
        replace: true
      }).success
    ).toBe(false);
  });
});

describe('the printable section slugs cannot drift from SECTION_TABLE', () => {
  it('matches the slugs the templates actually render', () => {
    // SECTION_TABLE in lib/inline-issue/map-path-to-section.ts is the
    // single source of truth for `id="section-{slug}"`. If a section is
    // added there and not here, it becomes impossible for the agent to
    // hide — silently, with no error.
    const fromTable = Object.values(SECTION_TABLE)
      .map((e) => e.slug)
      .filter((slug) => slug !== 'basics')
      .sort();

    expect([...PRINTABLE_SECTION_SLUGS].sort()).toEqual(fromTable);
  });
});

describe('every tool the chat advertises is dispatchable', () => {
  it('registers all eight tools with a description and a schema', () => {
    // The AI SDK validates arguments against these schemas before the
    // executor runs, so a tool that is described but not registered (or
    // registered but not described) is a silent dead end.
    expect(Object.keys(CHAT_TOOLS).sort()).toEqual([
      'editResume',
      'estimatePageCount',
      'getAtsScore',
      'getPrintSettings',
      'switchTemplate',
      'updatePrintHiddenSections',
      'updatePrintSettings',
      'validateResume'
    ]);
    for (const [name, def] of Object.entries(CHAT_TOOLS)) {
      expect(def.description, `${name} needs a description`).toBeTruthy();
      expect(def.parameters, `${name} needs a schema`).toBeDefined();
    }
  });

  it('executeTool dispatches every registered tool', () => {
    // A tool the model can call but the dispatcher does not know about
    // returns "Unknown tool" at runtime — long after the prompt shipped.
    const source = readFileSync(
      resolve(process.cwd(), 'lib/chat/execute-tool.ts'),
      'utf8'
    );
    for (const name of Object.keys(CHAT_TOOLS)) {
      expect(source, `execute-tool.ts must handle ${name}`).toContain(
        `case '${name}'`
      );
    }
  });
});

describe('getPrintSettingsArgsSchema', () => {
  it('accepts an empty call — it reads the attached resume', () => {
    expect(getPrintSettingsArgsSchema.safeParse({}).success).toBe(true);
  });

  it('rejects arguments', () => {
    expect(getPrintSettingsArgsSchema.safeParse({ resumeId: 'r-1' }).success).toBe(false);
  });
});

describe('estimatePageCountArgsSchema', () => {
  it('accepts an empty call — it measures the attached resume', () => {
    expect(estimatePageCountArgsSchema.safeParse({}).success).toBe(true);
  });

  it('rejects arguments', () => {
    expect(
      estimatePageCountArgsSchema.safeParse({ resumeId: 'r-1' }).success
    ).toBe(false);
  });
});

describe('updatePrintSettingsArgsSchema', () => {
  it('accepts a partial update — omitted keys keep their current value', () => {
    // The agent usually wants to change ONE knob ("make it fit on one
    // page"). A full-object schema would be a trap: the model would
    // have to restate every setting it did not mean to change.
    const parsed = updatePrintSettingsArgsSchema.safeParse({ margin: 0.35 });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.margin).toBe(0.35);
      expect(parsed.data.lineHeight).toBeUndefined();
    }
  });

  it('rejects an unknown value for a known key', () => {
    expect(
      updatePrintSettingsArgsSchema.safeParse({ margin: 'enormous' }).success
    ).toBe(false);
  });

  it('rejects a number outside the knob range', () => {
    // The ranges come from `SETTING_KNOBS`, so the model cannot send a
    // margin of 4 inches and have it stored.
    expect(
      updatePrintSettingsArgsSchema.safeParse({ margin: 4 }).success
    ).toBe(false);
    expect(
      updatePrintSettingsArgsSchema.safeParse({ fontSize: 2 }).success
    ).toBe(false);
  });

  it('rejects an unknown key', () => {
    expect(
      updatePrintSettingsArgsSchema.safeParse({ font: 'huge' }).success
    ).toBe(false);
  });

  it('accepts every documented knob', () => {
    const samples: Record<string, number> = {
      margin: 0.5,
      lineHeight: 1.3,
      fontSize: 10.5,
      sectionSpacing: 0.75,
      itemSpacing: 0.625,
      headingGap: 0.375,
      entryGap: 0.2,
      bulletGap: 0.1,
      headerGap: 1
    };
    for (const [key, value] of Object.entries(samples)) {
      expect(
        updatePrintSettingsArgsSchema.safeParse({ [key]: value }).success,
        `${key} should be accepted`
      ).toBe(true);
    }
    expect(
      updatePrintSettingsArgsSchema.safeParse({ paperSize: 'a4' }).success
    ).toBe(true);
    expect(
      updatePrintSettingsArgsSchema.safeParse({ paperSize: 'tabloid' }).success
    ).toBe(false);
  });

  it('accepts itemSpacing — the gap between entries inside a section', () => {
    // The schema accepted `itemSpacing` but the EXECUTOR's TypeScript
    // signature did not, so the knob was in the contract and invisible
    // in the implementation. Both halves have to carry it.
    for (const itemSpacing of [0.4, 0.625, 1.375]) {
      expect(
        updatePrintSettingsArgsSchema.safeParse({ itemSpacing }).success
      ).toBe(true);
    }

    const executor = readFileSync(
      resolve(process.cwd(), 'lib/chat/tools/print-settings.ts'),
      'utf8'
    );
    expect(
      executor,
      'the print-settings executor must declare itemSpacing in its signature'
    ).toContain('itemSpacing?:');
  });
});

describe('validateResumeArgsSchema', () => {
  it('accepts an empty call — validate the resume as stored', () => {
    expect(validateResumeArgsSchema.safeParse({}).success).toBe(true);
  });

  it('accepts a proposedEdit using the SAME schema as editResume', () => {
    // The whole point is that the agent can dry-run exactly the call it
    // is about to make. If the two schemas drift apart, the dry run
    // stops being meaningful.
    const proposedEdit = {
      updateWork: [
        { matchCompany: 'Acme', set: { title: 'Senior Engineer' } }
      ]
    };
    const parsed = validateResumeArgsSchema.safeParse({ proposedEdit });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(editResumeArgsSchema.safeParse(parsed.data.proposedEdit).success).toBe(
        true
      );
    }
  });

  it('rejects a proposedEdit that is not a valid editResume payload', () => {
    // `updateWork` is an ARRAY of operations; a bare object is the wrong
    // shape and must be rejected rather than silently coerced.
    expect(
      validateResumeArgsSchema.safeParse({
        proposedEdit: { updateWork: { matchCompany: 'Acme' } }
      }).success
    ).toBe(false);
  });
});
