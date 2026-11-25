// @vitest-environment jsdom
/**
 * DOM tests for measured ATS attention on non-bullet leaves.
 *
 * `renderToStaticMarkup` can prove an icon exists; it cannot prove the icon
 * sits beside the right editable leaf, stays out of the printed document,
 * reaches Scout through one handoff, or disappears when the measured leaf
 * changes. These tests mount all six real editable templates inside a real
 * RHF `FormProvider` and drive the DOM.
 *
 * The paths are deliberately the dotted editor paths — the bracketed
 * JSON-Resume spellings are the ones that made "Rewrite with AI" never
 * open (see AGENTS.md, recurring trap 13).
 */

import * as React from 'react';
import { act, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  ChatHandoffProvider,
  useChatHandoff,
  type ChatHandoffRequest
} from '@/components/chat/chat-handoff-provider';
import {
  ClassicTemplate
} from '@/components/resume-templates/classic';
import {
  CreativeTemplate
} from '@/components/resume-templates/creative';
import {
  ExecutiveTemplate
} from '@/components/resume-templates/executive';
import {
  JakeTemplate
} from '@/components/resume-templates/jake';
import {
  MinimalTemplate
} from '@/components/resume-templates/minimal';
import {
  ModernTemplate
} from '@/components/resume-templates/modern';
import { VariantIssuesProvider } from '@/components/editable/variant-issues-context';
import { serializeLeafArray } from '@/lib/scoring/issue-metrics';
import type { MeasuredIssue } from '@/lib/scoring/measured-issues';
import type { ResumeData } from '@/lib/resume-schema';
import { gallerySampleResumeData } from '@/lib/resume-schema/sample';
import { formValue, renderWithForm, user } from './harness';

const SUMMARY_PATH = 'sections.basics.summary';
const HEADLINE_PATH = 'sections.basics.label';
const SKILLS_PATH = 'sections.skills.0.keywords';
const PROJECTS_PATH = 'sections.projects';
const ALL_PATHS = [SUMMARY_PATH, HEADLINE_PATH, SKILLS_PATH, PROJECTS_PATH] as const;

const SUMMARY_TEXT = gallerySampleResumeData.sections.basics.summary;
const HEADLINE_TEXT = gallerySampleResumeData.sections.basics.label;
const SKILLS_TEXT = serializeLeafArray(
  gallerySampleResumeData.sections.skills[0]?.keywords ?? []
);
const PROJECTS_TEXT = serializeLeafArray(gallerySampleResumeData.sections.projects);

type TemplateComponent = React.ComponentType<{
  data: ResumeData;
  editable?: boolean;
}>;

const TEMPLATES: ReadonlyArray<readonly [string, TemplateComponent]> = [
  ['Classic', ClassicTemplate],
  ['Modern', ModernTemplate],
  ['Executive', ExecutiveTemplate],
  ['Creative', CreativeTemplate],
  ['Minimal', MinimalTemplate],
  ['Jake', JakeTemplate]
];

/** Radix Tooltip's Popper uses ResizeObserver, which jsdom does not ship. */
beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const ISSUES: readonly MeasuredIssue[] = [
  {
    kind: 'summary',
    path: SUMMARY_PATH,
    criterion: 'Tailoring',
    dimensionLabel: 'Experience match',
    reason:
      'Your summary does not use Kubernetes from the job title "Staff Platform Engineer".',
    fix: 'Mirror those title words in the summary where they are true of your experience.',
    currentText: SUMMARY_TEXT,
    operation: { field: 'setBasics', basicsKey: 'summary' },
    context: {
      kind: 'summary',
      jdTitle: 'Staff Platform Engineer',
      missingTitleTokens: ['Kubernetes']
    }
  },
  {
    kind: 'headline',
    path: HEADLINE_PATH,
    criterion: 'Role Fit',
    dimensionLabel: 'Role fit',
    reason:
      'The role this posting is for is "Staff Platform Engineer", but your headline reads "Senior Product Engineer".',
    fix: 'Make the headline name the role you are applying for, if it is true.',
    currentText: HEADLINE_TEXT,
    operation: { field: 'setBasics', basicsKey: 'headline' },
    context: {
      kind: 'headline',
      targetTitle: 'Staff Platform Engineer',
      currentHeadline: HEADLINE_TEXT
    }
  },
  {
    kind: 'skills',
    path: SKILLS_PATH,
    criterion: 'ATS Keyword Match',
    dimensionLabel: 'Keywords',
    reason: 'Jev measured these requirements as unevidenced: Kubernetes, Terraform.',
    fix: 'Add only skills you can evidence.',
    currentText: SKILLS_TEXT,
    operation: {
      field: 'addSkills',
      missingKeywords: ['Kubernetes', 'Terraform']
    },
    context: {
      kind: 'skills',
      source: 'jev',
      missing: ['Kubernetes', 'Terraform']
    }
  },
  {
    kind: 'projects',
    path: PROJECTS_PATH,
    criterion: 'Unique Value',
    dimensionLabel: 'Experience match',
    reason:
      'The resume has no substantive project, award or publication to show work beyond the job description.',
    fix: 'Add a named project with what you built and what changed.',
    currentText: PROJECTS_TEXT,
    operation: { field: 'addProject' },
    context: { kind: 'projects' }
  }
];

