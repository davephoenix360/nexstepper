'use client';

import {
  useState,
  useTransition,
  useEffect,
  useRef,
  useCallback
} from 'react';
import { Sliders, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger
} from '@/components/ui/popover';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';

import {
  DEFAULT_PRINT_SETTINGS,
  TIGHT_PRINT_SETTINGS,
  PAPER_SIZES,
  PAPER_SIZE_VALUES,
  SETTING_KNOBS,
  NUMERIC_SETTING_KEYS,
  clampSetting,
  formatSettingValue,
  printSettingsToCssVars,
  type NumericSettingKey,
  type PaperSize,
  type PrintSettings
} from '@/lib/print-settings';

import { updatePrintSettingsAction } from '../actions';

/**
 * Toolbar button + popover for the per-resume print settings.
 *
 * Nine free numeric controls plus the paper size. See
 * lib/print-settings.ts for the rationale and the legacy-preset
 * coercion.
 */
export function PrintSettingsButton({
  resumeId,
  initialSettings,
  onChange
}: {
  resumeId: string;
  initialSettings?: PrintSettings;
  onChange?: (settings: PrintSettings) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [settings, setSettings] = useState<PrintSettings>(
    initialSettings ?? DEFAULT_PRINT_SETTINGS
  );
  const [error, setError] = useState<string | null>(null);

  // The server round-trip is debounced: a slider fires a change event
  // per pixel of travel, and persisting each one would be a write per
  // frame. The local state updates instantly so the document follows
  // the pointer; only the last value of a gesture is persisted.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);

  useEffect(() => {
    if (initialSettings) setSettings(initialSettings);
  }, [initialSettings]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const persist = useCallback(
    (next: PrintSettings) => {
      dirty.current = false;
      startTransition(async () => {
        const result = await updatePrintSettingsAction({
          resumeId,
          settings: next
        });
        if (!result.ok) {
          const fallback = initialSettings ?? DEFAULT_PRINT_SETTINGS;
          setSettings(fallback);
          onChange?.(fallback);
          setError(result.error);
        }
      });
    },
    [resumeId, initialSettings, onChange]
  );

  function update<K extends keyof PrintSettings>(
    key: K,
    value: PrintSettings[K]
  ): void {
    const next = { ...settings, [key]: value };
    setSettings(next);
    onChange?.(next);
    setError(null);
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => persist(next), 350);
  }

  function updateNumber(key: NumericSettingKey, value: number): void {
    update(key, clampSetting(key, value) as PrintSettings[NumericSettingKey]);
  }

  function applyAll(next: PrintSettings): void {
    setSettings(next);
    onChange?.(next);
    setError(null);
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => persist(next), 350);
  }

  const groups: Array<{
    title: string;
    keys: NumericSettingKey[];
  }> = [
    { title: 'Type', keys: ['fontSize', 'lineHeight'] },
    {
      title: 'Spacing',
      keys: [
        'sectionSpacing',
        'itemSpacing',
        'headingGap',
        'entryGap',
        'bulletGap',
        'indent',
        'headerGap'
      ]
    }
  ];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label="Print page settings"
          data-testid="print-settings-button"
          data-pending={pending ? 'true' : 'false'}
        >
          {pending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sliders className="h-4 w-4" />
          )}
          Page settings
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-88 p-0"
        data-testid="print-settings-popover"
      >
        <div className="border-b px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Page settings</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Applies to this resume only. Variants can differ from
                their master.
              </p>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-7 flex-1 text-xs"
              data-testid="print-settings-tight"
              onClick={() => applyAll(TIGHT_PRINT_SETTINGS)}
            >
              Tight
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-7 flex-1 text-xs"
              data-testid="print-settings-reset"
              onClick={() => applyAll(DEFAULT_PRINT_SETTINGS)}
            >
              Reset
            </Button>
          </div>
        </div>

        <div className="max-h-[60vh] space-y-4 overflow-y-auto px-4 py-4">
          {/* ── Page ── */}
          <Group title="Page">
            <NumberControl
              id="print-margin"
              settingKey="margin"
              value={settings.margin}
              onChange={(v) => updateNumber('margin', v)}
            />
            <div className="space-y-1.5">
              <Label
                htmlFor="print-paper-size"
                className="text-xs font-medium text-foreground"
              >
                Paper size
              </Label>
              <Select
                value={settings.paperSize}
                onValueChange={(v) => update('paperSize', v as PaperSize)}
              >
                <SelectTrigger
                  id="print-paper-size"
                  data-testid="print-paper-size-select"
                  className="h-8"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAPER_SIZES.map((size) => (
                    <SelectItem key={size} value={size}>
                      {PAPER_SIZE_VALUES[size].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground/80">
                The printed page box. A4 is narrower and taller than
                Letter, so text wraps differently.
              </p>
            </div>
          </Group>

          {/* ── Type and spacing ── */}
          {groups.map((group) => (
            <Group key={group.title} title={group.title}>
              {group.keys.map((key) => (
                <NumberControl
                  key={key}
                  id={`print-${key}`}
                  settingKey={key}
                  value={settings[key]}
                  onChange={(v) => updateNumber(key, v)}
                />
              ))}
            </Group>
          ))}
        </div>

        <div
          className="border-t bg-muted/30 px-4 py-3"
          aria-hidden
          data-testid="print-settings-preview"
          style={printSettingsToCssVars(settings)}
        >
          <p className="text-foreground/80 truncate">
            Aa · Sample preview line
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="border-t bg-destructive/5 px-4 py-2 text-xs text-destructive"
            data-testid="print-settings-error"
          >
            {error}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function Group({
  title,
  children
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
      </p>
      {children}
    </div>
  );
}

/**
 * One numeric knob: a slider and a typed value, kept in sync.
 *
 * The typed field keeps its own string while focused, so a half-typed
 * "0." is not clobbered by the clamped value underneath it.
 */
function NumberControl({
  id,
  settingKey,
  value,
  onChange
}: {
  id: string;
  settingKey: NumericSettingKey;
  value: number;
  onChange: (value: number) => void;
}) {
  const knob = SETTING_KNOBS[settingKey];
  const [text, setText] = useState(() => String(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(String(value));
  }, [value]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label
          htmlFor={id}
          className="text-xs font-medium text-foreground"
          title={knob.help}
        >
          {knob.label}
        </Label>
        <div className="flex items-center gap-1">
          <input
            id={id}
            type="number"
            inputMode="decimal"
            min={knob.min}
            max={knob.max}
            step={knob.step}
            value={text}
            data-testid={`print-${settingKey}-input`}
            onFocus={() => {
              focused.current = true;
            }}
            onBlur={() => {
              focused.current = false;
              setText(String(value));
            }}
            onChange={(e) => {
              const raw = e.target.value;
              setText(raw);
              if (raw === '') return;
              const parsed = Number(raw);
              if (Number.isFinite(parsed)) onChange(parsed);
            }}
            className="h-6 w-16 rounded border border-input bg-background px-1.5 text-right text-xs tabular-nums focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <span className="w-6 text-[11px] text-muted-foreground/80">
            {knob.unit}
          </span>
        </div>
      </div>
      <input
        type="range"
        aria-label={knob.label}
        min={knob.min}
        max={knob.max}
        step={knob.step}
        value={value}
        data-testid={`print-${settingKey}-slider`}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted accent-primary"
      />
    </div>
  );
}

/** The knob order, re-exported for tests that assert the control set. */
export const PRINT_SETTING_CONTROL_KEYS = NUMERIC_SETTING_KEYS;
