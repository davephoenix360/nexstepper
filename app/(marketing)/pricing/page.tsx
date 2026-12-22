import { CheckoutButton } from './submit-button';
import { Card, CardContent } from '@/components/ui/card';
import { Check } from 'lucide-react';
import { PRICE_IDS, getStripePrices } from '@/lib/payments/stripe';
import { getSubscription } from '@/lib/db/queries';
import { isProEffective } from '@/lib/billing';
import { formatPrice } from '@/lib/format/currency';

// Render at request time so the build doesn't depend on a live Stripe API key.
// Phase 0: this lets Vercel deploys succeed without configuring Stripe yet.
// Re-enable ISR (`export const revalidate = 3600`) once real Stripe prices are wired.
export const dynamic = 'force-dynamic';

type Plan = {
  id: 'free' | 'pro';
  name: string;
  /** `null` for Free. For Pro, read live from Stripe so the displayed
   *  price + currency auto-track whatever the founder configures in
   *  the Stripe Dashboard — no code change required. */
  price: { unitAmount: number; currency: string } | null;
  interval: 'month' | null;
  /** Optional subtitle shown under the price (joke/copy line). */
  priceNote: string | null;
  features: string[];
  priceId: string | null;
  cta: string;
  highlight?: boolean;
};

/**
 * Brand voice: students-made-by-students, job-seekers-made-by-a-
 * job-seeker. Funny, self-aware, never precious. Copy is calibrated
 * to the founder's "buy me a coffee" framing — Pro is the price of
 * one latte; Free is genuinely useful, not a crippled teaser.
 *
 * Pricing is the coffee-cup tier. AI is cheap; the goal is to keep
 * the lights on while the user lands the gig. No upsell pressure,
 * no dark patterns.
 */
const FREE_FEATURES = [
  'Unlimited resumes',
  // Since 2026-11-24 the 20 is an allowance of Pro-model turns, not a
  // stop: chat continues on the $0 chain under a 600K daily token cap.
  '20 Pro messages/day, then free models',
  'All starter templates',
  // Pro packaging, Dec 2026 (docs/plans/pro-packaging.md). Numbers
  // mirror `PLANS.free.aiCoverLetters`; keep them in step.
  '1 AI-written cover letter to try',
  'PDF and plain-text export'
];

const PRO_FEATURES = [
  'Everything in Free, plus:',
  // Not "unlimited". `PLANS.pro.chatTokensPerDay` bounds spend at
  // 500K tokens/day (~$2.10/mo worst case at the chat model's list
  // price), and claiming otherwise is a false advertisement the moment
  // a user hits it. Free's 20 Pro turns are a separate, finite allowance;
  // its remaining chat runs on the $0 chain under a 600K token cap.
  'Generous AI chat — 500K tokens a day, resets at midnight',
  // `PLANS.pro.aiCoverLetters` / `wordExport`. Interview prep is gated
  // in PLANS too but is not built, so it is NOT listed (same rule as
  // the removed collab lines below).
  'Unlimited AI cover letters, tailored to each job',
  'Word (.docx) download for every resume',
  // REMOVED 2026-10-21: "Peer reviews" and "Real-time collaboration".
  // Neither exists. There is no reviews table, no invite flow, and
  // `lib/liveblocks/server.ts` is imported by nothing. Both were
  // advertised while Pro was soft-launched and nobody could reach the
  // purchase page — the first time this list was actually sellable we
  // checked. Do not re-add either until the feature is built.
  //
  // "Priority email support" has no queue or SLA either, but it is
  // true the moment support@nexstepper.com exists and gets answered:
  // Free users have no support channel to be deprioritised against.
  'Priority email support'
];

