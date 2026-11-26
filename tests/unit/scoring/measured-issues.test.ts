import type { z } from 'zod';
import { describe, expect, it } from 'vitest';

import { jobPostingSchema, resumeDataSchema } from '@/lib/resume-schema';
import { sampleResumeData } from '@/lib/resume-schema/sample';
import type { EligibilityRequirement } from '@/lib/scoring/qualifications';
import type { IntentCoverageBreakdown } from '@/lib/scoring/dimensions/intent-coverage';
import { bulletIssueToMeasured, buildMeasuredIssues } from '@/lib/scoring/measured-issues';
import { serializeLeafArray } from '@/lib/scoring/issue-metrics';
import type { ScoreBreakdown } from '@/lib/scoring/score';
import type { BulletIssue } from '@/lib/scoring/bullet-issues';

type ResumeInput = z.input<typeof resumeDataSchema>;
type JobInput = z.input<typeof jobPostingSchema>;

function makeResume(overrides: Partial<ResumeInput> = {}) {
  return resumeDataSchema.parse({
    ...sampleResumeData,
    ...overrides,
    sections: {
      ...sampleResumeData.sections,
      ...overrides.sections
    }
  });
}

function makeJob(overrides: Partial<JobInput> = {}) {
  return jobPostingSchema.parse({
    id: 'job-1',
    title: 'Senior Backend Engineer',
    ...overrides
  });
}

function makeIntent(
  overrides: Partial<IntentCoverageBreakdown> = {}
): IntentCoverageBreakdown {
  return {
    value: 70,
    missed: { mustHave: [], niceToHave: [], implicit: [] },
    penalty: 0,
    fallback: false,
    eligibility: [],
    ...overrides
  };
}

const BASE_CRITERIA: ScoreBreakdown['criteriaScores'] = {
  'ATS Keyword Match': 70,
  'ATS Similarity': 70,
  'Intent Coverage': 70,
  'Section Completeness': 70,
  'Optimal Length': 70,
  'Accomplishment Focus': 70,
  'Action Verb Usage': 70,
  Tailoring: 70,
  'Unique Value': 70,
  'Soft Skills': 70,
  'Role Fit': 70,
  'Seniority Fit': 70
};

function makeBreakdown(overrides: Partial<ScoreBreakdown> = {}): ScoreBreakdown {
  return {
    overallScore: 70,
    dimensionScores: {
      atsMatching: 70,
      structure: 70,
      contentQuality: 70,
      alignment: 70,
      intentCoverage: 70,
      roleFit: 70,
      seniorityFit: 70
    },
    criteriaScores: { ...BASE_CRITERIA },
    computedInMs: 1,
    intentCoverageBreakdown: makeIntent(),
    roleFit: { similarity: 0.7, fallback: false },
    seniorityFit: { resumeYears: 5, jdYearsMin: 5, gap: 0, fallback: false },
    ...overrides
  };
}

function weakLeafResume() {
  return makeResume({
    sections: {
      ...sampleResumeData.sections,
      basics: {
        ...sampleResumeData.sections.basics,
        label: 'Frontend Engineer',
        summary: 'I build React interfaces.'
      },
      work: [
        {
          company: 'Northwind',
          location: '',
          url: '',
          description: '',
          positions: [
            {
              title: 'Engineer',
              startDate: '',
              endDate: '',
              highlights: ['  helped   with the thing ']
            }
          ]
        }
      ],
      skills: [{ name: 'Web', level: '', keywords: ['React'] }],
      projects: [],
      awards: [],
      publications: []
    }
  });
}

function allLeafIssuesBreakdown(): ScoreBreakdown {
  return makeBreakdown({
    criteriaScores: {
      ...BASE_CRITERIA,
      Tailoring: 40,
      'Role Fit': 40,
      'Unique Value': 20
    },
    roleFit: { similarity: 0.3, fallback: false },
    jevRequirements: {
      requirements: [{ text: 'Kafka', evidence: 0 }],
      missing: ['Kafka']
    },
    jevBullets: [{ impact: 0.5, opening: 0.5 }]
  });
}

