'use client';

import { useEffect } from 'react';
import { applyPrintSheetMode } from '@/lib/print/print-sheet';
import type { PrintSettingsCssVars } from '@/lib/print-settings';

/**
 * The print variables that have to reach the ROOT element.
 *
 * `@page` lives outside the normal element tree: it resolves custom
 * properties against the ROOT element (`:root` / `<html>`), NOT against
 * a descendant. So the paper size and the page margin — the two
 * settings that only the print engine can see — are unreachable from
 * the `.printable` wrapper.
 *
 * Mirroring onto the root is REQUIRED, not belt-and-braces. With the
 * vars only on `.printable`, the margin silently fell back to its
 * default for every resume.
 *
 * Measured consequence (2026-10-22, page-count harness):
 *
 *   standard settings   roles×bullets → pages
 *   marginOnly (compact margin, everything else standard)
 *
 * The two columns were IDENTICAL across all 27 measured combinations.
 * Changing the margin did nothing to the printed page count, while
 * line-height and section-spacing (which are consumed by descendant
 * rules and therefore inherited normally) did work. On screen the
 * preview looked like the margin had changed, because `.printable` has
 * `padding: var(--resume-margin)` and that DOES resolve the descendant
 * value. So the setting appeared to work and silently did nothing in
 * print — the worst kind of bug, because the user could see it
 * "working".
 *
 * The fix: declare the same properties on the root element as well.
 * Both places then resolve to the same value, the on-screen paper and
 * the printed page agree, and the margin actually buys space.
 */
export function PrintSettingsVars({ vars }: { vars: PrintSettingsCssVars }) {
  const margin = vars['--resume-margin'];
  const paperSize = vars['--resume-paper-size'];
  const paperWidth = vars['--resume-paper-width'];
  const lineHeight = vars['--resume-line-height'];
  const fontSize = vars['--resume-font-size'];
  const sectionSpacing = vars['--resume-section-spacing'];
  const itemSpacing = vars['--resume-item-spacing'];
  const headingGap = vars['--resume-heading-gap'];
  const entryGap = vars['--resume-entry-gap'];
  const bulletGap = vars['--resume-bullet-gap'];
  const headerGap = vars['--resume-header-gap'];

  // Every print surface mounts this, so it is where the page opts in to
  // printing without the browser's headers and footers (lib/print/print-sheet.ts).
  useEffect(() => {
    applyPrintSheetMode();
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const pairs: Array<[string, string | number | undefined]> = [
      ['--resume-margin', margin],
      ['--resume-paper-size', paperSize],
      ['--resume-paper-width', paperWidth],
      ['--resume-line-height', lineHeight],
      ['--resume-font-size', fontSize],
      ['--resume-section-spacing', sectionSpacing],
      ['--resume-item-spacing', itemSpacing],
      ['--resume-heading-gap', headingGap],
      ['--resume-entry-gap', entryGap],
      ['--resume-bullet-gap', bulletGap],
      ['--resume-header-gap', headerGap]
    ];
    for (const [name, value] of pairs) {
      if (value !== undefined && value !== null) {
        root.style.setProperty(name, String(value));
      }
    }
    return () => {
      // Leave them in place on unmount rather than clearing: a route
      // change that swaps resumes re-renders with new values anyway,
      // and clearing would flash the fallback margin mid-navigation.
    };
  }, [
    margin,
    paperSize,
    paperWidth,
    lineHeight,
    fontSize,
    sectionSpacing,
    itemSpacing,
    headingGap,
    entryGap,
    bulletGap,
    headerGap
  ]);

  return null;
}
