/**
 * MEASURED section-space data — GENERATED, do not edit by hand.
 *
 * Produced by:
 *   node scripts/measure-section-space.cjs
 *   node scripts/build-section-space-table.cjs
 *
 * Every number here came from printing real resumes through the real
 * templates under real print CSS and counting PDF pages. The section
 * figures are DELTAS — the difference in total page height between a
 * resume with that section and the same resume with it hidden — which
 * is the number the assistant needs when it weighs "hide this" against
 * "cut that".
 *
 * Regenerate after changing a template's typography, or after the
 * print-settings presets change.
 *
 * Source: docs/plans/resume-length-guidelines.md
 */
export interface SectionSpaceEntry {
  template: string;
  setting: string;
  /** Inches of content that fit on one page at this setting. */
  usableInches: number;
  /** Total height of the measurement sample. */
  totalInches: number;
  /** Height of the header block (name, contact, summary). */
  headerInches: number;
  /** Height of each section, in inches, keyed by section slug. */
  sectionInches: Record<string, number>;
}

export const SECTION_SPACE_DATA: SectionSpaceEntry[] = [
  {
    "template": "classic",
    "setting": "standard",
    "usableInches": 10,
    "totalInches": 16.71,
    "headerInches": 2.31,
    "sectionInches": {
      "experience": 4.21,
      "projects": 2.41,
      "awards": 1.58,
      "skills": 1.54,
      "languages": 1.06,
      "volunteer": 1.03,
      "education": 0.98,
      "interests": 0.82,
      "certificates": 0.77
    }
  },
  {
    "template": "classic",
    "setting": "compact",
    "usableInches": 10.3,
    "totalInches": 12.57,
    "headerInches": 1.9,
    "sectionInches": {
      "experience": 2.91,
      "projects": 1.88,
      "awards": 1.22,
      "skills": 1.16,
      "languages": 0.79,
      "volunteer": 0.78,
      "education": 0.75,
      "interests": 0.61,
      "certificates": 0.57
    }
  },
  {
    "template": "classic",
    "setting": "tightest",
    "usableInches": 10.3,
    "totalInches": 11.55,
    "headerInches": 1.79,
    "sectionInches": {
      "experience": 2.65,
      "projects": 1.72,
      "awards": 1.1,
      "skills": 1.06,
      "languages": 0.73,
      "volunteer": 0.72,
      "education": 0.69,
      "interests": 0.56,
      "certificates": 0.53
    }
  },
  {
    "template": "minimal",
    "setting": "standard",
    "usableInches": 10,
    "totalInches": 12.06,
    "headerInches": 2.03,
    "sectionInches": {
      "experience": 4.25,
      "projects": 2.31,
      "skills": 1.52,
      "volunteer": 0.99,
      "education": 0.96
    }
  },
  {
    "template": "minimal",
    "setting": "compact",
    "usableInches": 10.3,
    "totalInches": 9.04,
    "headerInches": 1.57,
    "sectionInches": {
      "experience": 3.11,
      "projects": 1.77,
      "skills": 1.13,
      "volunteer": 0.74,
      "education": 0.72
    }
  },
  {
    "template": "minimal",
    "setting": "tightest",
    "usableInches": 10.3,
    "totalInches": 8.36,
    "headerInches": 1.54,
    "sectionInches": {
      "experience": 2.84,
      "projects": 1.62,
      "skills": 1.03,
      "volunteer": 0.67,
      "education": 0.66
    }
  },
  {
    "template": "modern",
    "setting": "standard",
    "usableInches": 10,
    "totalInches": 15.94,
    "headerInches": 2.67,
    "sectionInches": {
      "experience": 4.62,
      "projects": 2.35,
      "skills": 1.53,
      "awards": 1.15,
      "volunteer": 0.99,
      "education": 0.77,
      "certificates": 0.74,
      "languages": 0.56,
      "interests": 0.56
    }
  },
  {
    "template": "modern",
    "setting": "compact",
    "usableInches": 10.3,
    "totalInches": 11.51,
    "headerInches": 2.01,
    "sectionInches": {
      "experience": 3.02,
      "projects": 1.8,
      "skills": 1.15,
      "awards": 0.86,
      "volunteer": 0.74,
      "education": 0.57,
      "certificates": 0.54,
      "languages": 0.41,
      "interests": 0.41
    }
  },
  {
    "template": "modern",
    "setting": "tightest",
    "usableInches": 10.3,
    "totalInches": 10.61,
    "headerInches": 1.96,
    "sectionInches": {
      "experience": 2.8,
      "projects": 1.64,
      "skills": 1.04,
      "awards": 0.78,
      "volunteer": 0.67,
      "education": 0.52,
      "certificates": 0.48,
      "languages": 0.36,
      "interests": 0.36
    }
  },
  {
    "template": "executive",
    "setting": "standard",
    "usableInches": 10,
    "totalInches": 12.6,
    "headerInches": 2.16,
    "sectionInches": {
      "experience": 4.62,
      "projects": 2.39,
      "skills": 1.56,
      "volunteer": 1.05,
      "education": 0.82
    }
  },
  {
    "template": "executive",
    "setting": "compact",
    "usableInches": 10.3,
    "totalInches": 9.61,
    "headerInches": 1.79,
    "sectionInches": {
      "experience": 3.4,
      "projects": 1.84,
      "skills": 1.17,
      "volunteer": 0.79,
      "education": 0.62
    }
  },
  {
    "template": "executive",
    "setting": "tightest",
    "usableInches": 10.3,
    "totalInches": 8.86,
    "headerInches": 1.71,
    "sectionInches": {
      "experience": 3.09,
      "projects": 1.68,
      "skills": 1.08,
      "volunteer": 0.72,
      "education": 0.58
    }
  },
  {
    "template": "creative",
    "setting": "standard",
    "usableInches": 10,
    "totalInches": 12.57,
    "headerInches": 1.99,
    "sectionInches": {
      "experience": 4.58,
      "projects": 2.44,
      "skills": 1.76,
      "volunteer": 1.01,
      "education": 0.79
    }
  },
  {
    "template": "creative",
    "setting": "compact",
    "usableInches": 10.3,
    "totalInches": 9.5,
    "headerInches": 1.46,
    "sectionInches": {
      "experience": 3.37,
      "projects": 1.92,
      "skills": 1.39,
      "volunteer": 0.77,
      "education": 0.59
    }
  },
  {
    "template": "creative",
    "setting": "tightest",
    "usableInches": 10.3,
    "totalInches": 8.81,
    "headerInches": 1.41,
    "sectionInches": {
      "experience": 3.1,
      "projects": 1.76,
      "skills": 1.29,
      "volunteer": 0.71,
      "education": 0.54
    }
  },
  {
    "template": "jake",
    "setting": "standard",
    "usableInches": 10,
    "totalInches": 17.28,
    "headerInches": 2.55,
    "sectionInches": {
      "experience": 4.26,
      "projects": 2.02,
      "skills": 1.58,
      "awards": 1.57,
      "education": 1.5,
      "languages": 1.1,
      "volunteer": 1.04,
      "interests": 0.85,
      "certificates": 0.81
    }
  },
  {
    "template": "jake",
    "setting": "compact",
    "usableInches": 10.3,
    "totalInches": 12.93,
    "headerInches": 1.99,
    "sectionInches": {
      "experience": 3,
      "projects": 1.54,
      "awards": 1.2,
      "skills": 1.19,
      "education": 1.18,
      "languages": 0.82,
      "volunteer": 0.78,
      "interests": 0.63,
      "certificates": 0.6
    }
  },
  {
    "template": "jake",
    "setting": "tightest",
    "usableInches": 10.3,
    "totalInches": 11.88,
    "headerInches": 1.83,
    "sectionInches": {
      "experience": 2.74,
      "projects": 1.41,
      "awards": 1.1,
      "skills": 1.09,
      "education": 1.09,
      "languages": 0.75,
      "volunteer": 0.72,
      "interests": 0.59,
      "certificates": 0.56
    }
  }
];