describe('bulletIssueToMeasured', () => {
  it('lifts a bullet issue without changing its dotted path or text', () => {
    const issue: BulletIssue = {
      path: 'sections.work.0.positions.1.highlights.2',
      criterion: 'Accomplishment Focus',
      dimensionLabel: 'Impact',
      reason: 'This reads as a task, not an outcome.',
      fix: 'Say what changed because of this work, not just what you did.',
      currentText: '  helped   on the thing  ',
      company: 'Northwind',
      role: 'Engineer',
      occurrence: 1
    };

    expect(bulletIssueToMeasured(issue)).toEqual({
      kind: 'bullet',
      path: 'sections.work.0.positions.1.highlights.2',
      criterion: 'Accomplishment Focus',
      dimensionLabel: 'Impact',
      reason: 'This reads as a task, not an outcome.',
      fix: 'Say what changed because of this work, not just what you did.',
      currentText: '  helped   on the thing  ',
      operation: {
        field: 'replaceWorkHighlight',
        path: 'sections.work.0.positions.1.highlights.2',
        oldText: 'helped on the thing'
      },
      context: {
        kind: 'bullet',
        company: 'Northwind',
        role: 'Engineer',
        occurrence: 1
      },
      company: 'Northwind',
      role: 'Engineer',
      occurrence: 1
    });
  });
});

