# Free chat: 20 Pro-chain turns, then $0 fallback — Plan

## Objective
Free users currently get a $0-only chat model chain from their first message, even though the product now wants the first 20 messages/day to demonstrate the same Scout experience Pro users get. After that allowance, chat must keep working on the existing $0 chain under a finite daily token safety cap, rather than returning a turn-limit 429. The UI must make the model switch visible and describe the allowance honestly.

## User-visible behavior
- A Free user's first 20 chat turns/day use the Pro chain: `anthropic/claude-haiku-5.5` with its measured fallback chain.
- From turn 21/day onward, a Free user is routed to `reflection/beam-free` → `nvidia/nemotron-3.5-lightning-free` instead of receiving `RATE_LIMITED`.
- The safety cap is a raised daily token budget of **600,000 tokens** for Free. It bounds the $0 fallback while leaving enough headroom for 20 measured Pro-chain turns (~416K tokens) plus roughly a dozen $0 turns.
- A token-cap rejection remains a distinct `TOKEN_LIMIT_REACHED` 429 and names the Free allowance, not a Pro one.
- The chat badge reads `20 Pro messages/day, then free models`; the live model line switches from `Scout · Claude Haiku 5.5` to `Scout · Beam` (or the actual fallback model the route used).
- The agent intro bubble says the Free plan includes 20 Pro-model messages a day and then free models.

## Scope (in)
- Pure per-turn chat model resolution from `(plan, turnsUsed)`.
- Atomic turn consumption that continues past 20 for Free, while retaining the token-cap gate.
- Explicit plan information in the quota rejection decision; no inference from finite vs infinite turn limits.
- `X-Chat-Model` response header, consumed by `useChatStream` so the open panel updates live.
- Server page initial model label based on today's consumed turns, so a reload after the switch does not lie.
- Updated copy in `ChatWindow`, `ChatInput`, and `AgentIntroBubble`.
- Unit and interaction test updates.

## Non-goals (out of this plan)
- Changing Pro's model chain, turn policy, or 500K token cap.
- Adding a new database column or migration; the existing `chat_usage.turns_used` / `tokens_used` rows are enough.
- Adding a new model or changing the measured fallback order.
- Exact pre-flight token accounting. The cap stays a soft cap by design.
- Re-opening the 2026-11-01 decision that Free must have a $0 chain. This plan supersedes only the point at which that chain begins.

## Architecture
```text
POST /api/chat
  → requireUser + load subscription plan
  → tryConsumeChatTurn(userId, effectiveTurnLimit, planTokenLimit)
       Free: no turn gate, token gate remains
       Pro: no turn gate (current behavior)
  → resolveChatModelForTurn(plan, usage.turnsUsed)
       Free 1..20 → Pro chain
       Free 21+   → $0 chain
       Pro        → Pro chain
  → stream response + chatResponseHeaders({
       sessionId, turnsUsed, allowanceLimit, modelLabel
     })
  → on rejection: decideChatQuotaRejection({ ..., plan })
```

The turn counter stays authoritative and is consumed before the model call. The token gate stays in the same atomic `ON CONFLICT ... WHERE` so concurrent turns cannot all slip past it. A separate `plan` argument replaces the old "finite turn limit means Free" inference in `decideChatQuotaRejection`.

## Files
- **New:** `docs/plans/free-chat-pro-turns-then-fallback.md`
- **Changed:**
  - `lib/db/schema.ts` — Free `chatTokensPerDay` 300K → 600K with rationale.
  - `lib/ai/providers.ts` — per-turn resolver and label resolver.
  - `lib/billing/chat-quota.ts` — explicit plan-aware rejection copy.
  - `lib/chat/response-headers.ts` — model-label header and allowance semantics.
  - `lib/chat/agent-intro.ts` — Free allowance copy.
  - `app/api/chat/route.ts` — turn consumption and routing decision.
  - `app/(dashboard)/dashboard/resumes/[id]/page.tsx` — initial model label from today's usage.
  - `components/chat/use-chat-stream.ts` — consume the model header.
  - `components/chat/chat-bubble.tsx` — live model state and handoff path.
  - `components/chat/chat-window.tsx` — badge/model-line copy.
  - `components/chat/chat-input.tsx` — quota readout/copy.
  - `components/chat/agent-intro-bubble.tsx` — allowance line.
  - `tests/unit/ai/providers.test.ts`
  - `tests/unit/billing/chat-quota.test.ts`
  - `tests/unit/chat/response-headers.test.ts`
  - `tests/unit/chat/agent-intro.test.ts`
  - `tests/unit/chat/daily-limit.test.ts`
  - related interaction tests

## DB / schema
- Migrations: none.
- New tables / columns / indexes: none.
- Env vars: none.

## Dependencies
- npm packages: none.
- External services: none.
- Env keys: none.

## Risks
1. **A Free user could spend past the 20-turn allowance on expensive tokens.** The 20-turn boundary is driven by the post-consume counter from the same atomic row, and the 600K token cap remains in the same predicate. Worst-case overshoot stays about one turn because usage is recorded after the stream drains.
2. **The UI could show the wrong model after a reload or fallback.** The server page seeds the label from today's usage; every streamed response carries the actual routed model label in `X-Chat-Model`; the client updates from that header, not from its own arithmetic.
3. **The old Free-chain tests would keep pinning the removed behavior.** Tests are updated to assert the new boundary, including turns 19/20/21 and the preserved token-cap rejection.

## Acceptance criteria
- [ ] Free turn 1–20 resolves to `CHAT_MODEL` + `CHAT_FALLBACKS`.
- [ ] Free turn 21+ resolves to `FREE_CHAT_MODEL` + `FREE_CHAT_FALLBACKS`.
- [ ] Pro always resolves to the Pro chain.
- [ ] Free turn 21 is not rejected on turns; a token-cap rejection still returns `TOKEN_LIMIT_REACHED` with Free wording.
- [ ] `X-Chat-Usage`, `X-Chat-Limit`, and `X-Chat-Model` are present and ASCII-safe.
- [ ] Chat UI shows `20 Pro messages/day, then free models` and updates the model line to Beam after turn 20.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` pass.

## Test plan
- Unit: resolver boundary, quota decision, response headers, allowance copy, source-level UI copy guards.
- Interaction: chat handoff/model label updates and intro badge copy.
- Manual smoke: on a Free account, send turn 20 and 21 and confirm the header/log/label changes and no 429 at turn 21; force the token cap and confirm the distinct notice.

## Rollback plan
Revert the commit. The DB shape is unchanged; a stale `chat_usage` row resets at UTC midnight. The prior behavior (Free always `$0`, turn 21 rejected) returns with the code.

## Open questions
None. The 600K cap is chosen from the measured ~20.8K/turn Pro-chain cost (20 turns ≈ 416K) plus headroom for fallback turns.