function cloneFixture(): ResumeData {
  return JSON.parse(JSON.stringify(gallerySampleResumeData)) as ResumeData;
}

function attentionId(path: string): string {
  return `leaf-issue-${path}`;
}

/** Captures every handoff request, not just the first, so "one click → one
 * request" is an assertion rather than an assumption. */
let capturedRequests: readonly ChatHandoffRequest[] = [];

function HandoffSpy() {
  const { requests } = useChatHandoff();
  capturedRequests = requests;
  return null;
}

function mount(
  Template: TemplateComponent,
  options: { editable?: boolean } = {}
) {
  capturedRequests = [];
  const data = cloneFixture();
  return renderWithForm(
    data,
    <ChatHandoffProvider>
      <HandoffSpy />
      <VariantIssuesProvider issues={ISSUES}>
        <Template data={data} editable={options.editable ?? true} />
      </VariantIssuesProvider>
    </ChatHandoffProvider>
  );
}

const HANDOFF_CASES = [
  {
    path: SUMMARY_PATH,
    label: 'Improve this Experience match issue',
    operationToken: '"setBasics"',
    payloadToken: '"summary"',
    contextToken: 'Staff Platform Engineer'
  },
  {
    path: HEADLINE_PATH,
    label: 'Improve this Role fit issue',
    operationToken: '"setBasics"',
    payloadToken: '"headline"',
    contextToken: 'Current headline: Senior Product Engineer'
  },
  {
    path: SKILLS_PATH,
    label: 'Improve this Keywords issue',
    operationToken: '"addSkills"',
    payloadToken: 'Kubernetes',
    contextToken: 'Missing requirements (source: jev)'
  },
  {
    path: PROJECTS_PATH,
    label: 'Improve this Experience match issue',
    operationToken: '"addProject"',
    payloadToken: 'No substantive project, award or publication is listed.',
    contextToken: 'flagged_leaf_data'
  }
] as const;

