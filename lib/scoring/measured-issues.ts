/**
 * One resolver for every measured, editor-addressable ATS issue.
 *
 * The scorecard has advice for twelve sub-criteria, but only a handful can
 * be acted on at one exact leaf. This module turns those measurements into
 * that small set of targets, with dotted react-hook-form paths only. It is
 * pure: no React nodes, no database, no model call.
 *
 * A criterion marked `not-measured` by `criterionRows()` never produces an
 * issue. A neutral 50 is an absence of evidence, not a weakness.
 */

import type { JobPosting, ResumeData } from '@/lib/resume-schema';

import {
  buildBulletIssues,
  normalizeBulletText,
  type BulletIssue
} from './bullet-issues';
import type { CriterionName } from './criteria';
import {
  hasSubstantiveUniqueValue,
  isMeasuredCriterion,
  roleFitIssueMetrics,
  serializeLeafArray,
  skillIssueMetrics,
  tailoringIssueMetrics,
  ISSUE_THRESHOLDS,
  type SkillIssueSource
} from './issue-metrics';
import type { ScoreBreakdown } from './score';

export type MeasuredIssueKind =
  | 'bullet'
  | 'summary'
  | 'headline'
  | 'skills'
  | 'projects';

/** The one already-supported `editResume` operation this issue authorizes. */
export type MeasuredIssueOperation =
  | {
      field: 'replaceWorkHighlight';
      path: string;
      oldText: string;
    }
  | {
      field: 'setBasics';
      basicsKey: 'summary' | 'headline';
    }
  | {
      field: 'addSkills';
      missingKeywords: readonly string[];
    }
  | {
      field: 'addProject';
    };

export type MeasuredIssueContext =
  | {
      kind: 'bullet';
      company?: string;
      role?: string;
      occurrence: number;
    }
  | {
      kind: 'summary';
      jdTitle: string;
      missingTitleTokens: readonly string[];
    }
  | {
      kind: 'headline';
      targetTitle: string;
      currentHeadline: string;
    }
  | {
      kind: 'skills';
      source: SkillIssueSource;
      missing: readonly string[];
    }
  | {
      kind: 'projects';
    };

export type MeasuredIssue = {
  kind: MeasuredIssueKind;
  /** Dotted editor path, e.g. `sections.work.0.positions.0.highlights.0`. */
  path: string;
  criterion: CriterionName;
  dimensionLabel: string;
  reason: string;
  fix: string;
  /** Exact live value used for the icon's freshness check. */
  currentText: string;
  operation: MeasuredIssueOperation;
  context: MeasuredIssueContext;
  /** Bullet-only compatibility fields. */
  company?: string;
  role?: string;
  occurrence?: number;
};

export function bulletIssueToMeasured(issue: BulletIssue): MeasuredIssue {
  return {
    kind: 'bullet',
    path: issue.path,
    criterion: issue.criterion,
    dimensionLabel: issue.dimensionLabel,
    reason: issue.reason,
    fix: issue.fix,
    currentText: issue.currentText,
    operation: {
      field: 'replaceWorkHighlight',
      path: issue.path,
      oldText: normalizeBulletText(issue.currentText)
    },
    context: {
      kind: 'bullet',
      ...(issue.company ? { company: issue.company } : {}),
      ...(issue.role ? { role: issue.role } : {}),
      occurrence: issue.occurrence
    },
    ...(issue.company ? { company: issue.company } : {}),
    ...(issue.role ? { role: issue.role } : {}),
    occurrence: issue.occurrence
  };
}

/**
 * Build every editor-addressable issue from one scored snapshot.
 *
 * Ordering is stable and intentional: bullets, summary, headline, skills,
 * projects. `jevBullets` is positionally aligned with the work bullets, so
 * the bullet resolver keeps doing that walk rather than this module.
 */