describe('buildMeasuredIssues', () => {
  it('emits every measured leaf in stable order with exact dotted paths', () => {
    const resume = weakLeafResume();
    const issues = buildMeasuredIssues(allLeafIssuesBreakdown(), resume, makeJob());

    expect(issues.map((issue) => issue.kind)).toEqual([
      'bullet',
      'bullet',
      'summary',
      'headline',
      'skills',
      'projects'
    ]);
    expect(issues.map((issue) => issue.path)).toEqual([
      'sections.work.0.positions.0.highlights.0',
      'sections.work.0.positions.0.highlights.0',
      'sections.basics.summary',
      'sections.basics.label',
      'sections.skills.0.keywords',
      'sections.projects'
    ]);
    expect(issues.some((issue) => issue.path.includes('['))).toBe(false);
  });

  it('builds the bullet rule from the Jev measurement and normalized old text', () => {
    const issues = buildMeasuredIssues(allLeafIssuesBreakdown(), weakLeafResume(), makeJob());

    expect(issues[0]).toEqual({
      kind: 'bullet',
      path: 'sections.work.0.positions.0.highlights.0',
      criterion: 'Accomplishment Focus',
      dimensionLabel: 'Impact',
      reason: 'This reads as a task, not an outcome.',
      fix: 'Say what changed because of this work, not just what you did.',
      currentText: '  helped   with the thing ',
      operation: {
        field: 'replaceWorkHighlight',
        path: 'sections.work.0.positions.0.highlights.0',
        oldText: 'helped with the thing'
      },
      context: {
        kind: 'bullet',
        company: 'Northwind',
        role: 'Engineer',
        occurrence: 0
      },
      company: 'Northwind',
      role: 'Engineer',
      occurrence: 0
    });
    expect(issues[1]).toMatchObject({
      criterion: 'Action Verb Usage',
      operation: {
        field: 'replaceWorkHighlight',
        oldText: 'helped with the thing'
      }
    });
  });

  it('builds the Tailoring summary rule with the title tokens it measured', () => {
    const issues = buildMeasuredIssues(allLeafIssuesBreakdown(), weakLeafResume(), makeJob());

    expect(issues[2]).toEqual({
      kind: 'summary',
      path: 'sections.basics.summary',
      criterion: 'Tailoring',
      dimensionLabel: 'Experience match',
      reason:
        'Your summary does not use senior, backend, engineer from the job title "Senior Backend Engineer".',
      fix: 'Mirror those title words in the summary where they are true of your experience.',
      currentText: 'I build React interfaces.',
      operation: { field: 'setBasics', basicsKey: 'summary' },
      context: {
        kind: 'summary',
        jdTitle: 'Senior Backend Engineer',
        missingTitleTokens: ['senior', 'backend', 'engineer']
      }
    });
  });

  it('builds the Role Fit headline rule from a measured score', () => {
    const issues = buildMeasuredIssues(allLeafIssuesBreakdown(), weakLeafResume(), makeJob());

    expect(issues[3]).toEqual({
      kind: 'headline',
      path: 'sections.basics.label',
      criterion: 'Role Fit',
      dimensionLabel: 'Role fit',
      reason:
        'The role this posting is for is "Senior Backend Engineer", but your headline reads "Frontend Engineer".',
      fix: 'Make the headline name the role you are applying for, if it is true.',
      currentText: 'Frontend Engineer',
      operation: { field: 'setBasics', basicsKey: 'headline' },
      context: {
        kind: 'headline',
        targetTitle: 'Senior Backend Engineer',
        currentHeadline: 'Frontend Engineer'
      }
    });
  });

  it('names the role family in the Role Fit rule when the JD title is empty', () => {
    const issues = buildMeasuredIssues(
      allLeafIssuesBreakdown(),
      weakLeafResume(),
      makeJob({ title: '', roleFamily: 'Backend Engineer' })
    );
    const headline = issues.find((issue) => issue.kind === 'headline');

    expect(headline).toMatchObject({
      path: 'sections.basics.label',
      reason:
        'The role this posting is for is "Backend Engineer", but your headline reads "Frontend Engineer".',
      context: { targetTitle: 'Backend Engineer' }
    });
  });

  it('builds the Jev skills rule with the serialized live array for freshness', () => {
    const resume = weakLeafResume();
    const issues = buildMeasuredIssues(allLeafIssuesBreakdown(), resume, makeJob());

    expect(issues[4]).toEqual({
      kind: 'skills',
      path: 'sections.skills.0.keywords',
      criterion: 'ATS Keyword Match',
      dimensionLabel: 'Keywords',
      reason: 'Jev measured these requirements as unevidenced: Kafka.',
      fix:
        'Add only skills you can evidence. If you do not have one, ask for the missing fact instead of inventing it.',
      currentText: serializeLeafArray(resume.sections.skills[0]?.keywords ?? []),
      operation: { field: 'addSkills', missingKeywords: ['Kafka'] },
      context: { kind: 'skills', source: 'jev', missing: ['Kafka'] }
    });
  });

  it('builds the measured intent-skills rule when Jev did not run', () => {
    const breakdown = makeBreakdown({
      criteriaScores: { ...BASE_CRITERIA, Tailoring: 90, 'Role Fit': 90, 'Unique Value': 100 },
      intentCoverageBreakdown: makeIntent({
        missed: { mustHave: ['TypeScript'], niceToHave: [], implicit: [] }
      })
    });

    const issues = buildMeasuredIssues(breakdown, weakLeafResume(), makeJob());
    expect(issues).toEqual([
      expect.objectContaining({
        kind: 'skills',
        path: 'sections.skills.0.keywords',
        criterion: 'Intent Coverage',
        dimensionLabel: 'Intent coverage',
        reason: 'the v2 intent extraction marked these as missing: TypeScript.',
        operation: { field: 'addSkills', missingKeywords: ['TypeScript'] },
        context: { kind: 'skills', source: 'intent', missing: ['TypeScript'] }
      })
    ]);
  });

  it('builds the Unique Value projects rule with an empty-array freshness value', () => {
    const issues = buildMeasuredIssues(allLeafIssuesBreakdown(), weakLeafResume(), makeJob());

    expect(issues[5]).toEqual({
      kind: 'projects',
      path: 'sections.projects',
      criterion: 'Unique Value',
      dimensionLabel: 'Experience match',
      reason:
        'The resume has no substantive project, award or publication to show work beyond the job description.',
      fix:
        'Add a named project with what you built and what changed. Ask for details you do not have rather than inventing an outcome.',
      currentText: '[]',
      operation: { field: 'addProject' },
      context: { kind: 'projects' }
    });
  });

  it('uses strict score thresholds for summary, headline and projects', () => {
    const resume = weakLeafResume();
    const job = makeJob();
    const clean = {
      criteriaScores: { ...BASE_CRITERIA, Tailoring: 90, 'Role Fit': 90, 'Unique Value': 100 },
      roleFit: { similarity: 0.8, fallback: false }
    };

    expect(
      buildMeasuredIssues(
        makeBreakdown({
          ...clean,
          criteriaScores: { ...clean.criteriaScores, Tailoring: 80 }
        }),
        resume,
        job
      )
    ).toEqual([]);
    expect(
      buildMeasuredIssues(
        makeBreakdown({
          ...clean,
          criteriaScores: { ...clean.criteriaScores, Tailoring: 79 }
        }),
        resume,
        job
      ).map((issue) => issue.kind)
    ).toEqual(['summary']);

    expect(
      buildMeasuredIssues(
        makeBreakdown({
          ...clean,
          criteriaScores: { ...clean.criteriaScores, 'Role Fit': 70 }
        }),
        resume,
        job
      )
    ).toEqual([]);
    expect(
      buildMeasuredIssues(
        makeBreakdown({
          ...clean,
          criteriaScores: { ...clean.criteriaScores, 'Role Fit': 69 }
        }),
        resume,
        job
      ).map((issue) => issue.kind)
    ).toEqual(['headline']);

    expect(
      buildMeasuredIssues(
        makeBreakdown({
          ...clean,
          criteriaScores: { ...clean.criteriaScores, 'Unique Value': 100 }
        }),
        resume,
        job
      )
    ).toEqual([]);
    expect(
      buildMeasuredIssues(
        makeBreakdown({
          ...clean,
          criteriaScores: { ...clean.criteriaScores, 'Unique Value': 99 }
        }),
        resume,
        job
      ).map((issue) => issue.kind)
    ).toEqual(['projects']);
  });
});

