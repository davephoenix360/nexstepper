import type { z } from 'zod';
import { describe, expect, it } from 'vitest';

import { jobPostingSchema, resumeDataSchema } from '@/lib/resume-schema';
import { sampleResumeData } from '@/lib/resume-schema/sample';
import type {
  EligibilityNote,
  EligibilityRequirement
} from '@/lib/scoring/qualifications';
import type { IntentCoverageBreakdown } from '@/lib/scoring/dimensions/intent-coverage';
import type { ScoreBreakdown } from '@/lib/scoring/score';
import {
  ISSUE_THRESHOLDS,
  hasSubstantiveUniqueValue,
  isMeasuredCriterion,
  missingTitleKeywords,
  roleFitIssueMetrics,
  roleFitTargetTitle,
  serializeLeafArray,
  skillIssueMetrics,
  tailoringIssueMetrics,
  titleTokens,
  tokenizeLight
} from '@/lib/scoring/issue-metrics';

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

function degreeGate(text: string): EligibilityRequirement {
  return {
    text,
    kind: 'degree',
    requiredDegreeLevel: 'bachelor',
    acceptsAlternative: false
  };
}

function gateNote(requirement: EligibilityRequirement): EligibilityNote {
  return {
    requirement,
    status: 'not-listed',
    message: 'The resume does not list this qualification.'
  };
}

describe('ISSUE_THRESHOLDS', () => {
  it('pins the thresholds shared by tips and inline issues', () => {
    expect(ISSUE_THRESHOLDS).toEqual({
      tailoring: 80,
      roleFit: 70,
      uniqueValue: 100
    });
  });
});

describe('isMeasuredCriterion', () => {
  it('accepts a genuine measurement', () => {
    expect(isMeasuredCriterion(makeBreakdown(), 'Tailoring')).toBe(true);
  });

  it('excludes every resume-wide, layout and elapsed-time criterion', () => {
    const breakdown = makeBreakdown({
      criteriaScores: {
        ...BASE_CRITERIA,
        'Soft Skills': 1,
        'ATS Similarity': 1,
        'Section Completeness': 1,
        'Optimal Length': 1,
        'Seniority Fit': 1
      },
      seniorityFit: { resumeYears: 5, jdYearsMin: 5, gap: 0, fallback: false }
    });

    expect(isMeasuredCriterion(breakdown, 'Soft Skills')).toBe(false);
    expect(isMeasuredCriterion(breakdown, 'ATS Similarity')).toBe(false);
    expect(isMeasuredCriterion(breakdown, 'Section Completeness')).toBe(false);
    expect(isMeasuredCriterion(breakdown, 'Optimal Length')).toBe(false);
    expect(isMeasuredCriterion(breakdown, 'Seniority Fit')).toBe(false);
  });

  it('treats an intent fallback and a Role Fit fallback as non-measurements', () => {
    const breakdown = makeBreakdown({
      criteriaScores: { ...BASE_CRITERIA, 'Intent Coverage': 50, 'Role Fit': 50 },
      intentCoverageBreakdown: makeIntent({ fallback: true }),
      roleFit: { similarity: null, fallback: true }
    });

    expect(isMeasuredCriterion(breakdown, 'Intent Coverage')).toBe(false);
    expect(isMeasuredCriterion(breakdown, 'Role Fit')).toBe(false);
  });

  it('reads a bare neutral 50 as non-measured and a non-50 as measured', () => {
    const bareNeutral = makeBreakdown({
      criteriaScores: {
        ...BASE_CRITERIA,
        'Role Fit': 50,
        'Seniority Fit': 50
      },
      roleFit: undefined,
      seniorityFit: undefined
    });
    const measured = makeBreakdown({
      criteriaScores: { ...BASE_CRITERIA, 'Role Fit': 50, 'Seniority Fit': 50 },
      roleFit: { similarity: 0.5, fallback: false },
      seniorityFit: { resumeYears: 2, jdYearsMin: 5, gap: -3, fallback: false }
    });

    expect(isMeasuredCriterion(bareNeutral, 'Role Fit')).toBe(false);
    expect(isMeasuredCriterion(bareNeutral, 'Seniority Fit')).toBe(false);
    expect(isMeasuredCriterion(measured, 'Role Fit')).toBe(true);
    // Seniority Fit stays excluded even when it has a real signal — an
    // elapsed-time measurement has no one surgical editor leaf.
    expect(isMeasuredCriterion(measured, 'Seniority Fit')).toBe(false);
  });
});

