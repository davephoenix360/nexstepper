'use client';

/**
 * The Executive template.
 *
 * A row in the shared style table (`lib/export/template-styles.ts`)
 * rendered by the one document layout every template uses
 * (`./document-template.tsx`). The editor, the PDF, the share link and
 * the Word export all read the same row, so they look the same.
 */

import type { ResumeData } from '@/lib/resume-schema';
import { EXPORT_STYLES } from '@/lib/export/template-styles';

import { DocumentTemplate } from './document-template';
import { EXECUTIVE_TEMPLATE_META } from './meta';

export function ExecutiveTemplate({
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
      style={EXPORT_STYLES.executive}
      meta={EXECUTIVE_TEMPLATE_META}
    />
  );
}
