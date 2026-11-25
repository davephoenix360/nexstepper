'use client';

/**
 * The measured ATS issue beside a work bullet.
 *
 * Kept as the bullet-shaped entry point so existing callers and the
 * `bullet-issue-<path>` test id contract stay stable. The implementation
 * lives in `MeasuredIssueAttention` — one component for every leaf, so the
 * bullet path cannot drift from the summary / headline / skills / projects
 * ones.
 */

import type { MeasuredIssue } from '@/lib/scoring/measured-issues';

import { MeasuredIssueAttention } from './measured-issue-attention';

export function BulletAttention({
  path,
  issues
}: {
  path: string;
  issues: readonly MeasuredIssue[];
}) {
  return (
    <MeasuredIssueAttention
      path={path}
      issues={issues}
      testIdPrefix="bullet-issue"
    />
  );
}
