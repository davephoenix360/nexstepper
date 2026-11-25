import type { BulletIssue } from '@/lib/scoring/bullet-issues';
import { bulletIssueToMeasured } from '@/lib/scoring/measured-issues';

import {
  buildMeasuredIssuePrompt,
  MEASURED_ISSUE_PROMPT_LIMIT
} from './measured-issue-prompt';

/** The chat POST route rejects messages longer than this. */
export const BULLET_IMPROVEMENT_PROMPT_LIMIT = MEASURED_ISSUE_PROMPT_LIMIT;

/**
 * Compatibility wrapper around the one prompt builder.
 *
 * Every measured leaf now shares a single prompt contract, so the bullet
 * handoff cannot drift from the summary / headline / skills / projects ones.
 */
export function buildBulletImprovementPrompt(issue: BulletIssue): string {
  return buildMeasuredIssuePrompt(bulletIssueToMeasured(issue));
}
