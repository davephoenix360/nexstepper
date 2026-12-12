import { redirect } from 'next/navigation';

import { getUser, listApplications, listResumes } from '@/lib/db/queries';

import {
  ApplicationsBoard,
  type TrackedApplication,
  type VariantOption
} from './_components/applications-board';

/**
 * Job application tracker (Dec 2026).
 *
 * A board of the user's tracked jobs (Saved → Applied → Interviewing →
 * Offer → Closed), each optionally linked to the tailored variant that
 * was sent, with follow-up dates and a daily email reminder.
 *
 * Server Component: two round trips (applications + resume families).
 * The variant score comes from `listResumes`, the same resolver the
 * resume list uses, so the tracker can never show a different number
 * than the scorecard (AGENTS.md principle #10).
 *
 * Plan: docs/plans/job-application-tracker.md
 */
export default async function ApplicationsPage() {
  const user = await getUser();
  if (!user) redirect('/sign-in');

  const [rows, families] = await Promise.all([
    listApplications(user.id),
    listResumes(user.id)
  ]);

  const variants: VariantOption[] = families.flatMap((family) =>
    family.variants.map((v) => ({
      id: v.id,
      name: v.name,
      masterName: family.master.name,
      score: family.variantScores[v.id] ?? null
    }))
  );

  const applications: TrackedApplication[] = rows.map((r) => ({
    id: r.id,
    jobTitle: r.jobTitle,
    company: r.company,
    sourceUrl: r.sourceUrl,
    status: r.status,
    appliedAt: r.appliedAt?.toISOString() ?? null,
    followUpAt: r.followUpAt?.toISOString() ?? null,
    resumeId: r.resumeId,
    notes: r.notes
  }));

  return (
    <section className="flex-1 p-4 lg:p-8 space-y-6">
      <ApplicationsBoard
        applications={applications}
        variants={variants}
        nowIso={new Date().toISOString()}
      />
    </section>
  );
}
