/**
 * Pro packaging — what each plan unlocks beyond chat.
 *
 * Plan: docs/plans/pro-packaging.md. The numbers live in `PLANS`
 * (lib/db/schema.ts); this file turns them into yes/no answers so the
 * server actions, the pages and the client hints all ask the same
 * question the same way.
 *
 * Pure and client-safe: no DB, no session. Callers resolve the plan
 * server-side with `isProEffective()` and pass the resulting `PlanId`.
 */

import { PLANS } from '@/lib/db/schema';
import type { PlanId } from './types';

export type Entitlements = {
  /** How many variants may have an AI-written letter. */
  aiCoverLetters: number;
  wordExport: boolean;
  interviewPrep: boolean;
};

export function entitlementsFor(plan: PlanId): Entitlements {
  const p = PLANS[plan] ?? PLANS.free;
  return {
    aiCoverLetters: p.aiCoverLetters,
    wordExport: p.wordExport,
    interviewPrep: p.interviewPrep
  };
}

/**
 * May this user AI-generate (or AI-revise) the letter for one variant?
 *
 * - Pro: always.
 * - Free: yes for a variant whose letter the AI already wrote (they can
 *   keep refining the letter they tried), and yes for a new variant
 *   while they have fewer AI-written letters than the Free allowance.
 *
 * `aiLettersUsed` counts the user's letters with `generatedAt` set,
 * across all variants. `thisLetterGenerated` is whether this variant's
 * letter is one of them.
 */
export function canGenerateCoverLetter({
  plan,
  aiLettersUsed,
  thisLetterGenerated
}: {
  plan: PlanId;
  aiLettersUsed: number;
  thisLetterGenerated: boolean;
}): boolean {
  if (thisLetterGenerated) return true;
  return aiLettersUsed < entitlementsFor(plan).aiCoverLetters;
}

/** Shown when a Free user hits the cover letter allowance. */
export function coverLetterUpgradeMessage(plan: PlanId): string {
  const n = entitlementsFor(plan).aiCoverLetters;
  return `Free includes ${n} AI-written cover letter${n === 1 ? '' : 's'}. Upgrade to Pro for unlimited letters, or write this one by hand below.`;
}
