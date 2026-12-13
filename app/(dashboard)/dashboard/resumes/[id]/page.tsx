import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft, FileText } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  getUser,
  getResume,
  getShareStatus,
  getSubscription,
  getTodayChatUsage,
  countVariantsByMasterId
} from '@/lib/db/queries';
import type { MatchBreakdown } from '@/lib/db/queries';
import { EditableResume } from '@/components/editable';

import { CreateVariantButton } from '../_components/create-variant-button';
import { DeleteResumeButton } from '../_components/delete-resume-button';
import { PrintButton } from './print-button';
import { ShareButton } from '@/components/share/share-button';
import { PrintSettingsButton } from './print-settings-button';
import { JdPanel } from './_components/jd-panel';
import { ScorecardClient } from './_components/scorecard-client';
import { RenameResumeControl } from './_components/rename-resume-button';
import { ChatBubble } from '@/components/chat/chat-bubble';
import { ChatHandoffProvider } from '@/components/chat/chat-handoff-provider';
import { VariantIssuesProvider } from '@/components/editable/variant-issues-context';
import { AUTO_TAILOR_PROMPT } from '@/lib/chat/suggested-prompts';
import type { ScoreBreakdown } from '@/lib/scoring';
import { buildMeasuredIssues } from '@/lib/scoring/measured-issues';
import { resolveVariantScore } from '@/lib/variant-score';
import { buildDynamicTips } from '@/lib/scoring/tips';
import { isProEffective, type PlanId } from '@/lib/billing';
import { PLANS } from '@/lib/db/schema';
import { chatModelLabelForTurn } from '@/lib/ai/providers';
import { coercePrintSettings } from '@/lib/print-settings';

/**
 * Resume editor page — RSC.
 *
 * Slice 2 of the variant-first UX (plan: docs/plans/variant-first-ux.md).
 *
 *   - For variants, the page renders a two-column layout: the
 *     existing editable resume on the left, and a right rail
 *     housing the JD panel (top) and the ATS scorecard (below).
 *   - For masters, the rail is hidden — masters don't have a JD,
 *     and the scorecard makes no sense without one.
 *
 * The right rail is a fixed 320px column on `lg`+ screens. On
 * `md` it stacks beneath the editor. On `sm` the JD panel keeps
 * its collapse handle so the editor stays the dominant surface.
 *
 * Variant UX:
 *  - Master: shows the "Tailor this for a job" CTA (creates a variant).
 *  - Variant: shows a back-to-master link via parentResumeId.
 *
 * Future slices:
 *  - Plan B (JD Markdown) replaces the `description` line-clamp in
 *    JdPanel with a react-markdown render.
 *  - Plan C (ATS scoring) replaces the placeholder scores with real
 *    numbers from `lib/scoring/`.
 */
