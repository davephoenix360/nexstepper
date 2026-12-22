import 'server-only';

import { and, count, eq } from 'drizzle-orm';

import { db } from '@/lib/db/drizzle';
import { applications, resumeVariants, resumes, user } from '@/lib/db/schema';

import type { LifecycleUserSnapshot } from './decide';

/**
 * DB reads/writes for lifecycle email. Feature-scoped query file per
 * AGENTS.md principle 6.
 */

export async function loadLifecycleSnapshot(
  userId: string
): Promise<LifecycleUserSnapshot> {
  const [row] = await db
    .select({
      id: user.id,
      email: user.email,
      name: user.name,
      lifecycleEmailsOptOut: user.lifecycleEmailsOptOut
    })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);

  if (!row) {
    return { user: null, masterResumeCount: 0, scoredVariantCount: 0 };
  }

  const [[masters], [scored]] = await Promise.all([
    db
      .select({ n: count() })
      .from(resumes)
      .where(and(eq(resumes.userId, userId), eq(resumes.isMaster, true))),
    db
      .select({ n: count() })
      .from(resumeVariants)
      .innerJoin(applications, eq(resumeVariants.applicationId, applications.id))
      .where(eq(applications.userId, userId))
  ]);

  return {
    user: row,
    masterResumeCount: Number(masters?.n ?? 0),
    scoredVariantCount: Number(scored?.n ?? 0)
  };
}

/** Idempotent: returns true if a user row was found. */
export async function setLifecycleEmailsOptOut(
  userId: string,
  optOut: boolean
): Promise<boolean> {
  const updated = await db
    .update(user)
    .set({ lifecycleEmailsOptOut: optOut })
    .where(eq(user.id, userId))
    .returning({ id: user.id });
  return updated.length > 0;
}
