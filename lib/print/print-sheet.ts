/**
 * Keep the browser's own "Headers and footers" (date, page title, URL,
 * page numbers) off the printed resume and cover letter.
 *
 * Chrome only draws those in the @page margin, and leaves them out when
 * the page margin is 0 (developer.chrome.com/blog/print-margins). So on
 * Chromium we print with `@page { margin: 0 }` and put the user's margin
 * back as padding on `.printable`, with `box-decoration-break: clone` so
 * EVERY printed page gets the padding, not just the first and last.
 * Measured in Chromium: identical text positions and page breaks to the
 * @page-margin layout.
 *
 * Gated to Chromium on purpose: Safari cannot clone padding across
 * pages (page 2+ would lose its top margin) and Firefox draws its
 * headers over the content when there is no margin. Those browsers keep
 * the @page margin; the user can untick "Headers and footers" there.
 *
 * CSS: app/globals.css (`html[data-print-sheet='padded']`).
 */
export const PRINT_SHEET_ATTR = 'data-print-sheet';

type Probe = {
  userAgentData?: { brands?: ReadonlyArray<{ brand: string }> } | null;
  supportsClone: boolean;
};

export function shouldPadPrintSheet({ userAgentData, supportsClone }: Probe): boolean {
  if (!supportsClone) return false;
  return Boolean(userAgentData?.brands?.some((b) => /chromium/i.test(b.brand)));
}

/** Browser-only. Safe to call more than once. */
export function applyPrintSheetMode(): void {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') return;
  const supportsClone =
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
      ? CSS.supports('box-decoration-break', 'clone')
      : false;
  const nav = navigator as Navigator & { userAgentData?: Probe['userAgentData'] };
  if (shouldPadPrintSheet({ userAgentData: nav.userAgentData, supportsClone })) {
    document.documentElement.setAttribute(PRINT_SHEET_ATTR, 'padded');
  }
}
