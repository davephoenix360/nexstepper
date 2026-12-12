/**
 * How a stored resume date reads on the page.
 *
 * The date fields are free text: a candidate types "May 2022" or "2022",
 * and the resume parser stores ISO ("2022-05-01"). The page should show
 * what a person would write, so ISO is turned into "May 2022" and
 * everything else is shown exactly as typed.
 *
 * ONE function, used by the editor's idle display, the read-only /
 * printed render and the Word / text exports — so a date reads the same
 * on screen, on paper and in the downloaded file.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatResumeDate(value: string | undefined | null): string {
  const v = (value ?? '').trim();
  if (!v) return '';
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(v);
  if (m) {
    const month = Number(m[2]);
    if (month >= 1 && month <= 12) return `${MONTHS[month - 1]} ${m[1]}`;
  }
  return v;
}

/** "May 2022 – Present", "2019 – 2022", or the end alone. Empty when neither is set. */
export function formatResumeDateRange(start?: string, end?: string): string {
  const s = formatResumeDate(start);
  const e = formatResumeDate(end);
  if (!s && !e) return '';
  if (!s) return e;
  return `${s} – ${e || 'Present'}`;
}
