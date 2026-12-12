'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  BellRing,
  Briefcase,
  CalendarClock,
  ExternalLink,
  FileText,
  Pencil,
  Plus
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  APPLICATION_STATUSES,
  type ApplicationStatus
} from '@/lib/jd-parser/schema';
import {
  BOARD_COLUMNS,
  STATUS_LABELS,
  addDays,
  asApplicationStatus,
  followUpState,
  groupByColumn
} from '@/lib/applications/tracker';

import { updateTrackedApplicationAction } from '../actions';
import { ApplicationDialog } from './application-dialog';

/** Plain-JSON row the page hands the client (dates as ISO strings). */
export type TrackedApplication = {
  id: string;
  jobTitle: string;
  company: string | null;
  sourceUrl: string | null;
  status: string;
  appliedAt: string | null;
  followUpAt: string | null;
  resumeId: string | null;
  notes: string;
};

export type VariantOption = {
  id: string;
  name: string;
  masterName: string;
  /** Same number as the variant's scorecard; null when unscored. */
  score: number | null;
};

/**
 * Follow-up dates are stored at noon UTC for the picked calendar day,
 * so formatting in UTC shows the day the user picked, on the server and
 * in every browser (no hydration mismatch).
 */
const dayFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC'
});

export function formatDay(iso: string): string {
  return dayFormat.format(new Date(iso));
}

function toDate(iso: string | null): Date | null {
  return iso ? new Date(iso) : null;
}

