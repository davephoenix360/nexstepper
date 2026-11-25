/**
 * The small measurements shared by the scorecard's advice and the editor's
 * inline issues.
 *
 * `DynamicTips` are rendered React nodes — they cannot be parsed back into
 * a reliable target list. Both surfaces therefore read these pure helpers:
 * if an inline icon says "your summary is missing these title words", the
 * tooltip beside the score quotes the same words from the same function.
 *
 * Pure / sync / no IO. Nothing here imports React, the database, or an AI
 * client.
 */

import type { JobPosting, ResumeData } from '@/lib/resume-schema';

import { criterionRows, type CriterionName } from './criteria';
import { STOP_WORDS } from './dictionaries';
import type { ScoreBreakdown } from './score';

/** Thresholds below which a measured leaf becomes an actionable issue. */
export const ISSUE_THRESHOLDS = {
  tailoring: 80,
  roleFit: 70,
  uniqueValue: 100
} as const;

/**
 * Criteria that may never produce an inline issue in this phase.
 *
 * This is deliberate, not incidental: Soft Skills and ATS Similarity are
 * resume-wide signals with no honest leaf, Format/Length are not fixable by
 * one surgical edit, and Seniority Fit is an elapsed-time measurement. The
 * three criteria that can return the engine's neutral 50 are additionally
 * gated by `criterionRows()`.
 */
const INLINE_EXCLUDED_CRITERIA: ReadonlySet<CriterionName> = new Set([
  'Soft Skills',
  'ATS Similarity',
  'Section Completeness',
  'Optimal Length',
  'Seniority Fit'
]);

/** True when the score contains a genuine measurement for this criterion. */
export function isMeasuredCriterion(
  breakdown: ScoreBreakdown,
  criterion: CriterionName
): boolean {
  if (INLINE_EXCLUDED_CRITERIA.has(criterion)) return false;
  const row = criterionRows(breakdown).find((candidate) => candidate.criterion === criterion);
  return row?.measurement === 'measured';
}

/** Cheap tokenization shared with the existing tip copy. */
export function tokenizeLight(text: string): string[] {
  return text
    .toLowerCase()
    .split(/\W+/)
    .filter((token) => token.length >= 2);
}

/** The JD title's meaningful vocabulary, in first-appearance order. */
export function titleTokens(title: string): string[] {
  return Array.from(new Set(tokenizeLight(title))).filter(
    (token) => !STOP_WORDS.has(token)
  );
}

/**
 * Title words absent from the summary, lowercased and de-duplicated.
 *
 * An empty list means there is no evidence of a tailoring problem, whatever
 * the score says — so neither the tip nor the icon fires.
 */
export function missingTitleKeywords(title: string, summary: string): string[] {
  const haystack = summary.toLowerCase();
  return titleTokens(title).filter((token) => !haystack.includes(token));
}

export type TailoringIssueMetrics = {
  jdTitle: string;
  missingKeywords: string[];
  score: number;
};

/** Measured Tailoring inputs, or `null` when no honest leaf issue exists. */
export function tailoringIssueMetrics(
  breakdown: ScoreBreakdown,
  resume: ResumeData,
  job: JobPosting | null
): TailoringIssueMetrics | null {
  if (!isMeasuredCriterion(breakdown, 'Tailoring')) return null;
  const jdTitle = job?.title?.trim() ?? '';
  const summary = resume.sections.basics.summary?.trim() ?? '';
  if (!jdTitle || !summary) return null;

  const missingKeywords = missingTitleKeywords(jdTitle, summary);
  if (missingKeywords.length === 0) return null;

  return {
    jdTitle,
    missingKeywords,
    score: breakdown.criteriaScores.Tailoring
  };
}

/**
 * The exact title Role Fit compares against in production.
 *
 * `job.title` is empty for JDs attached through the product, while
 * `job.roleFamily` is populated by the intent extractor. The async scorer
 * uses `title || roleFamily`; advice and inline icons must name that same
 * target or they will point at a title the measurement never saw.
 *
 * Tailoring deliberately does NOT use this helper — its criterion reads
 * `job.title` only.
 */
export function roleFitTargetTitle(job: JobPosting | null): string {
  return job?.title?.trim() || job?.roleFamily?.trim() || '';
}

export type RoleFitIssueMetrics = {
  targetTitle: string;
  currentHeadline: string;
  score: number;
};

