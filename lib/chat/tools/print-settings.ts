import 'server-only';

import { headers } from 'next/headers';
import { auth } from '@/lib/auth';

/**
 * Print-settings tools.
 *
 * ## Why the agent needs these
 *
 * "Make it fit on one page" is one of the most common requests a resume
 * tool gets, and until now the agent could not answer it at all. Page
 * length is driven by the layout knobs — margin, line height, font
 * size, and the spacing between sections and entries — and the agent
 * can now read them, explain them, and change them.
 *
 * This is the "make it fit on one page" lever that is NOT about cutting
 * content. The right order for the agent is:
 *
 *   1. Cut content (finetune down) if there is genuinely too much.
 *   2. Tighten layout (margin / line height / spacing) if the content
 *      is right but the page is too long.
 *
 * Knowing the difference is the whole point of exposing both.
 *
 * ## The values are numbers, not presets
 *
 * The knobs used to be three-way presets. They are now free numbers on
 * a range (see `SETTING_KNOBS` in lib/print-settings.ts), so the agent
 * can set a precise value instead of snapping to the nearest of three.
 *
 * ## Scope
 *
 * These are per-resume (a variant can print differently from its
 * master), which is why they live on the `resumes` row rather than in
 * the resume data envelope.
 */

import {
  DEFAULT_PRINT_SETTINGS,
  NUMERIC_SETTING_KEYS,
  SETTING_KNOBS,
  clampSetting,
  formatSettingValue,
  type NumericSettingKey,
  type PrintSettings
} from '@/lib/print-settings';

/** One human-readable line per setting. */
function describeSettings(settings: PrintSettings): string {
  const lines = [`paper: ${settings.paperSize}`];
  for (const key of NUMERIC_SETTING_KEYS) {
    lines.push(
      `${key}: ${formatSettingValue(key, settings[key])}  (allowed ${SETTING_KNOBS[key].min}–${SETTING_KNOBS[key].max}${SETTING_KNOBS[key].unit})`
    );
  }
  return lines.join('\n');
}

/**
 * Read the current print settings for the attached resume.
 */
export async function executeGetPrintSettings(
  resumeId: string
): Promise<{ ok: true; result: string } | { ok: false; error: string }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return { ok: false, error: 'Not authenticated' };

  const { getResume } = await import('@/lib/db/queries');
  const { coercePrintSettings } = await import('@/lib/print-settings');
  const existing = await getResume(resumeId, session.user.id);
  if (!existing) return { ok: false, error: 'Resume not found or not owned' };

  const settings = coercePrintSettings(existing.resume.printSettings);

  return {
    ok: true,
    result: `Current print settings:\n${describeSettings(settings)}\n\nTightening the margin and the line height saves roughly half an inch of vertical space per page — often the difference between one page and two.`
  };
}

/**
 * Change the print settings for the attached resume.
 *
 * Accepts a partial object: any key you omit keeps its current value.
 * That matters because the agent usually wants to change ONE thing
 * ("make it fit") without silently resetting the user's other choices.
 *
 * Values are clamped into their allowed range, so a model that sends
 * `margin: 4` gets the maximum rather than a rejected call.
 */
export async function executeUpdatePrintSettings(
  resumeId: string,
  args: {
    paperSize?: 'letter' | 'a4';
    margin?: number;
    fontSize?: number;
    lineHeight?: number;
    sectionSpacing?: number;
    itemSpacing?: number;
    headingGap?: number;
    entryGap?: number;
    bulletGap?: number;
    indent?: number;
    headerGap?: number;
  }
): Promise<{ ok: true; result: string } | { ok: false; error: string }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return { ok: false, error: 'Not authenticated' };

  const { getResume, updatePrintSettings } = await import('@/lib/db/queries');
  const { coercePrintSettings } = await import('@/lib/print-settings');
  const { revalidatePath } = await import('next/cache');

  const existing = await getResume(resumeId, session.user.id);
  if (!existing) return { ok: false, error: 'Resume not found or not owned' };

  const current = coercePrintSettings(existing.resume.printSettings);

  // Clamp every numeric argument into its range before it reaches the
  // database, so the stored value is always a legal one.
  const patch: Record<string, unknown> = {};
  if (args.paperSize !== undefined) patch.paperSize = args.paperSize;
  for (const key of NUMERIC_SETTING_KEYS) {
    const value = args[key as NumericSettingKey];
    if (value === undefined) continue;
    patch[key] = clampSetting(key, value);
  }

  const next = coercePrintSettings({ ...current, ...patch });

  const changed = (Object.keys(next) as Array<keyof typeof next>).filter(
    (k) => next[k] !== current[k]
  );
  if (changed.length === 0) {
    return {
      ok: true,
      result: `No change — the settings were already:\n${describeSettings(current)}`
    };
  }

  const saved = await updatePrintSettings(resumeId, session.user.id, next);
  if (!saved) return { ok: false, error: 'Could not update print settings' };

  revalidatePath(`/dashboard/resumes/${resumeId}`);

  return {
    ok: true,
    result: `Updated print settings (${changed.join(', ')}):\n${describeSettings(saved)}\n\nTell the user the change may need a moment to appear in the preview.`
  };
}