describe('light tokenization', () => {
  it('drops punctuation and one-character noise', () => {
    expect(tokenizeLight('The C++ backend, again!')).toEqual([
      'the',
      'backend',
      'again'
    ]);
  });

  it('returns meaningful title words once, in first-appearance order', () => {
    expect(titleTokens('Senior Backend Engineer, Backend Lead')).toEqual([
      'senior',
      'backend',
      'engineer',
      'lead'
    ]);
  });

  it('reports title words the summary does not use', () => {
    expect(missingTitleKeywords('Senior Backend Engineer', 'I build React apps')).toEqual([
      'senior',
      'backend',
      'engineer'
    ]);
    expect(
      missingTitleKeywords(
        'Senior Backend Engineer',
        'Senior engineer building backend services'
      )
    ).toEqual([]);
  });
});

describe('tailoringIssueMetrics', () => {
  it('carries the trimmed JD title, concrete misses and measured score', () => {
    const metrics = tailoringIssueMetrics(
      makeBreakdown({
        criteriaScores: { ...BASE_CRITERIA, Tailoring: 42 }
      }),
      makeResume({
        sections: {
          ...sampleResumeData.sections,
          basics: {
            ...sampleResumeData.sections.basics,
            summary: 'I build React interfaces.'
          }
        }
      }),
      makeJob()
    );

    expect(metrics).toEqual({
      jdTitle: 'Senior Backend Engineer',
      missingKeywords: ['senior', 'backend', 'engineer'],
      score: 42
    });
  });

  it('returns null when a title, summary or honest keyword gap is absent', () => {
    const breakdown = makeBreakdown({
      criteriaScores: { ...BASE_CRITERIA, Tailoring: 10 }
    });
    const resume = makeResume({
      sections: {
        ...sampleResumeData.sections,
        basics: {
          ...sampleResumeData.sections.basics,
          summary: 'Senior engineer building backend services.'
        }
      }
    });

    expect(tailoringIssueMetrics(breakdown, resume, makeJob())).toBeNull();
    expect(tailoringIssueMetrics(breakdown, resume, makeJob({ title: '  ' }))).toBeNull();
    expect(
      tailoringIssueMetrics(
        breakdown,
        makeResume({
          sections: {
            ...sampleResumeData.sections,
            basics: { ...sampleResumeData.sections.basics, summary: '  ' }
          }
        }),
        makeJob()
      )
    ).toBeNull();
  });
});

describe('roleFitIssueMetrics', () => {
  it('carries the JD title, current headline and measured score', () => {
    expect(
      roleFitIssueMetrics(
        makeBreakdown({
          criteriaScores: { ...BASE_CRITERIA, 'Role Fit': 30 }
        }),
        makeResume({
          sections: {
            ...sampleResumeData.sections,
            basics: {
              ...sampleResumeData.sections.basics,
              label: 'Frontend Engineer'
            }
          }
        }),
        makeJob()
      )
    ).toEqual({
      targetTitle: 'Senior Backend Engineer',
      currentHeadline: 'Frontend Engineer',
      score: 30
    });
  });

  it('uses the trimmed role family when the JD title is empty', () => {
    const breakdown = makeBreakdown({
      criteriaScores: { ...BASE_CRITERIA, 'Role Fit': 30 }
    });
    const resume = makeResume({
      sections: {
        ...sampleResumeData.sections,
        basics: { ...sampleResumeData.sections.basics, label: 'Frontend Engineer' }
      }
    });

    expect(
      roleFitIssueMetrics(
        breakdown,
        resume,
        makeJob({ title: '  ', roleFamily: '  Backend Engineer  ' })
      )
    ).toEqual({
      targetTitle: 'Backend Engineer',
      currentHeadline: 'Frontend Engineer',
      score: 30
    });
  });

  it('returns null without a JD title or a resume headline', () => {
    const breakdown = makeBreakdown();
    const resume = makeResume();

    expect(
      roleFitIssueMetrics(breakdown, resume, makeJob({ title: '' }))
    ).toBeNull();
    expect(
      roleFitIssueMetrics(
        breakdown,
        makeResume({
          sections: {
            ...sampleResumeData.sections,
            basics: { ...sampleResumeData.sections.basics, label: '  ' }
          }
        }),
        makeJob()
      )
    ).toBeNull();
  });
});

describe('roleFitTargetTitle', () => {
  it('prefers the trimmed JD title and falls back to the trimmed role family', () => {
    expect(
      roleFitTargetTitle(makeJob({ title: '  Staff Engineer  ', roleFamily: 'Backend Engineer' }))
    ).toBe('Staff Engineer');
    expect(
      roleFitTargetTitle(makeJob({ title: '  ', roleFamily: '  Full Stack Engineer  ' }))
    ).toBe('Full Stack Engineer');
    expect(roleFitTargetTitle(makeJob({ title: '' }))).toBe('');
    expect(roleFitTargetTitle(null)).toBe('');
  });
});

