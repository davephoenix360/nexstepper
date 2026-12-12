import { describe, expect, it } from 'vitest';

import {
  APPLICATION_STATUSES
} from '@/lib/jd-parser/schema';
import {
  BOARD_COLUMNS,
  CLOSED_STATUSES,
  DEFAULT_FOLLOW_UP_DAYS,
  STATUS_LABELS,
  addDays,
  asApplicationStatus,
  columnForStatus,
  followUpState,
  groupByColumn,
  resolveFollowUpPatch,
  trackApplicationInputSchema,
  updateTrackedApplicationInputSchema
} from '@/lib/applications/tracker';

/**
 * The tracker's lifecycle rules. The board, the Server Actions, the
 * query layer and the reminder job all read these, so pinning them
 * here pins every surface.
 */

const NOW = new Date('2026-12-12T10:00:00.000Z');

describe('board columns', () => {
  it('places every status in exactly one column', () => {
    for (const status of APPLICATION_STATUSES) {
      const hits = BOARD_COLUMNS.filter((c) =>
        (c.statuses as readonly string[]).includes(status)
      );
      expect(hits, status).toHaveLength(1);
    }
  });

  it('labels every status', () => {
    for (const status of APPLICATION_STATUSES) {
      expect(STATUS_LABELS[status]).toBeTruthy();
    }
  });

  it('maps draft to Saved and the end states to Closed', () => {
    expect(columnForStatus('draft')).toBe('saved');
    expect(columnForStatus('screening')).toBe('interviewing');
    for (const s of CLOSED_STATUSES) expect(columnForStatus(s)).toBe('closed');
  });

  it('treats an unknown stored status as Saved instead of dropping the row', () => {
    expect(asApplicationStatus('ghosted')).toBe('draft');
    expect(columnForStatus('ghosted')).toBe('saved');
  });

  it('groups rows and keeps their order', () => {
    const rows = [
      { id: 'a', status: 'applied' },
      { id: 'b', status: 'offer' },
      { id: 'c', status: 'applied' }
    ];
    const g = groupByColumn(rows);
    expect(g.applied.map((r) => r.id)).toEqual(['a', 'c']);
    expect(g.offer.map((r) => r.id)).toEqual(['b']);
    expect(g.saved).toEqual([]);
  });
});

describe('followUpState', () => {
  it('is due once the date has passed for an active job', () => {
    expect(
      followUpState({ status: 'applied', followUpAt: addDays(NOW, -1) }, NOW)
    ).toBe('due');
    expect(
      followUpState({ status: 'interviewing', followUpAt: NOW }, NOW)
    ).toBe('due');
  });

  it('is upcoming before the date', () => {
    expect(
      followUpState({ status: 'applied', followUpAt: addDays(NOW, 2) }, NOW)
    ).toBe('upcoming');
  });

  it('never nags for saved or closed jobs, or with no date', () => {
    const past = addDays(NOW, -3);
    expect(followUpState({ status: 'draft', followUpAt: past }, NOW)).toBe('none');
    expect(followUpState({ status: 'rejected', followUpAt: past }, NOW)).toBe('none');
    expect(followUpState({ status: 'applied', followUpAt: null }, NOW)).toBe('none');
  });
});

describe('resolveFollowUpPatch', () => {
  it('schedules the default reminder when a job moves to applied', () => {
    const out = resolveFollowUpPatch(
      { followUpAt: null },
      { status: 'applied', appliedAt: NOW },
      NOW
    );
    expect(out.followUpAt).toEqual(addDays(NOW, DEFAULT_FOLLOW_UP_DAYS));
    expect(out.followUpRemindedAt).toBeNull();
  });

  it('keeps an existing reminder when moving to applied', () => {
    const existing = addDays(NOW, 2);
    expect(
      resolveFollowUpPatch({ followUpAt: existing }, { status: 'applied' }, NOW)
    ).toEqual({});
  });

  it('lets an explicit date (or null) win', () => {
    const picked = addDays(NOW, 10);
    expect(
      resolveFollowUpPatch(
        { followUpAt: null },
        { status: 'applied', followUpAt: picked },
        NOW
      ).followUpAt
    ).toEqual(picked);
    expect(
      resolveFollowUpPatch(
        { followUpAt: null },
        { status: 'applied', followUpAt: null },
        NOW
      )
    ).toEqual({});
  });

  it('clears the reminder when the job closes, even if a date is passed', () => {
    const out = resolveFollowUpPatch(
      { followUpAt: addDays(NOW, 1) },
      { status: 'rejected', followUpAt: addDays(NOW, 5) },
      NOW
    );
    expect(out).toEqual({ followUpAt: null, followUpRemindedAt: null });
  });

  it('re-arms the email whenever the date changes', () => {
    const out = resolveFollowUpPatch(
      { followUpAt: addDays(NOW, -1) },
      { followUpAt: addDays(NOW, 3) },
      NOW
    );
    expect(out.followUpRemindedAt).toBeNull();
  });

  it('is a no-op when the date is unchanged', () => {
    const d = addDays(NOW, 4);
    expect(
      resolveFollowUpPatch({ followUpAt: d }, { followUpAt: new Date(d) }, NOW)
    ).toEqual({});
  });
});

describe('input schemas', () => {
  it('accepts a minimal quick add and defaults to Saved', () => {
    const r = trackApplicationInputSchema.parse({ jobTitle: ' Designer ' });
    expect(r.jobTitle).toBe('Designer');
    expect(r.status).toBe('draft');
  });

  it('requires a title', () => {
    expect(trackApplicationInputSchema.safeParse({ jobTitle: '  ' }).success).toBe(false);
  });

  it('reads blank optional fields as null', () => {
    const r = updateTrackedApplicationInputSchema.parse({
      applicationId: 'a1',
      company: '',
      sourceUrl: '',
      resumeId: '',
      followUpAt: ''
    });
    expect(r.company).toBeNull();
    expect(r.sourceUrl).toBeNull();
    expect(r.resumeId).toBeNull();
    expect(r.followUpAt).toBeNull();
  });

  it('reads a bare date as noon UTC so the calendar day is stable', () => {
    const r = trackApplicationInputSchema.parse({
      jobTitle: 'x',
      followUpAt: '2026-12-19'
    });
    expect(r.followUpAt?.toISOString()).toBe('2026-12-19T12:00:00.000Z');
  });

  it('rejects a non-URL posting link and an unknown status', () => {
    expect(
      trackApplicationInputSchema.safeParse({ jobTitle: 'x', sourceUrl: 'not a url' }).success
    ).toBe(false);
    expect(
      trackApplicationInputSchema.safeParse({ jobTitle: 'x', status: 'ghosted' }).success
    ).toBe(false);
  });

  it('leaves untouched fields undefined (PATCH semantics)', () => {
    const r = updateTrackedApplicationInputSchema.parse({ applicationId: 'a1' });
    expect(r.followUpAt).toBeUndefined();
    expect(r.status).toBeUndefined();
  });
});