export default async function PricingPage() {
  const sub = await getSubscription();
  // `isProEffective` is the canonical "is this user Pro right now?"
  // predicate (lib/billing/types.ts). Use it instead of `sub.plan === 'pro'`
  // so a canceled-Pro / past_due / unpaid user sees Free as their current
  // plan — matching what `requirePro()` enforces server-side.
  const isPro = isProEffective(sub);

  // Pull the live Pro price from Stripe so the display auto-tracks
  // whatever the founder configures in the Dashboard. If Stripe is
  // unconfigured (no `STRIPE_PRICE_ID_PRO` env var), fall back to a
  // safe placeholder so the page still renders.
  let proPrice: Plan['price'] = null;
  if (PRICE_IDS.pro) {
    try {
      const prices = await getStripePrices();
      const proStripePrice = prices.find((p) => p.id === PRICE_IDS.pro);
      if (proStripePrice?.unitAmount != null && proStripePrice.currency) {
        proPrice = {
          unitAmount: proStripePrice.unitAmount,
          currency: proStripePrice.currency
        };
      }
    } catch {
      // Stripe unreachable in dev — fall through with the placeholder.
    }
  }

  const PLANS: Plan[] = [
    {
      id: 'free',
      name: 'Free',
      price: null,
      interval: null,
      priceNote: null,
      features: FREE_FEATURES,
      priceId: null,
      cta: 'Already on it'
    },
    {
      id: 'pro',
      name: 'Pro',
      price: proPrice,
      interval: proPrice ? 'month' : null,
      priceNote: proPrice
        ? 'less than your morning coffee, more useful than a LinkedIn coach'
        : null,
      features: PRO_FEATURES,
      // Live since 2026-10-21. Pro is sold: live Stripe product
      // prod_VTzO3C7OsTxptr, price price_1UT2DfRL5953MIrUXj3FsHMc
      // (CAD 5.00/month). `PRICE_IDS.pro` reads
      // `STRIPE_PRICE_ID_PRO`, which must be set in the deploy
      // environment or this silently falls back to the disabled button.
      priceId: PRICE_IDS.pro,
      cta: 'Upgrade to Pro',
      highlight: true
    }
  ];

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
      <div className="text-center mb-12">
        <h1 className="text-3xl font-bold text-foreground mb-3">
          Pricing for broke-but-brave job-seekers
        </h1>
        <p className="text-muted-foreground max-w-xl mx-auto">
          Free is genuinely useful. Pro is the price of a coffee — keeps
          the AI awake and the lights on while you land the gig.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {PLANS.map((plan) => {
          // Symmetric to the server gate: the Pro card is "current"
          // iff the user is Pro-effective; the Free card is "current"
          // iff the user is not. A canceled-Pro user therefore sees
          // Free as their current plan, not Pro.
          const isCurrent = plan.id === 'pro' ? isPro : !isPro;
          return (
            <Card
              key={plan.id}
              className={
                plan.highlight
                  ? 'border-primary border-2 shadow-lg relative'
                  : ''
              }
            >
              {plan.highlight && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-primary text-primary-foreground text-xs font-medium px-3 py-1 rounded-full">
                  Most popular
                </div>
              )}
              <CardContent className="pt-8 pb-6">
                <h2 className="text-xl font-semibold text-foreground mb-1">
                  {plan.name}
                </h2>
                <div className="mb-2">
                  {plan.price === null ? (
                    <span className="text-4xl font-bold text-foreground">
                      Free
                    </span>
                  ) : (
                    <>
                      <span className="text-4xl font-bold text-foreground">
                        {formatPrice(plan.price.unitAmount, plan.price.currency)}
                      </span>
                      <span className="text-base text-muted-foreground ml-1">
                        /{plan.interval}
                      </span>
                    </>
                  )}
                </div>
                {plan.priceNote && (
                  <p className="text-xs text-muted-foreground mb-6 italic">
                    {plan.priceNote}
                  </p>
                )}
                {!plan.priceNote && plan.price === null && <div className="mb-6" />}
                <ul className="space-y-3 mb-8">
                  {plan.features.map((feature, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <Check className="h-5 w-5 text-primary mt-0.5 flex-shrink-0" />
                      <span className="text-sm text-gray-700">{feature}</span>
                    </li>
                  ))}
                </ul>
                {isCurrent || plan.priceId === null ? (
                  plan.id === 'pro' && !isCurrent ? (
                    // Degraded fallback, kept on purpose: this branch is
                    // now reached only when `STRIPE_PRICE_ID_PRO` is unset
                    // in the deployed environment. A live mailto asking for
                    // interest beats a dead disabled button, and it is the
                    // single inbox thread for "I want Pro".
                    <a
                      href="mailto:hi@nexstepper.com?subject=Pro%20waitlist"
                      className="block w-full py-2 px-4 rounded-full text-sm font-medium bg-primary text-primary-foreground text-center hover:bg-primary/90 transition-colors"
                    >
                      {plan.cta}
                    </a>
                  ) : (
                    <button
                      disabled
                      className="w-full py-2 px-4 rounded-full text-sm font-medium bg-muted text-muted-foreground cursor-not-allowed"
                    >
                      {isCurrent ? '✓ Your current plan' : plan.cta}
                    </button>
                  )
                ) : (
                  <CheckoutButton priceId={plan.priceId} label={plan.cta} />
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <p className="text-center text-sm text-muted-foreground mt-12 max-w-md mx-auto">
        Free is everything most people need. Pro is CA$5 a month — cancel
        whenever.
      </p>
    </main>
  );
}
