'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

export function UnsubscribeStatus() {
  const invalid = useSearchParams().get('status') === 'invalid';
  return invalid ? <Invalid /> : <Done />;
}

function Done() {
  return (
    <div data-testid="unsubscribe-done">
      <h1 className="mb-4 text-2xl font-semibold">You’re unsubscribed</h1>
      <p className="mb-4 text-muted-foreground">
        We won’t send you any more Nexstepper tips or reminders. Account
        emails, such as password resets, will still reach you when you ask
        for them.
      </p>
      <p className="text-muted-foreground">
        Changed your mind or have feedback?{' '}
        <Link href="/feedback" className="underline hover:text-foreground">
          Tell us
        </Link>
        .
      </p>
    </div>
  );
}

function Invalid() {
  return (
    <div data-testid="unsubscribe-invalid">
      <h1 className="mb-4 text-2xl font-semibold">That link didn’t work</h1>
      <p className="mb-4 text-muted-foreground">
        The unsubscribe link looks incomplete, so nothing was changed. Try
        clicking it again from the email, or{' '}
        <Link href="/feedback" className="underline hover:text-foreground">
          send us a note
        </Link>{' '}
        and we’ll take you off the list.
      </p>
    </div>
  );
}

