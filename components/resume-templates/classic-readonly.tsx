/**
 * Read-only Classic — the landing page's sample resume renders this.
 * Kept as a named export so existing imports keep working; it is the
 * shared document layout with Classic's style.
 */

import type { ResumeData } from '@/lib/resume-schema';

import { ClassicTemplate } from './classic';

export function ClassicReadOnly({ data }: { data: ResumeData }) {
  return <ClassicTemplate data={data} editable={false} />;
}
