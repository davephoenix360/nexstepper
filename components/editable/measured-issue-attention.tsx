'use client';

/**
 * The editor-only attention icon for a measured ATS issue.
 *
 * The icon is a sibling of the editable leaf (never a child, so text
 readers do not pick up its label), carries `no-print`, and is never
 * rendered by any read-only template path.
 *
 * Clicking it sends one request straight to Scout through the normal chat
 * pipeline. There is no intermediate AI modal and no second endpoint.
 */

import * as React from 'react';
import { AlertCircle } from 'lucide-react';

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from '@/components/ui/tooltip';
import { useChatHandoff } from '@/components/chat/chat-handoff-provider';
import { buildMeasuredIssuePrompt } from '@/lib/chat/measured-issue-prompt';
import type { MeasuredIssue } from '@/lib/scoring/measured-issues';

export function MeasuredIssueAttention({
  path,
  issues,
  freshnessValue,
  testIdPrefix = 'leaf-issue'
}: {
  path: string;
  issues: readonly MeasuredIssue[];
  /**
   * Live RHF value serialized the same way the resolver stored
   * `currentText`. When it differs, the persisted measurement is stale
   * and the icon must disappear until a fresh score arrives.
   */
  freshnessValue?: string;
  testIdPrefix?: string;
}) {
  const { askScout } = useChatHandoff();

  // `buildMeasuredIssues()` groups by path, so this component always has at
  // least one issue. The first carries the exact targeting coordinates; when
  // two criteria flag one leaf, the tooltip explains both.
  const firstIssue = issues[0];
  if (!firstIssue) return null;

  if (
    freshnessValue !== undefined &&
    freshnessValue !== firstIssue.currentText
  ) {
    return null;
  }

  const label = issues.map((issue) => issue.dimensionLabel).join(' + ');
  const leafNoun = firstIssue.kind === 'bullet' ? 'bullet' : 'section';

  function handleClick(event: React.MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    askScout({
      prompt: buildMeasuredIssuePrompt(firstIssue!),
      label: `Improve this ${label} issue`,
      targetPath: path
    });
  }

  return (
    <Tooltip delayDuration={0}>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={handleClick}
          onMouseDown={(event) => event.preventDefault()}
          aria-label={`ATS issue with ${label}: ${firstIssue.reason} Ask Scout to improve this.`}
          data-testid={`${testIdPrefix}-${path}`}
          className="no-print mr-1 inline-flex size-4 shrink-0 translate-y-[1px] items-center justify-center rounded-full text-amber-600 transition-colors hover:bg-amber-100 hover:text-amber-800 focus:outline-none focus:ring-1 focus:ring-amber-500 dark:text-amber-400 dark:hover:bg-amber-950"
        >
          <AlertCircle className="size-3.5" aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="no-print max-w-xs space-y-1 text-left">
        <p className="font-semibold">ATS issue on this {leafNoun}</p>
        {issues.map((issue) => (
          <p key={`${issue.criterion}-${issue.kind}`}>
            <span className="font-medium">{issue.dimensionLabel}:</span>{' '}
            {issue.reason} {issue.fix}
          </p>
        ))}
        <p className="opacity-80">Click to ask Scout to improve it.</p>
      </TooltipContent>
    </Tooltip>
  );
}