describe('skillIssueMetrics', () => {
  it('uses Jev misses when Jev ran, even an empty list', () => {
    const breakdown = makeBreakdown({
      jevRequirements: {
        requirements: [{ text: 'Kafka', evidence: 0 }],
        missing: ['Kafka']
      },
      intentCoverageBreakdown: makeIntent({
        missed: { mustHave: ['Terraform'], niceToHave: [], implicit: [] }
      })
    });

    expect(skillIssueMetrics(breakdown)).toEqual({
      source: 'jev',
      missing: ['Kafka']
    });
    expect(
      skillIssueMetrics({
        ...breakdown,
        jevRequirements: { requirements: [], missing: [] }
      })
    ).toBeNull();
  });

  it('deduplicates misses and removes eligibility gates from either source', () => {
    const gateText = "Bachelor's degree in Computer Science";
    const breakdown = makeBreakdown({
      jevRequirements: {
        requirements: [],
        missing: [
          gateText,
          '  Kafka  ',
          'Kafka',
          '  ',
          "Bachelor's degree in Computer Science or equivalent"
        ]
      },
      eligibility: [gateNote(degreeGate(gateText))],
      intentCoverageBreakdown: makeIntent({
        eligibility: [degreeGate('Work authorisation is required')]
      })
    });

    expect(skillIssueMetrics(breakdown)).toEqual({
      source: 'jev',
      missing: ['Kafka']
    });
  });

  it('falls back to measured must-have and nice-to-have intent misses only', () => {
    const breakdown = makeBreakdown({
      intentCoverageBreakdown: makeIntent({
        missed: {
          mustHave: ['TypeScript', 'Bachelor degree'],
          niceToHave: ['Kafka'],
          implicit: ['Docker']
        },
        eligibility: [degreeGate('Bachelor degree or equivalent')]
      })
    });

    expect(skillIssueMetrics(breakdown)).toEqual({
      source: 'intent',
      missing: ['TypeScript', 'Kafka']
    });
  });

  it('returns null with no Jev data, no intent data or an intent fallback', () => {
    expect(skillIssueMetrics(makeBreakdown())).toBeNull();
    expect(
      skillIssueMetrics(
        makeBreakdown({
          intentCoverageBreakdown: makeIntent({
            fallback: true,
            missed: { mustHave: ['Kafka'], niceToHave: [], implicit: [] }
          })
        })
      )
    ).toBeNull();
    expect(
      skillIssueMetrics(
        makeBreakdown({
          criteriaScores: { ...BASE_CRITERIA, 'Intent Coverage': 50 },
          roleFit: undefined,
          intentCoverageBreakdown: makeIntent({
            fallback: true,
            missed: { mustHave: ['Kafka'], niceToHave: [], implicit: [] }
          })
        })
      )
    ).toBeNull();
  });
});

describe('hasSubstantiveUniqueValue', () => {
  it('accepts substantive text in any qualifying section', () => {
    expect(
      hasSubstantiveUniqueValue(
        makeResume({ sections: { ...sampleResumeData.sections, projects: [{ name: 'Atlas' }] } })
      )
    ).toBe(true);
    expect(
      hasSubstantiveUniqueValue(
        makeResume({
          sections: {
            ...sampleResumeData.sections,
            awards: [{ title: 'Hackathon winner' }]
          }
        })
      )
    ).toBe(true);
    expect(
      hasSubstantiveUniqueValue(
        makeResume({
          sections: {
            ...sampleResumeData.sections,
            publications: [{ summary: 'A paper about distributed systems.' }]
          }
        })
      )
    ).toBe(true);
  });

  it('does not count empty or keyword-only entries', () => {
    expect(
      hasSubstantiveUniqueValue(
        makeResume({
          sections: {
            ...sampleResumeData.sections,
            projects: [{ name: '  ', description: '', highlights: [' '], keywords: ['React'] }]
          }
        })
      )
    ).toBe(false);
    expect(hasSubstantiveUniqueValue(makeResume())).toBe(false);
  });
});

describe('serializeLeafArray', () => {
  it('serializes the live array used for freshness checks', () => {
    expect(serializeLeafArray(['React', 'TypeScript'])).toBe('["React","TypeScript"]');
    expect(serializeLeafArray([])).toBe('[]');
  });
});