export function buildMeasuredIssues(
  breakdown: ScoreBreakdown,
  resume: ResumeData,
  job: JobPosting | null
): MeasuredIssue[] {
  const issues: MeasuredIssue[] = [];

  const bulletIssues = buildBulletIssues(breakdown, resume).filter((issue) =>
    isMeasuredCriterion(breakdown, issue.criterion)
  );
  issues.push(...bulletIssues.map(bulletIssueToMeasured));

  const tailoring = tailoringIssueMetrics(breakdown, resume, job);
  if (
    tailoring &&
    tailoring.score < ISSUE_THRESHOLDS.tailoring
  ) {
    issues.push({
      kind: 'summary',
      path: 'sections.basics.summary',
      criterion: 'Tailoring',
      dimensionLabel: 'Experience match',
      reason:
        `Your summary does not use ${tailoring.missingKeywords.slice(0, 3).join(', ')}` +
        ` from the job title "${tailoring.jdTitle}".`,
      fix:
        'Mirror those title words in the summary where they are true of your experience.',
      currentText: resume.sections.basics.summary ?? '',
      operation: { field: 'setBasics', basicsKey: 'summary' },
      context: {
        kind: 'summary',
        jdTitle: tailoring.jdTitle,
        missingTitleTokens: tailoring.missingKeywords
      }
    });
  }

  const roleFit = roleFitIssueMetrics(breakdown, resume, job);
  if (roleFit && roleFit.score < ISSUE_THRESHOLDS.roleFit) {
    issues.push({
      kind: 'headline',
      path: 'sections.basics.label',
      criterion: 'Role Fit',
      dimensionLabel: 'Role fit',
      reason:
        `The role this posting is for is "${roleFit.targetTitle}", but your headline reads` +
        ` "${roleFit.currentHeadline}".`,
      fix: 'Make the headline name the role you are applying for, if it is true.',
      currentText: resume.sections.basics.label ?? '',
      operation: { field: 'setBasics', basicsKey: 'headline' },
      context: {
        kind: 'headline',
        targetTitle: roleFit.targetTitle,
        currentHeadline: roleFit.currentHeadline
      }
    });
  }

  const skills = skillIssueMetrics(breakdown);
  if (skills) {
    const sourceCopy =
      skills.source === 'jev'
        ? 'Jev measured these requirements as unevidenced'
        : 'the v2 intent extraction marked these as missing';
    issues.push({
      kind: 'skills',
      path: 'sections.skills.0.keywords',
      criterion: skills.source === 'jev' ? 'ATS Keyword Match' : 'Intent Coverage',
      dimensionLabel: skills.source === 'jev' ? 'Keywords' : 'Intent coverage',
      reason: `${sourceCopy}: ${skills.missing.slice(0, 3).join(', ')}.`,
      fix:
        'Add only skills you can evidence. If you do not have one, ask for the missing fact instead of inventing it.',
      // The editor binds this path to the FIRST category's keywords array
      // (`sections.skills.0.keywords`), and FieldLeafAttention watches that
      // same leaf. Serializing all of `sections.skills` here makes the
      // freshness check compare two different shapes, so the icon silently
      // never renders on a real resume. Keep both sides on the one leaf.
      currentText: serializeLeafArray(resume.sections.skills?.[0]?.keywords ?? []),
      operation: {
        field: 'addSkills',
        missingKeywords: skills.missing
      },
      context: {
        kind: 'skills',
        source: skills.source,
        missing: skills.missing
      }
    });
  }

  if (
    isMeasuredCriterion(breakdown, 'Unique Value') &&
    breakdown.criteriaScores['Unique Value'] < ISSUE_THRESHOLDS.uniqueValue &&
    !hasSubstantiveUniqueValue(resume)
  ) {
    issues.push({
      kind: 'projects',
      path: 'sections.projects',
      criterion: 'Unique Value',
      dimensionLabel: 'Experience match',
      reason:
        'The resume has no substantive project, award or publication to show work beyond the job description.',
      fix:
        'Add a named project with what you built and what changed. Ask for details you do not have rather than inventing an outcome.',
      currentText: serializeLeafArray(resume.sections.projects ?? []),
      operation: { field: 'addProject' },
      context: { kind: 'projects' }
    });
  }

  return issues;
}
