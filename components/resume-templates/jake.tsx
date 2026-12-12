'use client';

/**
 * The Jake template.
 *
 * A row in the shared style table (`lib/export/template-styles.ts`)
 * rendered by the one document layout every template uses
 * (`./document-template.tsx`). The editor, the PDF, the share link and
 * the Word export all read the same row, so they look the same.
 */

import type { ResumeData } from '@/lib/resume-schema';
import { EXPORT_STYLES } from '@/lib/export/template-styles';

import { DocumentTemplate } from './document-template';
import { JAKE_TEMPLATE_META } from './meta';

export function JakeTemplate({
  data,
  editable = false
}: {
  data: ResumeData;
  editable?: boolean;
}) {
  return (
    <DocumentTemplate
      data={data}
      editable={editable}
      style={EXPORT_STYLES.jake}
      meta={JAKE_TEMPLATE_META}
    />
  );
}

/** Read-only alias (preview / share link / print). */
export function JakeReadOnly({ data }: { data: ResumeData }) {
  return <JakeTemplate data={data} editable={false} />;
}