describe.each(TEMPLATES)('%s measured leaf attention', (_name, Template) => {
  it('renders each icon as a sibling of the real editable leaf', () => {
    mount(Template);

    for (const path of [SUMMARY_PATH, HEADLINE_PATH]) {
      const leaf = screen.getByTestId(`editable-${path}`);
      const icon = screen.getByTestId(attentionId(path));
      expect(leaf.nextElementSibling).toBe(icon);
    }

    const chips = screen.getByTestId(
      `keyword-chips-${SKILLS_PATH.replace(/\./g, '-')}`
    );
    expect(chips.nextElementSibling).toBe(screen.getByTestId(attentionId(SKILLS_PATH)));

    const addProject = screen.getByRole('button', {
      name: /add (a )?project/i
    });
    expect(screen.getByTestId(attentionId(PROJECTS_PATH)).nextElementSibling).toBe(
      addProject
    );
  });

  it('keeps every reason and fix out of textContent until a tooltip opens', () => {
    const { container } = mount(Template);

    for (const path of ALL_PATHS) {
      expect(screen.getByTestId(attentionId(path))).toBeTruthy();
    }
    expect(container.querySelector('[role="tooltip"]')).toBeNull();
    expect(container.textContent).not.toContain('ATS issue on this section');
    expect(container.textContent).not.toContain('Click to ask Scout to improve it.');
    for (const issue of ISSUES) {
      expect(container.textContent).not.toContain(issue.reason);
      expect(container.textContent).not.toContain(issue.fix);
    }
    // The resume itself is still present — only the chrome is silent.
    expect(container.textContent).toContain(HEADLINE_TEXT);
  });

  it('renders no attention at all in the read-only path', () => {
    const { container } = mount(Template, { editable: false });

    for (const path of ALL_PATHS) {
      expect(screen.queryByTestId(attentionId(path))).toBeNull();
    }
    expect(container.textContent).not.toContain('ATS issue on this section');
    expect(container.textContent).not.toContain('Click to ask Scout to improve it.');
  });

  it('removes every icon under the simulated print stylesheet', () => {
    const { container } = mount(Template);

    for (const path of ALL_PATHS) {
      expect(screen.getByTestId(attentionId(path)).className).toContain('no-print');
    }

    // Mirrors tests/unit/print/print-cleanliness.test.tsx: strip every node
    // the print stylesheet hides, then read what survives.
    container
      .querySelectorAll('[class*="print:hidden"], [class*="no-print"]')
      .forEach((node) => node.remove());

    for (const path of ALL_PATHS) {
      expect(container.querySelector(`[data-testid="${attentionId(path)}"]`)).toBeNull();
    }
    expect(container.textContent).toContain(HEADLINE_TEXT);
    expect(container.textContent).toContain('Resumake');
    expect(container.textContent).not.toContain('ATS issue on this section');
  });

  it.each(HANDOFF_CASES)(
    'sends exactly one bounded direct Scout handoff for $path',
    async (testCase) => {
      const userSession = user();
      mount(Template);

      await userSession.click(screen.getByTestId(attentionId(testCase.path)));

      expect(capturedRequests).toHaveLength(1);
      const request = capturedRequests[0];
      expect(request.targetPath).toBe(testCase.path);
      expect(request.label).toBe(testCase.label);
      expect(request.prompt).toContain(`"path":"${testCase.path}"`);
      expect(request.prompt).toContain(`flagged_leaf_data`);
      expect(request.prompt).toContain(testCase.operationToken);
      expect(request.prompt).toContain(testCase.payloadToken);
      expect(request.prompt).toContain(testCase.contextToken);
      expect(request.prompt.length).toBeLessThanOrEqual(4000);
      // A direct handoff must not open an intermediate AI modal.
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  );

  it('shows the tooltip on hover and on keyboard focus', async () => {
    const userSession = user();
    mount(Template);

    await userSession.hover(screen.getByTestId(attentionId(SUMMARY_PATH)));

    // Radix can leave earlier portals mounted, so count rather than select.
    expect(
      (await screen.findAllByText('ATS issue on this section')).length
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(/Experience match:/).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/Your summary does not use Kubernetes/).length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/Mirror those title words/).length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/Click to ask Scout to improve it\./).length
    ).toBeGreaterThan(0);

    act(() => {
      (screen.getByTestId(attentionId(HEADLINE_PATH)) as HTMLElement).focus();
    });

    expect(
      (await screen.findAllByText(/The role this posting is for is "Staff Platform Engineer"/))
        .length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/Make the headline name the role/).length
    ).toBeGreaterThan(0);
  });

  it('invalidates scalar issues as soon as the field is edited', async () => {
    const userSession = user();
    const { form } = mount(Template);

    expect(screen.getByTestId(attentionId(SUMMARY_PATH))).toBeTruthy();
    const summary = screen.getByTestId(`editable-${SUMMARY_PATH}`);
    await userSession.click(summary);
    const summaryInput = screen.getByTestId(
      `editable-${SUMMARY_PATH}`
    ) as HTMLTextAreaElement;
    await userSession.clear(summaryInput);
    await userSession.type(summaryInput, 'A newly written summary.');
    await userSession.tab(); // blur commits an EditableTextarea
    expect(formValue(form, SUMMARY_PATH)).toBe('A newly written summary.');
    expect(screen.queryByTestId(attentionId(SUMMARY_PATH))).toBeNull();

    expect(screen.getByTestId(attentionId(HEADLINE_PATH))).toBeTruthy();
    const headline = screen.getByTestId(`editable-${HEADLINE_PATH}`);
    await userSession.click(headline);
    const headlineInput = screen.getByTestId(
      `editable-${HEADLINE_PATH}`
    ) as HTMLInputElement;
    await userSession.clear(headlineInput);
    await userSession.type(headlineInput, 'Staff Platform Engineer');
    await userSession.keyboard('{Enter}');
    expect(formValue(form, HEADLINE_PATH)).toBe('Staff Platform Engineer');
    expect(screen.queryByTestId(attentionId(HEADLINE_PATH))).toBeNull();
  });

  it('invalidates array issues as soon as skills or projects change', async () => {
    const userSession = user();
    const { form } = mount(Template);

    expect(screen.getByTestId(attentionId(SKILLS_PATH))).toBeTruthy();
    const addChip = screen.getByTestId(
      `add-chip-${SKILLS_PATH.replace(/\./g, '-')}`
    );
    await userSession.click(addChip);
    expect((formValue(form, SKILLS_PATH) as readonly unknown[]).length).toBe(
      (gallerySampleResumeData.sections.skills[0]?.keywords ?? []).length + 1
    );
    expect(screen.queryByTestId(attentionId(SKILLS_PATH))).toBeNull();

    expect(screen.getByTestId(attentionId(PROJECTS_PATH))).toBeTruthy();
    const addProject = screen.getByRole('button', {
      name: /add (a )?project/i
    });
    await userSession.click(addProject);
    expect((formValue(form, PROJECTS_PATH) as readonly unknown[]).length).toBe(
      gallerySampleResumeData.sections.projects.length + 1
    );
    expect(screen.queryByTestId(attentionId(PROJECTS_PATH))).toBeNull();
  });
});