describe('buildMeasuredIssues honesty gates', () => {
  it('emits no bullet issue when the snapshot has no Jev bullet measurements', () => {
    const breakdown = makeBreakdown({
      criteriaScores: { ...BASE_CRITERIA, Tailoring: 90, 'Role Fit': 90, 'Unique Value': 100 },
      jevBullets: undefined
    });

    expect(buildMeasuredIssues(breakdown, weakLeafResume(), makeJob())).toEqual([]);
  });

  it('emits no skill issue without Jev or usable v2 intent data', () => {
    const breakdown = makeBreakdown({
      criteriaScores: {
        ...BASE_CRITERIA,
        Tailoring: 90,
        'Role Fit': 90,
        'Unique Value': 100,
        'Intent Coverage': 50
      },
      intentCoverageBreakdown: makeIntent({
        fallback: true,
        missed: { mustHave: ['Kafka'], niceToHave: [], implicit: [] }
      }),
      roleFit: { similarity: 0.8, fallback: false }
    });

    expect(
      buildMeasuredIssues(breakdown, weakLeafResume(), makeJob()).filter(
        (issue) => issue.kind === 'skills'
      )
    ).toEqual([]);
  });

  it('emits no summary or headline issue when the JD title is unknown', () => {
    const breakdown = makeBreakdown({
      criteriaScores: { ...BASE_CRITERIA, Tailoring: 0, 'Role Fit': 0, 'Unique Value': 100 },
      roleFit: { similarity: 0.1, fallback: false }
    });

    const issues = buildMeasuredIssues(breakdown, weakLeafResume(), makeJob({ title: '' }));
    expect(issues.map((issue) => issue.kind)).toEqual([]);
  });

  it('never turns eligibility gates into skill issues', () => {
    const gateText = "Bachelor's degree in Computer Science";
    const requirement: EligibilityRequirement = {
      text: gateText,
      kind: 'degree',
      requiredDegreeLevel: 'bachelor',
      acceptsAlternative: true
    };
    const breakdown = makeBreakdown({
      criteriaScores: { ...BASE_CRITERIA, Tailoring: 90, 'Role Fit': 90, 'Unique Value': 100 },
      jevRequirements: {
        requirements: [],
        missing: [gateText, 'Kafka']
      },
      eligibility: [
        {
          requirement,
          status: 'in-progress',
          message: 'Your degree completes in June 2027.'
        }
      ]
    });

    expect(buildMeasuredIssues(breakdown, weakLeafResume(), makeJob())).toEqual([
      expect.objectContaining({
        kind: 'skills',
        operation: { field: 'addSkills', missingKeywords: ['Kafka'] }
      })
    ]);
  });

  it('emits nothing for excluded criteria or neutral non-measurements', () => {
    const breakdown = makeBreakdown({
      criteriaScores: {
        ...BASE_CRITERIA,
        Tailoring: 90,
        'Role Fit': 50,
        'Intent Coverage': 50,
        'Seniority Fit': 50,
        'Soft Skills': 0,
        'ATS Similarity': 0,
        'Unique Value': 100
      },
      roleFit: undefined,
      seniorityFit: undefined,
      intentCoverageBreakdown: makeIntent({
        fallback: true,
        missed: { mustHave: ['Kafka'], niceToHave: [], implicit: [] }
      }),
      jevBullets: undefined
    });

    expect(buildMeasuredIssues(breakdown, weakLeafResume(), makeJob())).toEqual([]);
  });
});
