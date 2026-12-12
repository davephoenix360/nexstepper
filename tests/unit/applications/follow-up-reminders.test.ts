import { describe, expect, it, vi } from 'vitest';

import type { DueFollowUp } from '@/lib/db/queries';
import {
  groupDueByUser,
  sendDueFollowUpReminders
} from '@/lib/applications/follow-up-reminders';
import {
  buildFollowUpHtml,
  buildFollowUpSubject,
  buildFollowUpText
} from '@/lib/email/follow-up-reminder';

const NOW = new Date('2026-12-12T14:00:00.000Z');

function due(over: Partial<DueFollowUp>): DueFollowUp {
  return {
    applicationId: 'app-1',
    jobTitle: 'Engineer',
    company: 'Acme',
    status: 'applied',
    appliedAt: new Date('2026-12-05T12:00:00.000Z'),
    followUpAt: new Date('2026-12-12T12:00:00.000Z'),
    userId: 'u1',
    userEmail: 'u1@example.com',
    userName: 'Sam',
    ...over
  };
}

function deps(rows: DueFollowUp[], over: Record<string, unknown> = {}) {
  return {
    listDue: vi.fn(async () => rows),
    sendEmail: vi.fn(async (_msg: { to: string; subject: string }) => ({ id: 'ok', to: _msg.to })),
    markReminded: vi.fn(async () => {}),
    track: vi.fn(),
    trackerUrl: 'https://www.nexstepper.com/dashboard/applications',
    now: NOW,
    ...over
  };
}

describe('sendDueFollowUpReminders', () => {
  it('sends one digest per user and marks every row in it', async () => {
    const d = deps([
      due({ applicationId: 'a1' }),
      due({ applicationId: 'a2', jobTitle: 'Designer' }),
      due({ applicationId: 'b1', userId: 'u2', userEmail: 'u2@example.com' })
    ]);
    const r = await sendDueFollowUpReminders(d);
    expect(r).toEqual({ emailsSent: 2, applicationsReminded: 3, failed: 0, deferred: 0 });
    expect(d.sendEmail).toHaveBeenCalledTimes(2);
    expect(d.sendEmail.mock.calls[0][0]).toMatchObject({
      to: 'u1@example.com',
      subject: 'Time to follow up on 2 applications'
    });
    expect(d.markReminded).toHaveBeenCalledWith(['a1', 'a2'], NOW);
    expect(d.markReminded).toHaveBeenCalledWith(['b1'], NOW);
    expect(d.track).toHaveBeenCalledTimes(3);
  });

  it('does not mark rows whose email failed, so they retry next run', async () => {
    const d = deps([due({})], {
      sendEmail: vi.fn(async () => {
        throw new Error('rate limited');
      })
    });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await sendDueFollowUpReminders(d);
    spy.mockRestore();
    expect(r.failed).toBe(1);
    expect(r.emailsSent).toBe(0);
    expect(d.markReminded).not.toHaveBeenCalled();
  });

  it('caps emails per run and defers the rest', async () => {
    const rows = Array.from({ length: 5 }, (_, i) =>
      due({ applicationId: `a${i}`, userId: `u${i}` })
    );
    const d = deps(rows, { maxEmails: 3 });
    const r = await sendDueFollowUpReminders(d);
    expect(r.emailsSent).toBe(3);
    expect(r.deferred).toBe(2);
  });

  it('does nothing when nothing is due', async () => {
    const d = deps([]);
    expect(await sendDueFollowUpReminders(d)).toEqual({
      emailsSent: 0,
      applicationsReminded: 0,
      failed: 0,
      deferred: 0
    });
    expect(d.sendEmail).not.toHaveBeenCalled();
  });
});

describe('groupDueByUser', () => {
  it('keeps each user together in input order', () => {
    const g = groupDueByUser([
      due({ applicationId: 'a', userId: 'u1' }),
      due({ applicationId: 'b', userId: 'u2' }),
      due({ applicationId: 'c', userId: 'u1' })
    ]);
    expect(g.map((x) => x.map((r) => r.applicationId))).toEqual([['a', 'c'], ['b']]);
  });
});

describe('follow-up email', () => {
  const items = [due({ jobTitle: 'Engineer <script>', company: 'Acme & Co' })];
  const args = {
    name: 'Sam',
    items,
    trackerUrl: 'https://www.nexstepper.com/dashboard/applications',
    now: NOW
  };

  it('names the single job in the subject', () => {
    expect(buildFollowUpSubject([due({})])).toBe('Time to follow up: Engineer at Acme');
  });

  it('escapes user text in the HTML', () => {
    const html = buildFollowUpHtml(args);
    expect(html).toContain('Engineer &lt;script&gt; at Acme &amp; Co');
    expect(html).not.toContain('<script>');
  });

  it('links the tracker and says how to stop reminders', () => {
    const html = buildFollowUpHtml(args);
    const text = buildFollowUpText(args);
    for (const body of [html, text]) {
      expect(body).toContain('/dashboard/applications');
      expect(body).toContain('Clear the date');
    }
    expect(text).toContain('applied 7 days ago');
  });
});
