import { describe, expect, it } from 'vitest';

import {
  buildLifecycleEmail,
  LIFECYCLE_EMAIL_KINDS
} from '@/lib/email/lifecycle/templates';

const INPUT = {
  name: 'Jane',
  ctaUrl: 'https://nexstepper.example.com/dashboard/resumes',
  unsubscribeUrl: 'https://nexstepper.example.com/api/auth/lifecycle-email/unsubscribe?token=u1.abc'
};

describe.each(LIFECYCLE_EMAIL_KINDS)('lifecycle email: %s', (kind) => {
  const email = buildLifecycleEmail(kind, INPUT);

  it('has a subject', () => {
    expect(email.subject.length).toBeGreaterThan(5);
  });

  it('links the call to action in HTML and text', () => {
    expect(email.html).toContain(`href="${INPUT.ctaUrl}"`);
    expect(email.text).toContain(INPUT.ctaUrl);
  });

  it('carries the unsubscribe link in HTML and text (CASL)', () => {
    expect(email.html).toContain('Unsubscribe');
    expect(email.html).toContain(INPUT.unsubscribeUrl);
    expect(email.text).toContain(`Unsubscribe from these tips: ${INPUT.unsubscribeUrl}`);
  });

  it('greets by name, falling back to "there"', () => {
    expect(email.html).toMatch(/Hi Jane,/);
    expect(email.text.startsWith('Hi Jane,')).toBe(true);
    const anon = buildLifecycleEmail(kind, { ...INPUT, name: '  ' });
    expect(anon.text.startsWith('Hi there,')).toBe(true);
  });

  it('escapes HTML in the name', () => {
    const evil = buildLifecycleEmail(kind, { ...INPUT, name: '<img src=x onerror=1>' });
    expect(evil.html).not.toContain('<img src=x');
    expect(evil.html).toContain('&lt;img');
  });

  it('is a full document', () => {
    expect(email.html).toMatch(/^<!doctype html>/i);
    expect(email.html).toContain('</html>');
  });
});

it('every kind has a distinct subject', () => {
  const subjects = LIFECYCLE_EMAIL_KINDS.map((k) => buildLifecycleEmail(k, INPUT).subject);
  expect(new Set(subjects).size).toBe(subjects.length);
});
