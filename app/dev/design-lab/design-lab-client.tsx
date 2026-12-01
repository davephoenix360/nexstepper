'use client';

/**
 * Client island for the Design Lab at /dev/design-lab.
 *
 * The route's page is a server component that reads `searchParams`
 * and passes the initial `printSettings` down here. The page is
 * server because (a) `searchParams` is a server-component prop and
 * (b) `metadata` exports (noindex) are server-only. This island
 * owns the live state, the print-settings panel, and the template
 * rendering — everything that needs to be interactive or hooks
 * into the template registry.
 *
 * The template components in the registry are 'use client', so they
 * can only be instantiated from a client tree. Splitting the page
 * this way lets the server handle the static parts (chrome,
 * metadata, noindex) and the client handle the interactive parts
 * without any server-to-client function-prop errors.
 */

import { useState } from 'react';

import { listTemplates } from '@/components/resume-templates';
import { gallerySampleResumeData } from '@/lib/resume-schema/sample';
import {
  DEFAULT_PRINT_SETTINGS,
  SETTING_KNOBS,
  NUMERIC_SETTING_KEYS,
  clampSetting,
  coercePrintSettings,
  formatSettingValue,
  printSettingsToCssVars,
  type NumericSettingKey,
  type PrintSettings
} from '@/lib/print-settings';

const TEMPLATES = listTemplates();

export function DesignLabClient({
  initialSettings
}: {
  /**
   * Coerced print settings parsed from the URL by the server
   * component. The server is the source of truth on first paint so
   * the initial render already reflects ?margin=compact&... without
   * a flash of defaults — `useSearchParams()` in a client
   * component alone is brittle on the SSR boundary.
   */
  initialSettings: PrintSettings;
}) {
  const [settings, setSettings] = useState<PrintSettings>(initialSettings);

  function update<K extends keyof PrintSettings>(
    key: K,
    value: PrintSettings[K]
  ): void {
    const next = { ...settings, [key]: value };
    setSettings(next);
    writeToUrl(next);
  }

  // The same wrapper shape the editor + preview use — keeping them
  // aligned means a visual change here proves it'll look the same in
  // the real product. The four `--resume-*` vars are consumed by
  // both the on-screen `:where(.printable)` rules and the printed
  // `@page { margin }` rule.
  const cssVars = printSettingsToCssVars(settings);

  return (
    <>
      <PrintSettingsPanel
        settings={settings}
        onUpdate={update}
        onReset={() => {
          setSettings(DEFAULT_PRINT_SETTINGS);
          writeToUrl(DEFAULT_PRINT_SETTINGS);
        }}
      />

      <div
        className="mx-auto max-w-[var(--resume-paper-width)] printable"
        style={cssVars}
        data-testid="design-lab-printable"
      >
        {TEMPLATES.map((t) => {
          const Component = t.Component;
          const ts = t.meta;
          return (
            <section
              key={ts.id}
              id={`tpl-${ts.id}`}
              className="scroll-mt-20"
            >
              <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-zinc-300 pb-2">
                <h2 className="text-lg font-semibold text-zinc-900">
                  {ts.name}
                  <span className="ml-2 text-xs font-normal text-zinc-500">
                    v{ts.version} · {ts.tier}
                  </span>
                </h2>
                <span className="text-[11px] text-zinc-500">
                  {/* The ACTUAL paper the document is being rendered at,
                      not the template's designed-for size — the user can
                      now choose A4, and a badge that still said "letter"
                      would be describing a page that is not on screen. */}
                  {ts.atsSafe ? 'ATS-safe' : 'visual only'} · {settings.paperSize}
                  {ts.pageSize !== settings.paperSize
                    ? ` (template designed for ${ts.pageSize})`
                    : ''}{' '}
                  · accent {ts.accent}
                </span>
              </header>
              <div className="rounded bg-white shadow-lg ring-1 ring-zinc-200/60 print:max-w-none print:shadow-none print:ring-0">
                <Component
                  data={gallerySampleResumeData}
                  editable={false}
                />
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}

/* -------------------------------------------------------------------------- */

function PrintSettingsPanel({
  settings,
  onUpdate,
  onReset
}: {
  settings: PrintSettings;
  onUpdate: <K extends keyof PrintSettings>(
    key: K,
    value: PrintSettings[K]
  ) => void;
  onReset: () => void;
}) {
  return (
    <section
      className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 rounded-lg border border-zinc-200 bg-white px-4 py-3 shadow-sm print:hidden"
      data-testid="design-lab-print-settings"
    >
      <div className="flex items-baseline gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Print settings
        </span>
        <button
          type="button"
          onClick={onReset}
          className="text-[11px] text-zinc-500 underline hover:text-zinc-700"
        >
          Reset
        </button>
      </div>
      <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-4">
        {NUMERIC_SETTING_KEYS.map((key) => (
          <PanelNumber
            key={key}
            settingKey={key}
            testId={`lab-${key}`}
            value={settings[key]}
            onChange={(v) => onUpdate(key, v)}
          />
        ))}
      </div>
    </section>
  );
}

function PanelNumber({
  settingKey,
  testId,
  value,
  onChange
}: {
  settingKey: NumericSettingKey;
  testId: string;
  value: number;
  onChange: (v: number) => void;
}) {
  const knob = SETTING_KNOBS[settingKey];
  return (
    <label className="flex flex-col gap-1 text-[11px] text-zinc-600">
      <span className="font-medium text-zinc-700">{knob.label}</span>
      <span className="flex items-center gap-1">
        <input
          type="range"
          data-testid={testId}
          min={knob.min}
          max={knob.max}
          step={knob.step}
          value={value}
          onChange={(e) =>
            onChange(clampSetting(settingKey, Number(e.target.value)))
          }
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-zinc-200 accent-indigo-600"
        />
        <span className="w-14 shrink-0 text-right tabular-nums text-zinc-500">
          {formatSettingValue(settingKey, value)}
        </span>
      </span>
    </label>
  );
}

/* -------------------------------------------------------------------------- */
/* URL writes — keep the panel shareable and the back button useful.         */
/* -------------------------------------------------------------------------- */

const URL_KEYS: Array<keyof PrintSettings> = [
  'paperSize',
  'margin',
  'lineHeight',
  'fontSize',
  'sectionSpacing',
  'itemSpacing',
  'headingGap',
  'entryGap',
  'bulletGap',
  'indent',
  'headerGap'
];

// We write to the URL with `window.history.replaceState` rather than
// `router.replace` because the latter triggers a route re-render —
// expensive and unnecessary for a value the page is already rendering.
function writeToUrl(settings: PrintSettings): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  for (const key of URL_KEYS) {
    url.searchParams.set(key, String(settings[key]));
  }
  window.history.replaceState(null, '', url.toString());
}