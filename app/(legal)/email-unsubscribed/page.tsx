import type { Metadata } from 'next';
import { Suspense } from 'react';

import { UnsubscribeStatus } from './unsubscribe-status';

export const metadata: Metadata = {
  title: 'Email preferences — Nexstepper',
  robots: { index: false, follow: false }
};

/**
 * Landing page for the one-click unsubscribe link in lifecycle email
 * (`/api/auth/lifecycle-email/unsubscribe` redirects here). Static on
 * purpose — it reads no session, so it prerenders and costs no
 * Serverless Function. The only dynamic bit, `?status=invalid`, is read
 * client-side inside a Suspense boundary.
 */
export default function EmailUnsubscribedPage() {
  return (
    <main className="mx-auto max-w-xl px-6 py-16">
      <Suspense
        fallback={
          <h1 className="mb-4 text-2xl font-semibold">Email preferences</h1>
        }
      >
        <UnsubscribeStatus />
      </Suspense>
    </main>
  );
}