export const SECTION_SPACE_TABLE = `Measured vertical space per section, in inches, at DEFAULT print settings (0.75in margin, 1.4 line height, 11pt body, standard section and item spacing).
One page of Letter at these settings holds 9.5 inches of content (11in page minus the two 0.75in margins).

| template | section | inches |
|---|---|---|
| Classic | _usable page_ | 10 |
| Classic | Header (name, contact, summary) | 2.31 |
| Classic | Experience | 4.21 |
| Classic | Projects | 2.41 |
| Classic | Awards | 1.58 |
| Classic | Skills | 1.54 |
| Classic | Languages | 1.06 |
| Classic | Volunteer | 1.03 |
| Classic | Education | 0.98 |
| Classic | Interests | 0.82 |
| Classic | Certificates | 0.77 |
| Classic | _total for this sample_ | 16.71 |
| Creative | _usable page_ | 10 |
| Creative | Header (name, contact, summary) | 1.99 |
| Creative | Experience | 4.58 |
| Creative | Projects | 2.44 |
| Creative | Skills | 1.76 |
| Creative | Volunteer | 1.01 |
| Creative | Education | 0.79 |
| Creative | _total for this sample_ | 12.57 |
| Executive | _usable page_ | 10 |
| Executive | Header (name, contact, summary) | 2.16 |
| Executive | Experience | 4.62 |
| Executive | Projects | 2.39 |
| Executive | Skills | 1.56 |
| Executive | Volunteer | 1.05 |
| Executive | Education | 0.82 |
| Executive | _total for this sample_ | 12.60 |
| Jake | _usable page_ | 10 |
| Jake | Header (name, contact, summary) | 2.55 |
| Jake | Experience | 4.26 |
| Jake | Projects | 2.02 |
| Jake | Skills | 1.58 |
| Jake | Awards | 1.57 |
| Jake | Education | 1.50 |
| Jake | Languages | 1.10 |
| Jake | Volunteer | 1.04 |
| Jake | Interests | 0.85 |
| Jake | Certificates | 0.81 |
| Jake | _total for this sample_ | 17.28 |
| Minimal | _usable page_ | 10 |
| Minimal | Header (name, contact, summary) | 2.03 |
| Minimal | Experience | 4.25 |
| Minimal | Projects | 2.31 |
| Minimal | Skills | 1.52 |
| Minimal | Volunteer | 0.99 |
| Minimal | Education | 0.96 |
| Minimal | _total for this sample_ | 12.06 |
| Modern | _usable page_ | 10 |
| Modern | Header (name, contact, summary) | 2.67 |
| Modern | Experience | 4.62 |
| Modern | Projects | 2.35 |
| Modern | Skills | 1.53 |
| Modern | Awards | 1.15 |
| Modern | Volunteer | 0.99 |
| Modern | Education | 0.77 |
| Modern | Certificates | 0.74 |
| Modern | Languages | 0.56 |
| Modern | Interests | 0.56 |
| Modern | _total for this sample_ | 15.94 |

The sample is a 3-role resume with 3 bullets each and every section populated, so the per-section figures are for a typical populated section — a bigger section takes more. Use these to estimate, and say "about" rather than promising an exact page count.

Hiding a section costs the user NOTHING — the content stays in their resume and stays editable, it just does not appear in the PDF. That makes it the cheapest lever for fitting a page, and it should be offered BEFORE cutting their work. Tightening the layout (compact margin + compact line height and spacing) buys about 3.7 inches on this sample resume. Cutting content is the expensive option and needs their sign-off.`;