export default async function ResumeEditorPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const query = searchParams ? await searchParams : {};

  /**
   * `?autotailor=1` is set by the "Tailor with a JD" flow when it
   * navigates to the new variant. It asks the chat to run the tailoring
   * pass automatically, because that is the prompt the user was about to
   * type.
   *
   * The chat only fires it when this resume has NO chat history yet, so
   * a reload does not re-run it.
   */
  const autoTailor = query.autotailor === '1';

  const user = await getUser();
  if (!user) {
    redirect('/sign-in');
  }

  const result = await getResume(id, user.id);
  if (!result) {
    notFound();
  }

  const { resume, data } = result;

  // Server-render the share status so the dialog opens with the right
  // state (no extra round-trip). We never expose the raw token in
  // the page - only the actions return that, and only after the user
  // explicitly enables / rotates.
  const shareStatus = await getShareStatus(resume.id, user.id);
  const shareStatusView = {
    enabled: shareStatus?.enabled ?? false,
    viewCount: shareStatus?.viewCount ?? 0,
    lastViewedAt: shareStatus?.lastViewedAt
      ? shareStatus.lastViewedAt.toISOString()
      : null,
    createdAt: shareStatus?.createdAt
      ? shareStatus.createdAt.toISOString()
      : null
  };

  const showRightRail = !resume.isMaster;

  // Per-resume print formatting (Oct 2026 — print settings feature).
  // coercePrintSettings validates the JSONB blob against the
  // printSettingsSchema; a missing / corrupt / stale-migration value
  // falls back to DEFAULT_PRINT_SETTINGS rather than crashing the
  // editor. The toolbar popover seeds its initial state from this
  // value so the first-open UI matches the persisted settings.
  const printSettings = coercePrintSettings(resume.printSettings);

  // Variant count for the delete-master dialog. Only meaningful when
  // the page is rendering a master; variants themselves have no
  // children. Counts only rows the user owns — non-owned rows return
  // 0 so we never leak existence of another user's data.
  const variantCount = resume.isMaster
    ? await countVariantsByMasterId(resume.id, user.id)
    : 0;

  // The score the scorecard renders.
  //
  // It MUST be the score the last recompute produced. This used to
  // recompute the score with the SYNC engine on every render, which
  // meant the enhanced (Jev) score flashed on screen for a split second
  // and was then replaced by the older token-based one — the persisted
  // headline and the rendered headline disagreed, and the user watched
  // the number change twice.
  //
  // So: read the breakdown the last recompute persisted. Only when there
  // is no snapshot yet (a resume that has never been scored, or one
  // scored before this column existed) do we compute it here — and that
  // path is the sync engine, which is pure, instant and free.
  //
  // `resolveVariantScore` is the shared rule: the chat agent reads the
  // score through the SAME function, so the number the agent quotes is
  // the number on this screen. See `lib/variant-score.ts`.
  //
  // Per plan §"Key design decisions" #6 and acceptance criterion #8.
  const score = !resume.isMaster
    ? await resolveVariantScore({
        resumeId: resume.id,
        resume: data,
        job: data.jobContext ?? null
      })
    : null;

  const breakdown: ScoreBreakdown | null = score?.breakdown ?? null;
  const scoreSnapshot = score?.snapshot ?? null;

  // Compute dynamic improvement tips server-side (same pass as the
  // breakdown). Empty object when no JD / no resume envelope so the
  // panel falls back to the static CRITERIA_TIPS map at render time.
  const dynamicTips = breakdown
    ? buildDynamicTips(breakdown, data, data.jobContext ?? null)
    : {};

  // One resolver feeds both the scorecard's "N of M" copy and the
  // attention icons in the editor. A recompute refreshes this on the
  // server, so the provider must derive from the new prop rather than
  // snapshot it on mount.
  const measuredIssues = breakdown
    ? buildMeasuredIssues(breakdown, data, data.jobContext ?? null)
    : [];

  // The persisted per-leaf breakdown, so the inline-issue surface has
  // authoritative paths on FIRST render (no need to wait for the user to
  // click Recompute). Empty array when no snapshot has been written yet
  // — the controller falls back to the `defaultPathForCriterion`
  // heuristic.
  const initialMatchBreakdown: MatchBreakdown =
    (scoreSnapshot?.matchBreakdown as MatchBreakdown | null) ?? [];

  // Resolve the user's plan for Scout's chat surfacing (daily limit,
  // model label and Pro auto-tailor). Server-authoritative — a
  // devtools-tampered client can't grant itself Pro by changing a prop.
  // AI bullet rewrites are no longer plan-gated; every user gets the
  // same per-bullet attention icons and the same chat quota path.
  const subscription = await getSubscription();
  const planId: PlanId = isProEffective(subscription) ? 'pro' : 'free';
  // Seed the live model line from today's authoritative usage so a
  // reload after the 20-turn switch does not briefly claim Claude while
  // the route is already serving Beam. The first turn of the day sees
  // `turnsUsed === 0`; post-consume responses always carry the header.
  const todayUsage = await getTodayChatUsage(user.id);
  const initialModelLabel = chatModelLabelForTurn(planId, (todayUsage?.turnsUsed ?? 0) + 1);

  return (
    <ChatHandoffProvider>
      {/* `printable-root` opts this page into print isolation (see
          `docs/plans/print-default-opt-in.md`). Without it, the dashboard
          chrome's padding sits between the page box and the resume, so the
          PDF gets an extra band of white on top of the `@page` margin. */}
      <section className="printable-root flex-1 p-4 lg:p-8 space-y-6 max-w-7xl mx-auto">
      <header className="no-print flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1">
          <Button asChild variant="link" size="sm" className="px-0 h-auto text-muted-foreground">
            <Link href="/dashboard/resumes">
              <ArrowLeft className="mr-1 h-4 w-4" />
              All resumes
            </Link>
          </Button>
          <h1 className="text-lg lg:text-2xl font-medium flex items-center gap-2">
            <RenameResumeControl
              resumeId={resume.id}
              initialName={resume.name}
              showBranchIcon={!resume.isMaster}
            />
          </h1>
          <p className="text-sm text-muted-foreground">
            {resume.isMaster
              ? 'Your master resume. Variants branch off this without touching it.'
              : 'Variant tailored from a master resume.'}
          </p>
        </div>
        {resume.isMaster ? (
          <CreateVariantButton masterId={resume.id} />
        ) : null}
        <div className="flex items-center gap-2">
          {/* Cover letters are per variant: one letter answers one job.
              Plan: docs/plans/cover-letters.md */}
          {!resume.isMaster ? (
            <Button asChild variant="outline" size="sm">
              <Link
                href={`/dashboard/resumes/${resume.id}/cover-letter`}
                data-testid="cover-letter-link"
              >
                <FileText className="mr-1 h-4 w-4" />
                Cover letter
              </Link>
            </Button>
          ) : null}
          <PrintSettingsButton resumeId={resume.id} initialSettings={printSettings} />
          <ShareButton resumeId={resume.id} initialStatus={shareStatusView} />
          <PrintButton resumeId={resume.id} />
          <DeleteResumeButton
            resumeId={resume.id}
            resumeName={resume.name}
            isMaster={resume.isMaster}
            variantCount={variantCount}
            redirectOnDelete
          />
        </div>
      </header>

      <div
        className={
          showRightRail
            ? 'flex flex-col gap-6 lg:flex-row lg:items-start'
            : 'flex flex-col gap-6'
        }
      >
        <div className="min-w-0 flex-1">
          <VariantIssuesProvider issues={measuredIssues}>
            <EditableResume
              resumeId={resume.id}
              initialData={data}
              initialPrintSettings={printSettings}
              isMaster={resume.isMaster}
              initialDynamicTips={dynamicTips}
              canExportWord={PLANS[planId].wordExport}
            />
          </VariantIssuesProvider>
        </div>

        {showRightRail && (
          <div className="no-print flex w-full shrink-0 flex-col gap-4 lg:w-80 lg:sticky lg:top-4">
            <JdPanel resumeId={resume.id} jobContext={data.jobContext ?? null} />
            <ScorecardClient
              resumeId={resume.id}
              jobContext={data.jobContext ?? null}
              initialBreakdown={breakdown}
              initialDynamicTips={dynamicTips}
              initialMatchBreakdown={initialMatchBreakdown}
            />
            {/* AI Chat Assistant — visible on variants only */}
            <ChatBubble
              resumeId={resume.id}
              resumeName={resume.name}
              isPro={planId === 'pro'}
              // The displayed allowance comes from PLANS, not from a
              // string baked into the chat UI. It is informational: Free
              // keeps chatting past 20 turns on the $0 chain, so this is
              // the Pro-model allowance, not a hard turn gate.
              dailyLimit={
                Number.isFinite(PLANS[planId].chatMessagesPerDay)
                  ? PLANS[planId].chatMessagesPerDay
                  : null
              }
              modelLabel={initialModelLabel}
              hasJobContext={Boolean(data.jobContext)}
              autoPrompt={
                autoTailor && planId === 'pro' ? AUTO_TAILOR_PROMPT : undefined
              }
            />
          </div>
        )}
      </div>
      </section>
    </ChatHandoffProvider>
  );
}