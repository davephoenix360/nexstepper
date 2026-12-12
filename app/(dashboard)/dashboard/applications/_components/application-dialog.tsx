'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { Loader2, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { APPLICATION_STATUSES } from '@/lib/jd-parser/schema';
import {
  DEFAULT_FOLLOW_UP_DAYS,
  STATUS_LABELS,
  asApplicationStatus
} from '@/lib/applications/tracker';

import {
  deleteApplicationAction,
  trackApplicationAction,
  updateTrackedApplicationAction
} from '../actions';
import type { TrackedApplication, VariantOption } from './applications-board';

type FormValues = {
  jobTitle: string;
  company: string;
  sourceUrl: string;
  status: string;
  resumeId: string;
  appliedAt: string;
  followUpAt: string;
  notes: string;
};

/** ISO timestamp → the yyyy-mm-dd an `<input type="date">` wants (UTC day). */
function toDateInput(iso: string | null): string {
  return iso ? iso.slice(0, 10) : '';
}

function initialValues(a: TrackedApplication | null): FormValues {
  return {
    jobTitle: a?.jobTitle ?? '',
    company: a?.company ?? '',
    sourceUrl: a?.sourceUrl ?? '',
    status: a ? asApplicationStatus(a.status) : 'draft',
    resumeId: a?.resumeId ?? '',
    appliedAt: toDateInput(a?.appliedAt ?? null),
    followUpAt: toDateInput(a?.followUpAt ?? null),
    notes: a?.notes ?? ''
  };
}

/**
 * Add / edit dialog for a tracked job. The server re-validates every
 * field (Zod) and owns the follow-up rules; this form only sends what
 * the user changed, so an untouched follow-up date lets the server
 * apply its default when the job moves to Applied.
 */
export function ApplicationDialog({
  open,
  onOpenChange,
  application,
  variants
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  application: TrackedApplication | null;
  variants: VariantOption[];
}) {
  const router = useRouter();
  const isEdit = application !== null;
  const defaults = React.useMemo(
    () => initialValues(application),
    [application]
  );
  const { register, handleSubmit, formState } = useForm<FormValues>({
    defaultValues: defaults
  });
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<
    Record<string, string[]> | undefined
  >();
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deleting, startDelete] = React.useTransition();

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    setFieldErrors(undefined);
    // Send only what changed (compared with the values the dialog
    // opened with), so an untouched follow-up date is left to the
    // server's rules.
    const changed = Object.fromEntries(
      (Object.keys(values) as (keyof FormValues)[])
        .filter((k) => values[k] !== defaults[k])
        .map((k) => [k, values[k]])
    ) as Partial<FormValues>;
    const res = isEdit
      ? await updateTrackedApplicationAction({
          applicationId: application.id,
          ...changed
        })
      : await trackApplicationAction({
          ...values,
          // Blank dates mean "let the server decide" on create.
          appliedAt: values.appliedAt || undefined,
          followUpAt: values.followUpAt || undefined
        });
    if (!res.ok) {
      setError(
        res.fieldErrors ? 'Check the fields marked above.' : res.error
      );
      setFieldErrors(res.fieldErrors);
      return;
    }
    onOpenChange(false);
    router.refresh();
  });

  const onDelete = () => {
    if (!application) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    startDelete(async () => {
      const res = await deleteApplicationAction(application.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onOpenChange(false);
      router.refresh();
    });
  };

  const fieldError = (name: keyof FormValues) =>
    fieldErrors?.[name]?.[0] ? (
      <p className="text-xs text-destructive">{fieldErrors[name]?.[0]}</p>
    ) : null;

  const variantsByMaster = React.useMemo(() => {
    const groups = new Map<string, VariantOption[]>();
    for (const v of variants) {
      const list = groups.get(v.masterName) ?? [];
      list.push(v);
      groups.set(v.masterName, list);
    }
    return [...groups.entries()];
  }, [variants]);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? 'Edit application' : 'Track a job'}
      description={
        isEdit
          ? undefined
          : 'Add a job you are considering or have applied to.'
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="app-title">Job title</Label>
          <Input
            id="app-title"
            autoFocus
            placeholder="Senior Software Engineer"
            {...register('jobTitle', { required: 'Add the job title' })}
          />
          {formState.errors.jobTitle && (
            <p className="text-xs text-destructive">
              {formState.errors.jobTitle.message}
            </p>
          )}
          {fieldError('jobTitle')}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="app-company">Company</Label>
            <Input id="app-company" {...register('company')} />
            {fieldError('company')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="app-status">Status</Label>
            <select
              id="app-status"
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              {...register('status')}
            >
              {APPLICATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="app-url">Job posting link</Label>
          <Input
            id="app-url"
            type="url"
            placeholder="https://"
            {...register('sourceUrl')}
          />
          {fieldError('sourceUrl')}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="app-resume">Resume sent</Label>
          <select
            id="app-resume"
            className="h-9 w-full rounded-md border bg-background px-2 text-sm"
            {...register('resumeId')}
          >
            <option value="">None yet</option>
            {variantsByMaster.map(([master, list]) => (
              <optgroup key={master} label={master}>
                {list.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {v.score !== null ? ` (ATS ${v.score})` : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {fieldError('resumeId')}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="app-applied">Applied on</Label>
            <Input id="app-applied" type="date" {...register('appliedAt')} />
            {fieldError('appliedAt')}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="app-follow-up">Follow up on</Label>
            <Input id="app-follow-up" type="date" {...register('followUpAt')} />
            {fieldError('followUpAt')}
          </div>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">
          We email you on the follow-up date. When a job moves to Applied
          with no date set, we pick one {DEFAULT_FOLLOW_UP_DAYS} days out.
          Clear the date to turn reminders off.
        </p>

        <div className="space-y-1.5">
          <Label htmlFor="app-notes">Notes</Label>
          <Textarea
            id="app-notes"
            rows={3}
            placeholder="Recruiter name, interview dates, salary range..."
            {...register('notes')}
          />
          {fieldError('notes')}
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-2 pt-2">
          {isEdit ? (
            <Button
              type="button"
              variant="ghost"
              className="text-destructive"
              onClick={onDelete}
              disabled={deleting}
            >
              <Trash2 className="mr-1 h-4 w-4" />
              {confirmDelete ? 'Click again to delete' : 'Delete'}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={formState.isSubmitting}>
              {formState.isSubmitting && (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              )}
              {isEdit ? 'Save' : 'Add to tracker'}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
