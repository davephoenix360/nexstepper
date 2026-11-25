'use client';

/**
 * Publishes every measured, editor-addressable ATS issue to the editor.
 *
 * This is deliberately derived from the `issues` prop on every render.
 * Copying it into `useState` would freeze the markers at mount, so a
 * Recompute or a Scout edit would refresh the scorecard while leaving
 * stale icons beside the leaves — the same class of bug as
 * `useForm({ defaultValues })` being treated as reactive.
 *
 * The provider sits outside `FormProvider`, so it cannot read live RHF
 * values. Freshness is checked by each leaf consumer, which watches its own
 * field and hides the icon when the persisted measurement no longer matches.
 *
 * `BulletIssue[]` is still accepted for existing consumers; it is lifted to
 * `MeasuredIssue` here so there is one payload shape below this boundary.
 */

import * as React from 'react';

import { groupIssuesByPath } from '@/lib/scoring/bullet-issues';
import type { BulletIssue } from '@/lib/scoring/bullet-issues';
import {
  bulletIssueToMeasured,
  type MeasuredIssue
} from '@/lib/scoring/measured-issues';

type VariantIssuesContextValue = {
  issues: readonly MeasuredIssue[];
  issuesByPath: ReadonlyMap<string, readonly MeasuredIssue[]>;
};

export const EMPTY_MEASURED_ISSUES: readonly MeasuredIssue[] = [];
/** Backwards-compatible alias retained for the existing bullet consumers. */
export const EMPTY_BULLET_ISSUES = EMPTY_MEASURED_ISSUES;
const EMPTY_BY_PATH: ReadonlyMap<string, readonly MeasuredIssue[]> = new Map();

const VariantIssuesContext = React.createContext<VariantIssuesContextValue>({
  issues: EMPTY_MEASURED_ISSUES,
  issuesByPath: EMPTY_BY_PATH
});

function lift(issue: BulletIssue | MeasuredIssue): MeasuredIssue {
  return 'kind' in issue ? issue : bulletIssueToMeasured(issue);
}

export function VariantIssuesProvider({
  issues,
  children
}: {
  issues: readonly (BulletIssue | MeasuredIssue)[];
  children: React.ReactNode;
}) {
  const value = React.useMemo<VariantIssuesContextValue>(() => {
    const measured = issues.map(lift);
    return {
      issues: measured,
      issuesByPath: groupIssuesByPath(measured)
    };
  }, [issues]);

  return (
    <VariantIssuesContext.Provider value={value}>
      {children}
    </VariantIssuesContext.Provider>
  );
}

export function useVariantIssues(): VariantIssuesContextValue {
  return React.useContext(VariantIssuesContext);
}

/**
 * Issues for one dotted editor path. Every leaf calls this for its own
 * path; paths that were not measured by the persisted snapshot get the
 * shared empty array, so no icon is rendered without evidence.
 */
export function useMeasuredIssues(path: string): readonly MeasuredIssue[] {
  const { issuesByPath } = useVariantIssues();
  return issuesByPath.get(path) ?? EMPTY_MEASURED_ISSUES;
}

/** Backwards-compatible alias for the work-bullet consumers. */
export function useBulletIssues(path: string): readonly MeasuredIssue[] {
  return useMeasuredIssues(path);
}
