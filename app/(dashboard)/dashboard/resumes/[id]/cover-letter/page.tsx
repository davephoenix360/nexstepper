import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  countAiCoverLetters,
  getCoverLetter,
  getResume,
  getSubscription,
  getUser
} from '@/lib/db/queries';
import {
  canGenerateCoverLetter,
  coverLetterUpgradeMessage
} from '@/lib/billing/entitlements';
import { isProEffective } from '@/lib/billing/types';
import { hashJobDescription } from '@/lib/chat/first-session-analysis';
import {
  coerceCoverLetterContent,
  defaultCoverLetterContent,
  splitLetterText,
  type CoverLetterContent
} from '@/lib/cover-letter/document';
import {
  coercePrintSettings,
  printSettingsToCssVars
} from '@/lib/print-settings';

import { CoverLetterEditor } from './_components/cover-letter-editor';

/**
 * Cover letter for one tailored variant — RSC.
 *
 * Plan: docs/plans/cover-letters.md
 *
 * Variants only: a cover letter answers one job, and only a variant
 * has a job description. A master redirects back to its editor.
 *
 * `printable-root` opts the page into print isolation, so Print
 * outputs only the letter, at the variant's own page settings.
 */

type RouteParams = { id: string };

export async function generateMetadata({
  params
}: {
  params: Promise<RouteParams>;
}): Promise<Metadata> {
  const { id } = await params;
  const user = await getUser();
  if (!user) return { title: 'Cover letter' };
  const result = await getResume(id, user.id);
  if (!result) return { title: 'Cover letter' };
  return { title: `${result.resume.name} — Cover letter` };
}

export default async function CoverLetterPage({
  params
}: {
  params: Promise<RouteParams>;
}) {
  const { id } = await params;

  const user = await getUser();
  if (!user) redirect('/sign-in');

  const result = await getResume(id, user.id);
  if (!result) notFound();

  const { resume, data } = result;
  if (resume.isMaster) redirect(`/dashboard/resumes/${id}`);

  const letter = await getCoverLetter(resume.id, user.id);
  const jdText = data.jobContext?.description?.trim() ?? '';

  // Pro packaging: explain the Free allowance before the click. The
  // generate action re-checks this server-side.
  const plan = isProEffective(await getSubscription()) ? 'pro' : 'free';
  const aiAllowed =
    plan === 'pro' ||
    canGenerateCoverLetter({
      plan,
      aiLettersUsed: await countAiCoverLetters(user.id),
      thisLetterGenerated: Boolean(letter?.generatedAt)
    });

  // The letter was generated against a JD that has since changed.
  const writtenForOldJd = Boolean(
    letter?.jdHash && jdText && letter.jdHash !== hashJobDescription(jdText)
  );

  const printVars = printSettingsToCssVars(coercePrintSettings(resume.printSettings));
  const job = data.jobContext;
  const target = [job?.title, job?.company].filter(Boolean).join(' at ');

  // Structured content when saved; a letter from before the structured
  // editor (plain body only) is upgraded by splitting its greeting off.
  const initialContent: CoverLetterContent = (() => {
    const stored = coerceCoverLetterContent(letter?.content);
    if (stored) return stored;
    const base = defaultCoverLetterContent({
      basics: data.sections.basics,
      templateId: data.template,
      jobTitle: job?.title,
      company: job?.company
    });
    if (!letter?.body?.trim()) return base;
    const split = splitLetterText(letter.body);
    return { ...base, greeting: split.greeting ?? base.greeting, body: split.body };
  })();

  return (
    <section className="printable-root flex-1 p-4 lg:p-8 space-y-6 max-w-7xl mx-auto">
      <header className="no-print space-y-1">
        <Button asChild variant="link" size="sm" className="px-0 h-auto text-muted-foreground">
          <Link href={`/dashboard/resumes/${id}`}>
            <ArrowLeft className="mr-1 h-4 w-4" />
            Back to resume
          </Link>
        </Button>
        <h1 className="text-lg lg:text-2xl font-medium">Cover letter</h1>
        <p className="text-sm text-muted-foreground">
          {target
            ? `For ${target}, written from "${resume.name}".`
            : `Written from "${resume.name}" and its job description.`}
        </p>
        {writtenForOldJd ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            This letter was written for an earlier version of the job
            description. Regenerate it to match the current one.
          </p>
        ) : null}
      </header>

      <CoverLetterEditor
        resumeId={resume.id}
        basics={data.sections.basics}
        templateId={data.template}
        printVars={printVars}
        initialContent={initialContent}
        hasJobDescription={jdText.length > 0}
        aiLockedMessage={aiAllowed ? null : coverLetterUpgradeMessage(plan)}
      />
    </section>
  );
}
