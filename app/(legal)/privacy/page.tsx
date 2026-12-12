import type { Metadata } from 'next';
import { Database, Share2, Scale, Trash2, Timer, KeyRound } from 'lucide-react';

import { PolicyNotice } from '../_components/policy-notice';
import { PolicyShell } from '../_components/policy-shell';
import { PolicySummary } from '../_components/policy-summary';

export const metadata: Metadata = {
  title: 'Privacy Policy — Nexstepper',
  description:
    'How Nexstepper collects, uses, retains, and shares your personal information, and the rights you have under GDPR, CCPA, and PIPEDA.',
  robots: { index: true, follow: true }
};

const LAST_UPDATED = '2026-12-12';

const toc = [
  { id: 'summary', label: 'Summary' },
  { id: 'information-we-collect', label: '1. Information we collect' },
  { id: 'how-we-use', label: '2. How we use information' },
  { id: 'legal-basis', label: '3. Legal basis for processing (GDPR)' },
  { id: 'subprocessors', label: '4. Subprocessors' },
  { id: 'cookies', label: '5. Cookies and tracking' },
  { id: 'retention', label: '6. Data retention' },
  { id: 'your-rights', label: '7. Your rights' },
  { id: 'international', label: '8. International transfers' },
  { id: 'children', label: '9. Children’s privacy' },
  { id: 'security', label: '10. Security' },
  { id: 'open-source', label: '11. Open-source + self-hosting' },
  { id: 'changes', label: '12. Changes to this policy' },
  { id: 'contact', label: '13. Contact' }
];

const summaryItems = [
  {
    icon: Database,
    question: 'What do you collect?',
    answer:
      'Your email and password (hashed), your resumes and job descriptions, and payment records if you ever subscribe.',
    href: 'information-we-collect'
  },
  {
    icon: Share2,
    question: 'Who sees my data?',
    answer:
      'Nobody, unless you make something public. Resume text is never sold. Named subprocessors are listed in full in section 4.',
    href: 'subprocessors'
  },
  {
    icon: Scale,
    question: 'What are my rights?',
    answer:
      'Access, correction, deletion, portability and objection — regardless of where you live. One email gets you started.',
    href: 'your-rights'
  },
  {
    icon: Trash2,
    question: 'How do I delete my data?',
    answer:
      'Self-serve from Settings → Security, or by emailing us. Deletion is irreversible and finishes within 30 days.',
    href: 'your-rights'
  },
  {
    icon: Timer,
    question: 'How long is it kept?',
    answer:
      'Until you delete it. Revisions are trimmed to 30; deleted accounts are purged within 30 days.',
    href: 'retention'
  },
  {
    icon: KeyRound,
    question: 'How is it protected?',
    answer:
      'Passwords hashed, sessions in httpOnly cookies, traffic encrypted, and every AI provider call scoped to your document.',
    href: 'security'
  }
];