export function ApplicationsBoard({
  applications,
  variants,
  nowIso
}: {
  applications: TrackedApplication[];
  variants: VariantOption[];
  nowIso: string;
}) {
  const now = React.useMemo(() => new Date(nowIso), [nowIso]);
  const [dialog, setDialog] = React.useState<
    { mode: 'create' } | { mode: 'edit'; application: TrackedApplication } | null
  >(null);

  const columns = groupByColumn(applications);
  const variantById = React.useMemo(
    () => new Map(variants.map((v) => [v.id, v])),
    [variants]
  );
  const due = applications.filter(
    (a) =>
      followUpState(
        { status: a.status, followUpAt: toDate(a.followUpAt) },
        now
      ) === 'due'
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-lg lg:text-2xl font-medium">Applications</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Track every job you&apos;re going for, which resume you sent,
            and when to follow up.
          </p>
        </div>
        <Button onClick={() => setDialog({ mode: 'create' })}>
          <Plus className="mr-1 h-4 w-4" />
          Track a job
        </Button>
      </header>

      {due.length > 0 && <FollowUpsDue due={due} now={now} />}

      {applications.length === 0 ? (
        <EmptyState onAdd={() => setDialog({ mode: 'create' })} />
      ) : (
        <div
          className="grid gap-4 md:grid-cols-2 xl:grid-cols-5"
          data-testid="applications-board"
        >
          {BOARD_COLUMNS.map((col) => (
            <section
              key={col.id}
              aria-label={`${col.label} applications`}
              className="rounded-xl border bg-muted/30 p-3"
              data-column={col.id}
            >
              <h2 className="mb-3 flex items-center justify-between text-sm font-medium">
                {col.label}
                <span className="text-xs text-muted-foreground">
                  {columns[col.id].length}
                </span>
              </h2>
              <ul className="space-y-2">
                {columns[col.id].map((app) => (
                  <ApplicationCard
                    key={app.id}
                    application={app}
                    variant={
                      app.resumeId ? variantById.get(app.resumeId) : undefined
                    }
                    now={now}
                    onEdit={() => setDialog({ mode: 'edit', application: app })}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {dialog && (
        <ApplicationDialog
          key={dialog.mode === 'edit' ? dialog.application.id : 'new'}
          open
          onOpenChange={(open) => !open && setDialog(null)}
          application={dialog.mode === 'edit' ? dialog.application : null}
          variants={variants}
        />
      )}
    </div>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="rounded-xl border border-dashed p-10 text-center">
      <Briefcase className="mx-auto h-8 w-8 text-muted-foreground" />
      <h2 className="mt-3 font-medium">No applications yet</h2>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
        Add the jobs you&apos;re applying to. Link the tailored resume you
        sent, and we&apos;ll remind you by email when it&apos;s time to
        follow up.
      </p>
      <Button className="mt-4" onClick={onAdd}>
        <Plus className="mr-1 h-4 w-4" />
        Track your first job
      </Button>
    </div>
  );
}

/** Saves a patch, then refreshes the RSC payload. */
function useSavePatch() {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const save = React.useCallback(
    (patch: Record<string, unknown>) => {
      setError(null);
      startTransition(async () => {
        const res = await updateTrackedApplicationAction(patch);
        if (!res.ok) setError(res.error);
        else router.refresh();
      });
    },
    [router]
  );
  return { save, pending, error };
}

function FollowUpsDue({
  due,
  now
}: {
  due: TrackedApplication[];
  now: Date;
}) {
  const { save, pending, error } = useSavePatch();
  return (
    <section
      aria-label="Follow-ups due"
      className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-500/40 dark:bg-amber-950/30"
      data-testid="follow-ups-due"
    >
      <h2 className="flex items-center gap-2 text-sm font-medium text-amber-900 dark:text-amber-200">
        <BellRing className="h-4 w-4" />
        {due.length === 1
          ? '1 follow-up is due'
          : `${due.length} follow-ups are due`}
      </h2>
      <ul className="mt-3 space-y-2">
        {due.map((a) => (
          <li
            key={a.id}
            className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between"
          >
            <span>
              <strong>{a.jobTitle}</strong>
              {a.company ? ` at ${a.company}` : ''}
              <span className="text-muted-foreground">
                {' '}
                · {STATUS_LABELS[asApplicationStatus(a.status)]}
                {a.followUpAt ? ` · due ${formatDay(a.followUpAt)}` : ''}
              </span>
            </span>
            <span className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  save({
                    applicationId: a.id,
                    followUpAt: addDays(now, 3).toISOString()
                  })
                }
              >
                Snooze 3 days
              </Button>
              <Button
                size="sm"
                disabled={pending}
                onClick={() =>
                  save({
                    applicationId: a.id,
                    followUpAt: addDays(now, 7).toISOString()
                  })
                }
              >
                I followed up
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">
        &ldquo;I followed up&rdquo; sets the next reminder a week from today.
        Clear the date in a job&apos;s details to stop reminders.
      </p>
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

function ApplicationCard({
  application: a,
  variant,
  now,
  onEdit
}: {
  application: TrackedApplication;
  variant: VariantOption | undefined;
  now: Date;
  onEdit: () => void;
}) {
  const { save, pending, error } = useSavePatch();
  const state = followUpState(
    { status: a.status, followUpAt: toDate(a.followUpAt) },
    now
  );

  return (
    <li
      className={cn(
        'rounded-lg border bg-card p-3 shadow-sm',
        pending && 'opacity-60'
      )}
      data-testid={`application-${a.id}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium" title={a.jobTitle}>
            {a.jobTitle}
          </p>
          {a.company && (
            <p className="truncate text-xs text-muted-foreground">
              {a.company}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center">
          {a.sourceUrl && (
            <Button asChild size="icon" variant="ghost" className="h-7 w-7">
              <a
                href={a.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open the ${a.jobTitle} posting`}
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            onClick={onEdit}
            aria-label={`Edit ${a.jobTitle}`}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {variant && (
        <Link
          href={`/dashboard/resumes/${variant.id}`}
          className="mt-2 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <FileText className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{variant.name}</span>
          {variant.score !== null && (
            <Badge variant="secondary" className="ml-auto px-1.5 py-0 text-[10px]">
              ATS {variant.score}
            </Badge>
          )}
        </Link>
      )}

      {state !== 'none' && a.followUpAt && (
        <p
          className={cn(
            'mt-2 flex items-center gap-1 text-xs',
            state === 'due'
              ? 'font-medium text-amber-700 dark:text-amber-300'
              : 'text-muted-foreground'
          )}
        >
          <CalendarClock className="h-3.5 w-3.5" />
          {state === 'due' ? 'Follow up now' : 'Follow up'}{' '}
          {formatDay(a.followUpAt)}
        </p>
      )}

      <label className="mt-2 block">
        <span className="sr-only">Status for {a.jobTitle}</span>
        <select
          className="h-8 w-full rounded-md border bg-background px-2 text-xs"
          value={asApplicationStatus(a.status)}
          disabled={pending}
          onChange={(e) =>
            save({
              applicationId: a.id,
              status: e.target.value as ApplicationStatus
            })
          }
        >
          {APPLICATION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}
