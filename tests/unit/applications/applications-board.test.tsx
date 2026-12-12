import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() })
}));
vi.mock('@/app/(dashboard)/dashboard/applications/actions', () => ({
  trackApplicationAction: vi.fn(),
  updateTrackedApplicationAction: vi.fn(),
  deleteApplicationAction: vi.fn()
}));

import {
  ApplicationsBoard,
  type TrackedApplication
} from '@/app/(dashboard)/dashboard/applications/_components/applications-board';

const NOW = '2026-12-12T10:00:00.000Z';

function app(over: Partial<TrackedApplication>): TrackedApplication {
  return {
    id: 'a1',
    jobTitle: 'Engineer',
    company: 'Acme',
    sourceUrl: null,
    status: 'applied',
    appliedAt: '2026-12-01T12:00:00.000Z',
    followUpAt: null,
    resumeId: null,
    notes: '',
    ...over
  };
}

describe('ApplicationsBoard', () => {
  it('shows the empty state with no jobs', () => {
    const html = renderToStaticMarkup(
      <ApplicationsBoard applications={[]} variants={[]} nowIso={NOW} />
    );
    expect(html).toContain('No applications yet');
    expect(html).not.toContain('data-testid="applications-board"');
  });

  it('puts each job in its column', () => {
    const html = renderToStaticMarkup(
      <ApplicationsBoard
        applications={[
          app({ id: 'a1', status: 'draft' }),
          app({ id: 'a2', status: 'rejected', jobTitle: 'Designer' })
        ]}
        variants={[]}
        nowIso={NOW}
      />
    );
    const saved = html.split('data-column="saved"')[1].split('data-column="applied"')[0];
    const closed = html.split('data-column="closed"')[1];
    expect(saved).toContain('application-a1');
    expect(closed).toContain('application-a2');
  });

  it('lists due follow-ups and leaves future ones on the card only', () => {
    const html = renderToStaticMarkup(
      <ApplicationsBoard
        applications={[
          app({ id: 'due', jobTitle: 'Overdue role', followUpAt: '2026-12-10T12:00:00.000Z' }),
          app({ id: 'later', jobTitle: 'Later role', followUpAt: '2026-12-20T12:00:00.000Z' })
        ]}
        variants={[]}
        nowIso={NOW}
      />
    );
    const strip = html.split('data-testid="follow-ups-due"')[1].split('data-testid="applications-board"')[0];
    expect(strip).toContain('1 follow-up is due');
    expect(strip).toContain('Overdue role');
    expect(strip).not.toContain('Later role');
    expect(html).toContain('Follow up now');
    expect(html).toContain('Dec 20');
  });

  it('shows the linked variant with the score it was given', () => {
    const html = renderToStaticMarkup(
      <ApplicationsBoard
        applications={[app({ resumeId: 'v1' })]}
        variants={[{ id: 'v1', name: 'Acme variant', masterName: 'Master', score: 82 }]}
        nowIso={NOW}
      />
    );
    expect(html).toContain('/dashboard/resumes/v1');
    expect(html).toContain('Acme variant');
    expect(html).toContain('ATS 82');
  });
});
