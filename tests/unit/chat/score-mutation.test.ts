import { describe, expect, it } from 'vitest';

import {
  editResumeHasMeasuredLeafEdit,
  editResumeHasReplaceWorkHighlight,
  toolResultSucceeded
} from '@/lib/chat/score-mutation';

describe('editResumeHasReplaceWorkHighlight', () => {
  it('recognises a surgical bullet edit', () => {
    expect(
      editResumeHasReplaceWorkHighlight({
        replaceWorkHighlight: [{ oldText: 'worked on', newText: 'Led' }]
      })
    ).toBe(true);
  });

  it('ignores an empty or absent operation list', () => {
    expect(editResumeHasReplaceWorkHighlight({ replaceWorkHighlight: [] })).toBe(false);
    expect(editResumeHasReplaceWorkHighlight({ setBasics: { summary: 'New summary' } })).toBe(false);
  });

  it('ignores non-object input', () => {
    expect(editResumeHasReplaceWorkHighlight(null)).toBe(false);
    expect(editResumeHasReplaceWorkHighlight('replaceWorkHighlight')).toBe(false);
  });
});

describe('editResumeHasMeasuredLeafEdit', () => {
  it('recognises every measured leaf operation the inline issues authorize', () => {
    expect(
      editResumeHasMeasuredLeafEdit({
        replaceWorkHighlight: [{ oldText: 'worked on', newText: 'Led' }]
      })
    ).toBe(true);
    expect(editResumeHasMeasuredLeafEdit({ setBasics: { summary: 'New summary' } })).toBe(true);
    expect(editResumeHasMeasuredLeafEdit({ setBasics: { headline: 'Senior Backend Engineer' } })).toBe(true);
    expect(
      editResumeHasMeasuredLeafEdit({
        addSkills: [{ category: 'Backend', keywords: ['Kafka'] }]
      })
    ).toBe(true);
    expect(
      editResumeHasMeasuredLeafEdit({
        addProject: [{ name: 'Atlas', description: 'Built a thing' }]
      })
    ).toBe(true);
  });

  it('treats a string summary or headline as a score mutation, even an empty one', () => {
    expect(editResumeHasMeasuredLeafEdit({ setBasics: { summary: '' } })).toBe(true);
    expect(editResumeHasMeasuredLeafEdit({ setBasics: { headline: '' } })).toBe(true);
  });

  it('is broader than the bullet-only predicate', () => {
    const summaryEdit = { setBasics: { summary: 'New summary' } };

    expect(editResumeHasMeasuredLeafEdit(summaryEdit)).toBe(true);
    expect(editResumeHasReplaceWorkHighlight(summaryEdit)).toBe(false);
  });

  it('excludes contact-only basics and no-op arrays', () => {
    expect(
      editResumeHasMeasuredLeafEdit({
        setBasics: { email: 'new@example.com', phone: '555-0100' }
      })
    ).toBe(false);
    expect(editResumeHasMeasuredLeafEdit({ setBasics: { location: {} } })).toBe(false);
    expect(editResumeHasMeasuredLeafEdit({ addSkills: [] })).toBe(false);
    expect(editResumeHasMeasuredLeafEdit({ addProject: [] })).toBe(false);
    expect(
      editResumeHasMeasuredLeafEdit({
        addSkills: [{ category: 'Backend', keywords: [] }]
      })
    ).toBe(false);
    expect(
      editResumeHasMeasuredLeafEdit({
        addSkills: [{ category: 'Backend', keywords: ['   ', 42] }]
      })
    ).toBe(false);
  });

  it('accepts addSkills when any entry has a non-empty string keyword', () => {
    expect(
      editResumeHasMeasuredLeafEdit({
        addSkills: [
          { category: 'Backend', keywords: [] },
          { category: 'Data', keywords: ['  ', 'Kafka'] }
        ]
      })
    ).toBe(true);
  });

  it('ignores malformed input and non-object operation entries', () => {
    expect(editResumeHasMeasuredLeafEdit(null)).toBe(false);
    expect(editResumeHasMeasuredLeafEdit('setBasics')).toBe(false);
    expect(editResumeHasMeasuredLeafEdit({ setBasics: 'summary' })).toBe(false);
    expect(editResumeHasMeasuredLeafEdit({ addSkills: [null, 'Kafka'] })).toBe(false);
  });

  it('only recomputes when the measured edit also succeeded', () => {
    const input = { setBasics: { headline: 'Senior Backend Engineer' } };
    const shouldRecompute = (result: unknown) =>
      editResumeHasMeasuredLeafEdit(input) && toolResultSucceeded(result);

    expect(shouldRecompute({ ok: true, result: 'Saved as revision abc.' })).toBe(true);
    expect(shouldRecompute({ type: 'json', value: { ok: true } })).toBe(true);
    expect(shouldRecompute({ ok: false, error: 'No changes were applied.' })).toBe(false);
    expect(shouldRecompute({ result: 'Saved' })).toBe(false);
  });
});

describe('toolResultSucceeded', () => {
  it('accepts the direct tool return shape', () => {
    expect(toolResultSucceeded({ ok: true, result: 'Saved as revision abc.' })).toBe(true);
  });

  it('accepts the AI SDK json wrapper', () => {
    expect(
      toolResultSucceeded({
        type: 'json',
        value: { ok: true, result: 'Saved as revision abc.' }
      })
    ).toBe(true);
  });

  it('accepts a JSON-string result', () => {
    expect(toolResultSucceeded('{"ok":true,"result":"Saved"}')).toBe(true);
  });

  it('does not treat a failed or no-op result as success', () => {
    expect(toolResultSucceeded({ ok: false, error: 'No changes were applied.' })).toBe(false);
    expect(toolResultSucceeded({ type: 'json', value: { ok: false } })).toBe(false);
  });

  it('does not treat malformed or unrelated output as success', () => {
    expect(toolResultSucceeded('not json')).toBe(false);
    expect(toolResultSucceeded(undefined)).toBe(false);
    expect(toolResultSucceeded({ result: 'Saved' })).toBe(false);
  });
});