export default function PrivacyPage() {
  return (
    <PolicyShell
      title="Privacy Policy"
      summary="What we collect, why we collect it, who else touches it, and how you take it all back — in plain English, with your rights under GDPR, CCPA and PIPEDA."
      lastUpdated={LAST_UPDATED}
      toc={toc}
      intro={<PolicySummary items={summaryItems} />}
    >
      <h2 id="summary">Summary</h2>
      <p>
        Nexstepper (&ldquo;Nexstepper&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) is an AI-assisted resume
        builder. We collect only the information we need to run the
        service, retain it only as long as we have a reason to, and give
        you tools to export or delete it on demand. We do not sell your
        personal information. We do not use your resume content to train
        third-party AI models. Subprocessors are listed in §4.
      </p>

      <h2 id="information-we-collect">1. Information we collect</h2>
      <p>We collect three categories of information:</p>
      <ul>
        <li>
          <strong>Account information you provide</strong> — email address,
          display name, and a hashed password. If you sign in with a
          third-party provider (e.g. Google) in the future, we receive the
          email and basic profile fields that provider exposes.
        </li>
        <li>
          <strong>Resume content you create</strong> — the master resume,
          its revisions, tailored variants, applications (job postings
          you&apos;ve attached), and AI-generated suggestions you accept or
          reject. This content is yours; we hold it to render the editor
          and to power features like ATS scoring.
        </li>
        <li>
          <strong>Usage information collected automatically</strong> — IP
          address, browser type, pages visited, and timestamps. We use
          this for security (rate limiting, abuse detection) and product
          analytics (which features get used). Analytics data is sent to
          PostHog and, for page views, to Vercel Web Analytics; see §4.
          Both run only if you allow analytics.
        </li>
      </ul>

      <h2 id="how-we-use">2. How we use information</h2>
      <p>We use the information above to:</p>
      <ul>
        <li>Operate the service (render your editor, score your resume, generate AI suggestions).</li>
        <li>Process your subscription if you upgrade to Pro (handled by Stripe; we never see your card number).</li>
        <li>Detect abuse, protect against security incidents, and enforce our Terms.</li>
        <li>Send transactional email (password reset, billing receipts), plus a welcome email and at most two getting-started reminders in your first few days, each with a one-click unsubscribe link — never marketing email without your explicit opt-in.</li>
        <li>Improve the product: aggregated, de-identified usage patterns. We do not use your resume content for AI training.</li>
      </ul>

      <h2 id="legal-basis">3. Legal basis for processing (GDPR)</h2>
      <p>
        Under the EU GDPR we process your personal data on the following
        bases:
      </p>
      <ul>
        <li>
          <strong>Contract (Art. 6(1)(b))</strong> — providing the service
          you signed up for, processing your subscription, storing your
          resume content.
        </li>
        <li>
          <strong>Legitimate interest (Art. 6(1)(f))</strong> — security,
          fraud prevention, basic product analytics. You can object at any
          time (see §7).
        </li>
        <li>
          <strong>Consent (Art. 6(1)(a))</strong> — only for optional
          features that aren&apos;t part of the core service (e.g. marketing
          email). You withdraw consent at any time.
        </li>
      </ul>

      <h2 id="subprocessors">4. Subprocessors</h2>
      <p>
        We share your information with the following subprocessors to run
        the service. Each is bound by a Data Processing Agreement.
      </p>
      <ul>
        <li><strong>Neon</strong> — managed Postgres database (US or EU region).</li>
        <li>
          <strong>Vercel</strong> — hosting, edge network, and Web
          Analytics.
          <ul>
            <li>
              <strong>Web Analytics (page views).</strong> Counts the
              pages visited and the number of visitors, so we can see
              which parts of the product get used. Vercel Web Analytics
              stores <strong>no cookie and no identifier on your
              device</strong>: a visitor is identified by a hash derived
              from the incoming request, valid for a single day and
              automatically discarded after 24 hours, and the data is
              aggregated so it cannot be traced to a person or
              reconstructed across sites. It does not receive your
              resume content, your email address, or anything you type.
              Like our PostHog analytics, it loads only after you allow
              analytics.
            </li>
          </ul>
        </li>
        <li><strong>Stripe</strong> — payment processing. Receives your email and billing details; never receives your resume content.</li>
        <li><strong>Resend</strong> — transactional and getting-started email (password reset, receipts, welcome and setup reminders). Receives your name and email address.</li>
        <li>
          <strong>PostHog</strong> — product analytics, AI observability, and
          (potentially) session replay. Three capabilities, same vendor:
          <ul>
            <li>
              <strong>Product analytics.</strong> Autocaptured pageviews,
              button clicks, form submissions, and custom events
              (<code>$pageview</code>, <code>$autocapture</code>, and our
              own events). Events are keyed by an opaque user ID, not your
              email or any resume content. We scrub user properties on
              account deletion (§7).
            </li>
            <li>
              <strong>AI observability.</strong> Every AI request (chat
              assistant, bullet rewrite, JD parser) sends PostHog the model
              name, latency, token counts, cost, error status, and a
              synthetic trace ID.{' '}
              <strong>We do not send your prompts or model responses.</strong>{' '}
              The SDK runs in privacy mode (configured in{' '}
              <code>lib/ai/providers.ts</code>), which excludes{' '}
              <code>$ai_input</code> and <code>$ai_output_choices</code> from
              captured events. PostHog otherwise retains large{' '}
              <code>$ai_*</code> properties for 30 days, then deletes them.
              Even with privacy mode off, this 30-day window applies.
            </li>
            <li>
              <strong>Session replay.</strong> <em>Not currently active.</em>{' '}
              The PostHog JS SDK ships with the recorder included but does
              not record sessions unless the feature is enabled in our
              PostHog project settings. If we turn it on in the future,
              form input values are masked by default (
              <code>maskAllInputs: true</code>), so passwords, resume
              content typed into form fields, and other sensitive inputs
              appear as <code>*</code> in replays. We will update this
              section before enabling recording.
            </li>
          </ul>
        </li>
        <li><strong>Sentry</strong> — error monitoring. Errors are automatically scrubbed of PII by Sentry&apos;s default data-scrubbing rules.</li>
        <li>
          <strong>Vercel AI Gateway</strong> — routes AI requests to model providers (see below).
          Receives your resume content + your prompt; the gateway returns the model&apos;s
          response. See §8 for retention behaviour.
          <br />
          <strong>Actual model providers</strong> (configured in{' '}
          <code>lib/ai/providers.ts</code>):
          <ul>
            <li><strong>Mistral</strong> (<code>mistral/mistral-nemo</code>) — primary for structured extraction (JD/resume parsing, formatting, scoring intent).</li>
            <li><strong>Anthropic</strong> (<code>anthropic/claude-haiku-5.5</code>) — primary for the AI chat assistant on the Pro plan and on a Free user&apos;s first 20 messages each day, which can read your resume and propose edits to it.</li>
            <li><strong>Reflection</strong> (<code>reflection/beam-free</code>) — primary for the AI chat assistant after a Free user&apos;s first 20 messages each day, and a fallback on the Pro chain. Every entry on that post-allowance Free chain is priced at $0.</li>
            <li><strong>Amazon</strong> (<code>amazon/nova-micro</code>) — first fallback for the Pro chat chain and second fallback for structured extraction.</li>
            <li><strong>OpenAI</strong> (<code>openai/gpt-4o-mini</code>) — last fallback for structured extraction only.</li>
            <li><strong>Z.ai</strong> (<code>zai/glm-5.3-flash</code>) — second fallback for the Pro chat chain.</li>
            <li><strong>NVIDIA</strong> (<code>nvidia/nemotron-3.5-lightning-free</code>) — final fallback for the chat assistant on both chains.</li>
            <li>
              <strong>TypeSafe</strong> (<code>typesafe-ai/jev</code>) — the
              decision model behind the enhanced ATS score. It receives your
              resume text and the job description&apos;s requirement lists to
              measure which requirements your resume evidences and how
              strongly. It does not receive your conversation history, and
              the request is pinned to TypeSafe&apos;s zero-data-retention
              endpoint.
            </li>
          </ul>
          The fallback chain kicks in only when the previous model fails or
          times out. Your prompt is sent to at most one provider per
          request. We may swap the primary or fallbacks without notice
          (e.g. if a provider&apos;s free tier changes); the current
          configuration is always visible at the GitHub link in §11.
          <br />
          <br />
          <strong>Chat assistant scope.</strong> The chat assistant
          receives your full resume and conversation history, and may
          propose edits to your resume content. Structured extraction
          (parsing a job description or a resume) also receives your
          content, but operates one-shot and keeps no conversation history.
          Model providers process this content solely to return a response
          to your request; see §8 for retention.
        </li>
      </ul>
      <p>
        <strong>Configured but not currently active.</strong> We have
        client SDKs wired for <strong>Inngest</strong> (background
        jobs) and <strong>Liveblocks</strong> (real-time collaboration,
        planned for Phase 5). Neither processes user data today. When
        either ships, we will update this list before the change takes
        effect.
      </p>
      <p>
        We will give you 30 days&apos; notice via email before adding a new
        subprocessor that handles personal data. Continued use of the
        service after notice is your consent; you may export or delete
        your data before the change takes effect.
      </p>

      <h2 id="cookies">5. Cookies and tracking</h2>
      <p>
        We use the minimum cookies necessary. See our{' '}
        <a href="/cookies">Cookie Policy</a> for the full list, including
        retention times and how to disable non-essential cookies.
      </p>

      <h2 id="retention">6. Data retention</h2>
      <p>
        We retain your account data for as long as your account is active.
        Specific retention windows:
      </p>
      <ul>
        <li>
          <strong>Account profile, resumes, chat history</strong> — until
          you delete your account or 24 months after your last login,
          whichever comes first.
        </li>
        <li>
          <strong>Billing records</strong> — 7 years (tax / financial
          audit requirement). Contains your name, email, invoice amount,
          and last 4 digits of card. Card numbers never touch our
          servers.
        </li>
        <li>
          <strong>Stripe webhook event log</strong> — append-only; pruned
          after 30 days. Used for idempotency; retained on a legal
          obligation basis.
        </li>
        <li>
          <strong>Backups</strong> — Neon PIT backups retained 7 days (or
          per your plan tier). Backups are scrubbed of personal data on
          the same 30-day rolling cycle as live data.
        </li>
      </ul>

      <h2 id="your-rights">7. Your rights</h2>
      <p>You have the right to:</p>
      <ul>
        <li><strong>Access</strong> — see what we hold. Go to <code>/dashboard/security</code> and click <em>Download my data</em>; the file is generated and downloaded instantly as JSON.</li>
        <li><strong>Portability</strong> — receive your data in a structured, machine-readable format. Same export as above.</li>
        <li><strong>Deletion</strong> — request erasure of your data. Same <code>/dashboard/security</code> page, <em>Delete Account</em> button. We erase across our database, our payment processor, and our analytics. Most deletions complete in under 60 seconds; some third-party processors may take up to 30 days.</li>
        <li><strong>Correction</strong> — edit your profile information from <code>/dashboard/general</code>.</li>
        <li><strong>Object / restrict</strong> — email <code>privacy@nexstepper.com</code>. We&apos;ll respond within 30 days.</li>
        <li><strong>Withdraw consent</strong> — for any optional processing (e.g. marketing email), unsubscribe link in the email itself or contact us.</li>
      </ul>
      <p>
        <strong>California residents (CCPA/CPRA):</strong> you also have
        the right to (a) know what categories of personal information we
        collect (see §1), (b) opt out of sale or sharing (we don&apos;t sell
        or share), (c) limit use of sensitive personal information (we
        don&apos;t collect any under CPRA&apos;s definition), and (d) non-
        discrimination for exercising these rights.
      </p>
      <p>
        <strong>Canadian residents (PIPEDA):</strong> the same access,
        correction, and deletion rights apply. To file a complaint with
        the Office of the Privacy Commissioner of Canada, visit{' '}
        <a href="https://www.priv.gc.ca/">
          priv.gc.ca
        </a>
        .
      </p>
      <p>
        <strong>EU/UK residents (GDPR):</strong> you may lodge a complaint
        with your supervisory authority. The list of EU DPAs is at{' '}
        <a href="https://edpb.europa.eu/about-edpb/about-edpb/members_en">
          edpb.europa.eu
        </a>
        ; the UK ICO is at{' '}
        <a href="https://ico.org.uk/">ico.org.uk</a>.
      </p>

      <h2 id="international">8. International transfers</h2>
      <p>
        Nexstepper is operated from the United States. If you use the service
        from outside the US, your information will be transferred to and
        processed in the US. We rely on the European Commission&apos;s
        Standard Contractual Clauses (2021/914) and the UK International
        Data Transfer Addendum for transfers from the EU/UK to the US.
        AI Gateway model providers may process your prompts in their own
        regions; the Vercel AI Gateway routes per their published policy.
      </p>

      <h2 id="children">9. Children&apos;s privacy</h2>
      <p>
        Nexstepper is not directed at children under 16. We do not knowingly
        collect personal information from children. If you believe a
        child has signed up, email <code>privacy@nexstepper.com</code> and we
        will delete the account.
      </p>

      <h2 id="security">10. Security</h2>
      <p>
        We protect your data with industry-standard measures: TLS in
        transit, AES-256 at rest (via Neon&apos;s encryption), bcrypt-hashed
        passwords (via Better Auth), strict role-based access controls on
        internal systems, and continuous monitoring via Sentry. No system
        is perfectly secure; if you discover a vulnerability, please email{' '}
        <code>security@nexstepper.com</code> (PGP key on request).
      </p>

      <h2 id="open-source">11. Open-source + self-hosting</h2>
      <p>
        The Nexstepper source code is released under the
        <a href="https://opensource.org/licenses/MIT" rel="noreferrer">MIT license</a>.
        This Privacy Policy covers only the <strong>hosted</strong>{' '}
        service at <code>nexstepper.com</code>.
      </p>
      <p>
        If you self-host the code on your own infrastructure, you are the
        data controller for any data your users put into the system. The
        Nexstepper privacy policy does not apply to your instance. You are
        responsible for:
      </p>
      <ul>
        <li>Publishing your own privacy policy that names you as the controller.</li>
        <li>Listing the subprocessors <em>you</em> actually use (Stripe, Resend, AI providers, etc. — likely the same as ours, but it&apos;s your call).</li>
        <li>Responding to user data-access, deletion, and portability requests within the timelines required by your jurisdiction.</li>
        <li>Compliance with GDPR, CCPA, PIPEDA, or any other applicable privacy laws based on where your users live.</li>
      </ul>
      <p>
        See <a href="/SELF_HOSTING">self-hosting guide</a> for the full
        checklist.
      </p>

      <h2 id="changes">12. Changes to this policy</h2>
      <p>
        We will post material changes here at least 14 days before they
        take effect and email active users. Non-material changes (typo
        fixes, clarifications) are logged in the revision history below.
      </p>
      <ul>
        <li><strong>2026-09-24</strong> — initial version (generated from Termly open templates).</li>
        <li><strong>2026-09-24</strong> — added §11 &ldquo;Open-source + self-hosting&rdquo; scope clarification (the Nexstepper hosted service and your self-hosted instance have separate data-controller relationships).</li>
        <li><strong>2026-09-25</strong> — expanded §4 PostHog entry into three sub-capabilities (product analytics, AI observability, session replay) and clarified that AI observability runs in privacy mode so prompts and responses are never sent to PostHog.</li>
        <li><strong>2026-11-02</strong> — added Vercel Web Analytics (page views and visitors) to §1 and §4. It sets no cookie and stores no identifier on your device — the visitor hash is derived from the request and discarded after 24 hours — and it loads only if you allow analytics, the same as PostHog. §1 now names both analytics providers.</li>
        <li><strong>2026-11-24</strong> — clarified §4 that Free users&apos; first 20 chat messages each day use the Pro model chain and later messages use the $0 model chain. No new recipient, data category, or purpose.</li>
        <li><strong>2026-12-12</strong> — new accounts receive a welcome email and up to two getting-started reminders (skipped once you have done the step they remind you about). Every one has a one-click unsubscribe link that works without signing in. Resend already sent our email; no new recipient.</li>
      </ul>

      <h2 id="contact">13. Contact</h2>
      <p>
        Privacy questions: <code>privacy@nexstepper.com</code>.
        <br />
        Security disclosures: <code>security@nexstepper.com</code>.
        <br />
        Postal: <em>available on request</em> (we&apos;re a small team; email
        is the fastest path).
      </p>

      <PolicyNotice lastUpdated={LAST_UPDATED} />
    </PolicyShell>
  );
}