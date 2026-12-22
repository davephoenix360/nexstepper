import { describe, expect, it } from 'vitest';

import { shouldPadPrintSheet } from '@/lib/print/print-sheet';

const chrome = { brands: [{ brand: 'Google Chrome' }, { brand: 'Chromium' }, { brand: 'Not_A Brand' }] };

describe('shouldPadPrintSheet', () => {
  it('pads the sheet on Chromium browsers that can clone padding across pages', () => {
    expect(shouldPadPrintSheet({ userAgentData: chrome, supportsClone: true })).toBe(true);
    expect(
      shouldPadPrintSheet({ userAgentData: { brands: [{ brand: 'Microsoft Edge' }, { brand: 'Chromium' }] }, supportsClone: true })
    ).toBe(true);
  });

  it('keeps the @page margin where padding cannot repeat on every page', () => {
    expect(shouldPadPrintSheet({ userAgentData: chrome, supportsClone: false })).toBe(false);
  });

  it('keeps the @page margin on Safari and Firefox (no userAgentData)', () => {
    expect(shouldPadPrintSheet({ userAgentData: undefined, supportsClone: true })).toBe(false);
    expect(shouldPadPrintSheet({ userAgentData: null, supportsClone: false })).toBe(false);
  });
});
