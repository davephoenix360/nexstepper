/**
 * TemplateThumbnail — a stylized SVG schematic of each template's
 * layout, rendered inside the gallery card.
 *
 * Why SVG schematics (not real template renders)
 *   We considered rendering the actual `<Template.Component>` at small
 *   scale with a CSS transform. Pros: 100% fidelity. Cons: 5 templates
 *   × full DOM trees = heavy first paint, layout thrash when the user
 *   scrolls, plus the templates use `@page` print CSS that fights the
 *   constrained card width.
 *
 *   SVG schematics capture each template's *visual DNA* — accent color,
 *   serif vs sans-serif, hairline vs bold, left vs right header — at
 *   a fraction of the cost. The "Preview" CTA still opens a real-render
 *   modal for users who want the actual layout.
 *
 * Since the Dec 2026 redesign every template is the same Word-like
 * document with a different style row (lib/export/template-styles.ts),
 * so ONE schematic is drawn from that row: header alignment, name
 * weight, header rule, heading colour / caps / rule. A thumbnail can no
 * longer drift from the real template.
 *
 * The thumbnails share a 320×192 viewBox so the cards' thumbnail areas
 * stay the same aspect ratio (5:3) regardless of which template is
 * rendered — the cards stay aligned.
 *
 * Why inline SVGs (not a sprite)
 *   Each template has unique geometry. A shared sprite would mean
 *   either over-fetching (load all 5 SVGs to render 1) or runtime
 *   branching. Inlining the small (≈1KB each) SVG keeps the SSR
 *   markup self-contained and matches the project's existing
 *   pattern (icons in lucide-react are also inlined).
 */

import * as React from 'react';

import { EXPORT_STYLES, type ExportStyle } from '@/lib/export/template-styles';

import type { TemplateMeta } from './types';

interface TemplateThumbnailProps {
  templateId: string;
  /** Accent palette token from the template meta. */
  accent: TemplateMeta['accent'];
  className?: string;
}

const INK = '#0f172a'; // slate-900 — body text
const INK_MUTED = '#64748b'; // slate-500 — secondary text
const RULE = '#e4e4e7'; // zinc-200 — hairlines
const PAPER = '#ffffff';

export function TemplateThumbnail({
  templateId,
  accent,
  className
}: TemplateThumbnailProps) {
  void accent; // the style table carries each template's accent colour
  const style = EXPORT_STYLES[templateId];
  if (!style) {
    // Unknown template — render a neutral page outline so the card
    // doesn't crash. The Preview modal still handles the real render.
    return <GenericThumbnail className={className} />;
  }
  return <DocumentThumbnail className={className} style={style} />;
}

/* --------------------------------------------------------------------- *
 * Shared chrome
 * --------------------------------------------------------------------- */

/** Background "paper" with subtle drop-shadow + thin border. */
function PaperFrame({
  children,
  className
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 320 192"
      xmlns="http://www.w3.org/2000/svg"
      // preserveAspectRatio="xMidYMid meet" keeps the thumbnail
      // centered if the consumer's box has a non-5:3 aspect ratio.
      preserveAspectRatio="xMidYMid meet"
      // role="img" + aria-label so screen readers treat the SVG as
      // a single decorative image instead of walking the geometry.
      role="img"
      aria-hidden="true"
      data-testid="template-thumbnail-svg"
      className={className}
    >
      {/*
        Outer drop-shadow rectangle — gives the "page is hovering
        above the card" affordance. The shadow is baked into the SVG
        so it doesn't depend on Tailwind's shadow utility rendering
        at the right z-index over the card background.
      */}
      <rect
        x="2"
        y="2"
        width="316"
        height="188"
        rx="6"
        fill={PAPER}
        stroke={RULE}
        strokeWidth="1"
      />
      {children}
    </svg>
  );
}

/* --------------------------------------------------------------------- *
 * The document schematic
 * --------------------------------------------------------------------- */

const LEFT = 28;
const RIGHT = 292;
const WIDTH = RIGHT - LEFT;

