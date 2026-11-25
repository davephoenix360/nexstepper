/**
 * Anti-drift pins for the measured inline ATS issue plane.
 *
 * The failure this file guards against is not a crash. It is two surfaces
 * disagreeing about the same measured weakness: an inline icon pointing at a
 * leaf the editor does not render, a scorecard Tip anchoring somewhere other
 * than the icon, advice naming a skill from a different metric than the one
 * that produced the score, or a successful surgical edit that never triggers
 * a fresh score.
 *
 * These tests deliberately use the real resolver, the real breakdown shape,
 * the real sample resume and a real parsed `JobPosting`. Source assertions are
 * used only where the contract is a wiring decision inside a route/builder
 * that cannot be observed from a pure call.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  editResumeHasMeasuredLeafEdit,
  toolResultSucceeded
} from '@/lib/chat/score-mutation';
import { buildMatchBreakdown } from '@/lib/inline-issue/build-match-breakdown';
import { mapPathToSection } from '@/lib/inline-issue/map-path-to-section';
import type { SubCriterionKey } from '@/lib/inline-issue/types';
import type { ResumeData } from '@/lib/resume-schema';
import {
  jobPostingSchema,
  type JobPosting
} from '@/lib/resume-schema/job-posting';
import { sampleResumeData } from '@/lib/resume-schema/sample';
import {
  buildBulletIssues,
  firstIssueForCriterion
} from '@/lib/scoring/bullet-issues';
import {
  ISSUE_THRESHOLDS,
  missingTitleKeywords,
  roleFitTargetTitle,
  skillIssueMetrics
} from '@/lib/scoring/issue-metrics';
import {
  buildMeasuredIssues,
  type MeasuredIssue
} from '@/lib/scoring/measured-issues';
import type { ScoreBreakdown } from '@/lib/scoring/score';
import { buildDynamicTips } from '@/lib/scoring/tips';

const JOB: JobPosting = jobPostingSchema.parse({
  id: 'job-measured-inline-antidr',
  title: 'Senior Backend Engineer',
  company: 'Northwind',
  description:
    'Senior Backend Engineer. Terraform and Observability experience required.',
  requirements: ['Terraform', 'Observability'],
  keywords: ['Terraform', 'Observability']
});

const RESUME: ResumeData = {
  ...sampleResumeData,
  sections: {
    ...sampleResumeData.sections,
    projects: [],
    awards: [],
    publications: []
  }
};

const BREAKDOWN = {
  overallScore: 58,
  computedInMs: 5,
  dimensionScores: {
    atsMatching: 40,
    structure: 90,
    contentQuality: 45,
    alignment: 35,
    intentCoverage: 60,
    roleFit: 40,
    seniorityFit: 70
  },
  criteriaScores: {
    'ATS Keyword Match': 40,
    'ATS Similarity': 70,
    'Section Completeness': 90,
    'Optimal Length': 90,
    'Accomplishment Focus': 40,
    'Action Verb Usage': 55,
    Tailoring: 45,
    'Unique Value': 0,
    'Soft Skills': 80,
    'Intent Coverage': 60,
    'Role Fit': 40,
    'Seniority Fit': 70
  },
  intentCoverageBreakdown: {
    fallback: false,
    matched: { mustHave: [], niceToHave: [], implicit: [] },
    missed: { mustHave: [], niceToHave: [], implicit: [] }
  },
  roleFit: { similarity: 0.21, fallback: false },
  seniorityFit: { resumeYears: 1, jdYearsMin: 5, gap: -4, fallback: false },
  jevRequirements: {
    requirements: [
      { text: 'Terraform', evidence: 0 },
      { text: 'Observability', evidence: 0 }
    ],
    missing: ['Terraform', 'Observability']
  },
  jevBullets: [{ impact: 1, opening: 1 }]
} as unknown as ScoreBreakdown;

function sourceFile(relativePath: string): string {
  return readFileSync(resolve(process.cwd(), relativePath), 'utf8');
}

function issuedPaths(issues: readonly MeasuredIssue[]): string[] {
  return issues.map((issue) => issue.path);
}

describe('buildMeasuredIssues — emitted paths are editor paths', () => {
  const issues = buildMeasuredIssues(BREAKDOWN, RESUME, JOB);

  it('emits every measured issue kind from real fixtures', () => {
    expect(issuedPaths(issues)).toEqual([
      'sections.work.0.positions.0.highlights.0',
      'sections.work.0.positions.0.highlights.0',
      'sections.basics.summary',
      'sections.basics.label',
      'sections.skills.0.keywords',
      'sections.projects'
    ]);
    expect(new Set(issues.map((issue) => issue.kind))).toEqual(
      new Set(['bullet', 'summary', 'headline', 'skills', 'projects'])
    );
  });

  it('never emits a bracketed JSON-Resume path, and every path resolves', () => {
    expect(issues.length).toBeGreaterThan(0);
    for (const issue of issues) {
      expect(issue.path).toMatch(/^sections\.[A-Za-z0-9_.]+$/);
      expect(issue.path).not.toContain('[');
      expect(
        mapPathToSection(issue.path, issue.criterion as SubCriterionKey)
      ).not.toBeNull();
    }

    const source = sourceFile('lib/scoring/measured-issues.ts');
    expect(source).not.toMatch(/sections\.[A-Za-z]+\[\d+\]/);
  });

  it('stays silent when the snapshot carries no genuine measurement', () => {
    const neutral = {
      ...BREAKDOWN,
      criteriaScores: {},
      intentCoverageBreakdown: {
        ...BREAKDOWN.intentCoverageBreakdown,
        fallback: true
      },
      roleFit: undefined,
      seniorityFit: undefined,
      jevRequirements: undefined,
      jevBullets: undefined
    } as unknown as ScoreBreakdown;

    expect(buildMeasuredIssues(neutral, RESUME, JOB)).toEqual([]);
  });
});

describe('buildMatchBreakdown — one resolver for icon and scroll target', () => {
  const issues = buildMeasuredIssues(BREAKDOWN, RESUME, JOB);
  const rows = buildMatchBreakdown(BREAKDOWN, RESUME, JOB);
  const rowFor = (criterion: SubCriterionKey) =>
    rows.find((row) => row.criterion === criterion);
  const measuredPathFor = (criterion: string) =>
    issues.find((issue) => issue.criterion === criterion)?.path;

  it('anchors the new criteria to paths from buildMeasuredIssues', () => {
    expect(rowFor('Tailoring')?.path).toBe(measuredPathFor('Tailoring'));
    expect(rowFor('Tailoring')?.path).toBe('sections.basics.summary');
    expect(rowFor('Role Fit')?.path).toBe(measuredPathFor('Role Fit'));
    expect(rowFor('Role Fit')?.path).toBe('sections.basics.label');
    expect(rowFor('ATS Keyword Match')?.path).toBe(
      measuredPathFor('ATS Keyword Match')
    );
    expect(rowFor('ATS Keyword Match')?.path).toBe('sections.skills.0.keywords');
  });

  it('keeps Impact on the exact first weak-bullet resolver', () => {
    const weakBulletPath = firstIssueForCriterion(
      buildBulletIssues(BREAKDOWN, RESUME),
      'Accomplishment Focus'
    )?.path;
    expect(weakBulletPath).toBe('sections.work.0.positions.0.highlights.0');
    expect(rowFor('Accomplishment Focus')?.path).toBe(weakBulletPath);
  });

  it('source-pins the measured resolver call and the Impact exception', () => {
    const source = sourceFile('lib/inline-issue/build-match-breakdown.ts');
    expect(source).toContain(
      "import { buildMeasuredIssues } from '@/lib/scoring/measured-issues';"
    );
    expect(source).toContain('buildMeasuredIssues(breakdown, resume, job ?? null)');
    expect(source).toContain('firstIssueForCriterion(');
    expect(source).toContain('criterion === \'Accomplishment Focus\' && weakBulletPath');
    expect(source).toContain('measuredPath ?? defaultPathForCriterion(criterion)');
  });
});

describe('tips and issues read the same metric layer', () => {
  const issues = buildMeasuredIssues(BREAKDOWN, RESUME, JOB);
  const sharedTitleMisses = missingTitleKeywords(
    JOB.title,
    RESUME.sections.basics.summary ?? ''
  );
  const skillMetrics = skillIssueMetrics(BREAKDOWN);

  it('uses the shared tailoring and skill measurements verbatim', () => {
    expect(sharedTitleMisses.length).toBeGreaterThan(0);
    expect(skillMetrics).not.toBeNull();
    if (!skillMetrics) throw new Error('expected a Jev-backed skill issue');

    const summaryIssue = issues.find((issue) => issue.kind === 'summary');
    expect(summaryIssue?.context).toEqual({
      kind: 'summary',
      jdTitle: JOB.title,
      missingTitleTokens: sharedTitleMisses
    });
    expect(summaryIssue?.reason).toContain(sharedTitleMisses[0] ?? '');

    expect(skillMetrics).toEqual({
      source: 'jev',
      missing: ['Terraform', 'Observability']
    });
    const skillIssue = issues.find((issue) => issue.kind === 'skills');
    expect(skillIssue?.context).toEqual({
      kind: 'skills',
      source: skillMetrics.source,
      missing: skillMetrics.missing
    });
    expect(skillIssue?.operation).toEqual({
      field: 'addSkills',
      missingKeywords: skillMetrics.missing
    });
  });

  it('renders the scorecard tips from those same measurements', () => {
    expect(skillMetrics).not.toBeNull();
    if (!skillMetrics) throw new Error('expected a Jev-backed skill issue');

    const tips = buildDynamicTips(BREAKDOWN, RESUME, JOB);
    const summaryTip = renderToStaticMarkup(tips['Tailoring'] as never);
    const keywordTip = renderToStaticMarkup(tips['ATS Keyword Match'] as never);

    for (const token of sharedTitleMisses.slice(0, 3)) {
      expect(summaryTip).toContain(token);
    }
    for (const token of skillMetrics.missing.slice(0, 3)) {
      expect(keywordTip).toContain(token);
    }
  });

  it('names the same role-family target in the icon and the scorecard tip', () => {
    const job = jobPostingSchema.parse({
      ...JOB,
      title: '  ',
      roleFamily: '  Staff Backend Engineer  '
    });
    const target = roleFitTargetTitle(job);
    const headlineIssue = buildMeasuredIssues(BREAKDOWN, RESUME, job).find(
      (issue) => issue.kind === 'headline'
    );
    const tip = renderToStaticMarkup(
      buildDynamicTips(BREAKDOWN, RESUME, job)['Role Fit'] as never
    );

    expect(target).toBe('Staff Backend Engineer');
    expect(headlineIssue?.context).toMatchObject({ targetTitle: target });
    expect(headlineIssue?.reason).toContain(target);
    expect(tip).toContain(target);
  });

  it('source-pins the shared helpers and thresholds on both surfaces', () => {
    const tipsSource = sourceFile('lib/scoring/tips.tsx');
    const issuesSource = sourceFile('lib/scoring/measured-issues.ts');
    const metricsSource = sourceFile('lib/scoring/issue-metrics.ts');

    expect(metricsSource).toContain('export const ISSUE_THRESHOLDS');
    expect(ISSUE_THRESHOLDS).toEqual({
      tailoring: 80,
      roleFit: 70,
      uniqueValue: 100
    });

    for (const symbol of ['ISSUE_THRESHOLDS', 'hasSubstantiveUniqueValue']) {
      expect(tipsSource).toContain(symbol);
      expect(issuesSource).toContain(symbol);
    }
    for (const symbol of [
      'missingTitleKeywords',
      'tailoringIssueMetrics',
      'roleFitTargetTitle',
      'roleFitIssueMetrics',
      'skillIssueMetrics'
    ]) {
      expect(metricsSource).toContain(symbol);
    }
    expect(tipsSource).toContain('missingTitleKeywords');
    expect(tipsSource).toContain('roleFitTargetTitle');
    expect(issuesSource).toContain('tailoringIssueMetrics');
    expect(issuesSource).toContain('roleFitIssueMetrics');
    expect(issuesSource).toContain('skillIssueMetrics');
    expect(tipsSource).toContain("from './issue-metrics'");
    expect(issuesSource).toContain("from './issue-metrics'");
    for (const symbol of [
      'ISSUE_THRESHOLDS.tailoring',
      'ISSUE_THRESHOLDS.roleFit',
      'ISSUE_THRESHOLDS.uniqueValue'
    ]) {
      expect(tipsSource).toContain(symbol);
      expect(issuesSource).toContain(symbol);
    }
  });
});

describe('measured leaf edits gate ATS recomputes', () => {
  const issues = buildMeasuredIssues(BREAKDOWN, RESUME, JOB);

  function toolInputFor(issue: MeasuredIssue): Record<string, unknown> {
    switch (issue.operation.field) {
      case 'replaceWorkHighlight':
        return {
          replaceWorkHighlight: [
            {
              path: issue.operation.path,
              oldText: issue.operation.oldText,
              newText: 'Led the backend migration and cut p95 latency 40%'
            }
          ]
        };
      case 'setBasics':
        return {
          setBasics: {
            [issue.operation.basicsKey]: 'Senior Backend Engineer'
          }
        };
      case 'addSkills':
        return {
          addSkills: [
            { name: 'Backend', keywords: [...issue.operation.missingKeywords] }
          ]
        };
      case 'addProject':
        return {
          addProject: [
            {
              name: 'Observability Portal',
              description: 'Centralised traces and SLO dashboards.'
            }
          ]
        };
    }
  }

  function wouldRecompute(input: unknown, output: unknown): boolean {
    const pending = new Set<string>();
    if (editResumeHasMeasuredLeafEdit(input)) pending.add('call-1');
    return pending.delete('call-1') && toolResultSucceeded(output);
  }

  it('recognises all four operations emitted by the measured resolver', () => {
    const fields = new Set(issues.map((issue) => issue.operation.field));
    expect([...fields].sort()).toEqual([
      'addProject',
      'addSkills',
      'replaceWorkHighlight',
      'setBasics'
    ]);

    for (const issue of issues) {
      expect(editResumeHasMeasuredLeafEdit(toolInputFor(issue))).toBe(true);
    }
  });

  it('recomputes only after a successful measured-edit tool result', () => {
    const success = { ok: true, result: 'Saved as revision abc.' };
    const failure = { ok: false, error: 'No matching bullet' };

    for (const issue of issues) {
      const input = toolInputFor(issue);
      expect(wouldRecompute(input, success)).toBe(true);
      expect(wouldRecompute(input, { type: 'json', value: success })).toBe(true);
      expect(wouldRecompute(input, JSON.stringify(success))).toBe(true);

      expect(wouldRecompute(input, failure)).toBe(false);
      expect(wouldRecompute(input, { type: 'json', value: failure })).toBe(false);
      expect(wouldRecompute(input, 'not json')).toBe(false);
    }
  });

  it('source-pins the route call → success check → recompute chain', () => {
    const route = sourceFile('app/api/chat/route.ts');
    for (const snippet of [
      'editResumeHasMeasuredLeafEdit(part.input)',
      'scoreEditCallIds.add(part.toolCallId)',
      'scoreEditCallIds.delete(part.toolCallId)',
      'toolResultSucceeded(part.output)',
      'scoreMutated = true',
      'if (scoreMutated)',
      'await recomputeVariantScore(resumeId, userId)',
      "type: 'score_updated'"
    ]) {
      expect(route).toContain(snippet);
    }
  });
});