/** Measured Role Fit inputs, or `null` when no honest leaf issue exists. */
export function roleFitIssueMetrics(
  breakdown: ScoreBreakdown,
  resume: ResumeData,
  job: JobPosting | null
): RoleFitIssueMetrics | null {
  if (!isMeasuredCriterion(breakdown, 'Role Fit')) return null;
  const targetTitle = roleFitTargetTitle(job);
  const currentHeadline = resume.sections.basics.label?.trim() ?? '';
  if (!targetTitle || !currentHeadline) return null;

  return {
    targetTitle,
    currentHeadline,
    score: breakdown.criteriaScores['Role Fit']
  };
}

export type SkillIssueSource = 'jev' | 'intent';

export type SkillIssueMetrics = {
  source: SkillIssueSource;
  missing: string[];
};

function normalizedMiss(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Eligibility requirements resolved by the scorer, in their original JD
 * wording. A miss that names one of these is a gate (a degree, a clearance,
 * a certification used as a gate), not a skill the candidate can add.
 */
function eligibilityTexts(breakdown: ScoreBreakdown): string[] {
  const texts: string[] = [];
  for (const note of breakdown.eligibility ?? []) {
    texts.push(note.requirement.text);
  }
  for (const requirement of breakdown.intentCoverageBreakdown?.eligibility ?? []) {
    texts.push(requirement.text);
  }
  return texts.map(normalizedMiss).filter(Boolean);
}

function withoutEligibilityGates(
  missing: readonly string[],
  breakdown: ScoreBreakdown
): string[] {
  const gates = eligibilityTexts(breakdown);
  return Array.from(
    new Map(
      missing
        .filter((item) => typeof item === 'string' && item.trim().length > 0)
        .map((item) => [normalizedMiss(item), item.trim()] as const)
        // A gap that is a gate must not become a skill issue. Match both
        // directions so a short gate label ("AWS certification") still
        // excludes a longer Jev line naming it.
        .filter(([key]) => !gates.some((gate) => gate.includes(key) || key.includes(gate)))
    ).values()
  );
}

/**
 * Concrete skill misses from the measurement that actually ran.
 *
 * Jev wins when its evaluation is present — even when its miss list is
 * empty, because falling back to the literal matcher would contradict the
 * score. Only an entirely Jev-free snapshot uses v2 intent misses, and a
 * fallback Intent Coverage reading is never evidence.
 */
export function skillIssueMetrics(breakdown: ScoreBreakdown): SkillIssueMetrics | null {
  if (breakdown.jevRequirements) {
    const missing = withoutEligibilityGates(
      breakdown.jevRequirements.missing,
      breakdown
    );
    return missing.length > 0 ? { source: 'jev', missing } : null;
  }

  const intent = breakdown.intentCoverageBreakdown;
  if (!intent || intent.fallback || !isMeasuredCriterion(breakdown, 'Intent Coverage')) {
    return null;
  }
  const missing = withoutEligibilityGates(
    [...intent.missed.mustHave, ...intent.missed.niceToHave],
    breakdown
  );
  return missing.length > 0 ? { source: 'intent', missing } : null;
}

/**
 * The Unique Value criterion is binary: one substantive project, award or
 * publication satisfies it. This predicate mirrors the engine's own test
 * (`lib/scoring/dimensions/alignment.ts > calcUniqueValue`) exactly.
 */
export function hasSubstantiveUniqueValue(resume: ResumeData): boolean {
  const hasText = (value: string | undefined): boolean =>
    typeof value === 'string' && value.trim().length > 0;

  return (
    (resume.sections.projects ?? []).some(
      (project) =>
        hasText(project.name) ||
        hasText(project.description) ||
        (project.highlights ?? []).some((highlight) => hasText(highlight))
    ) ||
    (resume.sections.awards ?? []).some(
      (award) => hasText(award.title) || hasText(award.summary)
    ) ||
    (resume.sections.publications ?? []).some(
      (publication) => hasText(publication.name) || hasText(publication.summary)
    )
  );
}

/**
 * Serialized freshness value for an array-valued leaf. The snapshot stores
 * the same string, so a locally added skill or project hides its icon until
 * a fresh score arrives.
 */
export function serializeLeafArray(value: readonly unknown[]): string {
  return JSON.stringify(value ?? []);
}