/** x for a block of width `w` under the template's header alignment. */
function alignX(align: ExportStyle['headerAlign'], w: number): number {
  if (align === 'center') return LEFT + (WIDTH - w) / 2;
  if (align === 'right') return RIGHT - w;
  return LEFT;
}

function DocumentThumbnail({ style, className }: { style: ExportStyle; className?: string }) {
  const h = style.heading;
  const nameW = style.name.smallCaps ? 96 : 88;
  const nameH = style.name.sizeEm > 2.5 ? 11 : 9;
  const headingColor = `#${h.color}`;
  // Small caps / light headings draw thinner than bold caps.
  const headingH = h.bold ? 4.5 : 3.5;
  const headerBottom = 46;
  const sections = [
    { y: headerBottom + 10, titleW: 44, entries: 1 },
    { y: headerBottom + 44, titleW: 58, entries: 2 },
    { y: headerBottom + 96, titleW: 36, entries: 1 }
  ];
  return (
    <PaperFrame className={className}>
      <g>
        <rect x={alignX(style.headerAlign, nameW)} y="14" width={nameW} height={nameH} rx="1" fill={INK} opacity={style.name.bold ? 1 : 0.75} />
        <rect x={alignX(style.headerAlign, 70)} y={16 + nameH} width="70" height="2.5" rx="1" fill={INK} opacity="0.7" />
        <rect x={alignX(style.headerAlign, 190)} y={23 + nameH} width="190" height="2" rx="1" fill={style.contactColor ? `#${style.contactColor}` : INK_MUTED} />
        <rect x={alignX(style.headerAlign, 150)} y={28 + nameH} width="150" height="2" rx="1" fill={style.contactColor ? `#${style.contactColor}` : INK_MUTED} />
      </g>
      {style.headerRule && (
        <line x1={LEFT} y1={headerBottom} x2={RIGHT} y2={headerBottom} stroke={`#${style.headerRule.color}`} strokeWidth={Math.max(0.75, style.headerRule.sizeEighths / 6)} />
      )}
      {sections.map((sec) => (
        <g key={sec.y}>
          <rect x={LEFT} y={sec.y} width={sec.titleW} height={headingH} rx="0.5" fill={headingColor} />
          {h.rule && (
            <line x1={LEFT} y1={sec.y + headingH + 2.5} x2={RIGHT} y2={sec.y + headingH + 2.5} stroke={`#${h.rule.color}`} strokeWidth={Math.max(0.75, h.rule.sizeEighths / 6)} />
          )}
          {Array.from({ length: sec.entries }, (_, e) => {
            const y = sec.y + 11 + e * 18;
            return (
              <g key={e}>
                <rect x={LEFT} y={y} width="96" height="3" rx="1" fill={INK} />
                <rect x={RIGHT - 34} y={y} width="34" height="2.5" rx="1" fill={INK_MUTED} />
                <circle cx={LEFT + 4} cy={y + 7} r="0.9" fill={INK} />
                <rect x={LEFT + 8} y={y + 6} width="200" height="2" rx="1" fill={INK_MUTED} />
                <circle cx={LEFT + 4} cy={y + 12} r="0.9" fill={INK} />
                <rect x={LEFT + 8} y={y + 11} width="160" height="2" rx="1" fill={INK_MUTED} />
              </g>
            );
          })}
        </g>
      ))}
    </PaperFrame>
  );
}

function GenericThumbnail({ className }: { className?: string }) {
  return (
    <PaperFrame className={className}>
      <rect x="48" y="40" width="224" height="3" rx="1" fill={INK_MUTED} />
      <rect x="48" y="60" width="80" height="6" rx="1" fill={INK} />
      <rect x="48" y="74" width="224" height="2" rx="1" fill={INK_MUTED} />
      <rect x="48" y="82" width="180" height="2" rx="1" fill={INK_MUTED} />
      <rect x="48" y="100" width="80" height="6" rx="1" fill={INK} />
      <rect x="48" y="114" width="224" height="2" rx="1" fill={INK_MUTED} />
      <rect x="48" y="122" width="160" height="2" rx="1" fill={INK_MUTED} />
    </PaperFrame>
  );
}
