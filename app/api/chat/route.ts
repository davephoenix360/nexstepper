import 'server-only';
import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import {
  streamText,
  stepCountIs,
  type ModelMessage,
  type ToolSet,
  type ToolResultPart
} from 'ai';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';

import { auth } from '@/lib/auth';
import { db } from '@/lib/db/drizzle';
import { resumes } from '@/lib/db/schema';
import {
  appendChatMessage,
  addChatTokens,
  createChatSession,
  getChatMessages,
  getChatSession,
  getResume,
  getSubscription,
  countVariantsByMasterId,
  listChatSessions,
  parseChatToolCalls,
  getTodayChatUsage,
  tryConsumeChatTurn,
  updateChatSessionTitle,
  getLatestResumeAnalysis
} from '@/lib/db/queries';
import { PLANS } from '@/lib/db/schema';
import { asPlanId } from '@/lib/billing';
import { decideChatQuotaRejection } from '@/lib/billing/chat-quota';
import { buildSystemPrompt, type ResumeKind } from '@/lib/chat/system-prompt';
import { chatResponseHeaders } from '@/lib/chat/response-headers';
import { hashJobDescription } from '@/lib/chat/first-session-analysis';
import type { FirstSessionAnalysis } from '@/lib/chat/first-session-analysis';
import { coercePrintSettings } from '@/lib/print-settings';
import { resolveVariantScore } from '@/lib/variant-score';
import { CHAT_TOOLS } from '@/lib/chat/tools';
import { executeTool } from '@/lib/chat/execute-tool';
import {
  getModel,
  resolveChatModelForTurn,
  chatModelLabelForTurn,
  CHAT_MAX_OUTPUT_TOKENS,
  CHAT_MAX_STEPS
} from '@/lib/ai/providers';
import { trackServer } from '@/lib/posthog/server';
import { PostHogEvents } from '@/lib/posthog/events';
import { recomputeVariantScore } from '@/lib/scoring-async/recompute-variant';
import {
  editResumeHasMeasuredLeafEdit,
  toolResultSucceeded
} from '@/lib/chat/score-mutation';

// ─── Resume-kind context ─────────────────────────────────────────────────────

/**
 * Work out whether the chat is attached to a master resume or a variant, and
 * name the parent master.
 *
 * Without this the assistant had no idea which kind of resume it was looking
 * at, so it could not give kind-aware advice — and a user asking "is this my
 * master?" got a guess. It also changes what good editing looks like: a
 * master should stay general, a variant is allowed to be narrow.
 *
 * Cheap enough to run per turn: one indexed count plus, for a variant, one
 * primary-key lookup.
 */
async function resolveResumeKind(
  resume: { id: string; isMaster: boolean; parentResumeId: string | null },
  userId: string
): Promise<ResumeKind> {
  if (resume.isMaster) {
    const variantCount = await countVariantsByMasterId(resume.id, userId).catch(
      () => 0
    );
    return { isMaster: true, variantCount };
  }

  let parentResumeName: string | undefined;
  let variantCount = 0;
  if (resume.parentResumeId) {
    const [parent] = await db
      .select({ name: resumes.name })
      .from(resumes)
      .where(
        and(eq(resumes.id, resume.parentResumeId), eq(resumes.userId, userId))
      )
      .limit(1);
    parentResumeName = parent?.name;
    variantCount = await countVariantsByMasterId(
      resume.parentResumeId,
      userId
    ).catch(() => 0);
  }

  return { isMaster: false, parentResumeName, variantCount };
}

// ─── Request / response types ─────────────────────────────────────────────────

const SendMessageSchema = z.object({
  // `null` is the "start a new conversation" case — the route creates
  // a session below. `undefined` covers "field omitted entirely".
  sessionId: z.string().nullable().optional(),
  resumeId: z.string(),
  message: z.string().min(1).max(4000)
});

const ListSessionsSchema = z.object({
  resumeId: z.string()
});

/** The `value` shape a `tool-result` part is allowed to carry. */
type ToolResultValue = Extract<ToolResultPart['output'], { type: 'json' }>['value'];

/**
 * Coerce an arbitrary value from the JSONB `tool_result` column into
 * something the AI SDK will accept as a `JSONValue` inside a
 * `tool-result` part.
 *
 * A round-trip through `JSON.stringify` is the honest coercion: it drops
 * `undefined`, converts `Date`s and `BigInt`s, and throws on cycles — which
 * is why it is wrapped. Without this, a non-serialisable value would be
 * stringified by the SDK as `[object Object]` and the model would read a
 * successful tool call as a broken one.
 */
function toJsonValue(raw: unknown): ToolResultValue {
  if (raw === null) return null;
  if (
    typeof raw === 'string' ||
    typeof raw === 'number' ||
    typeof raw === 'boolean'
  ) {
    return raw;
  }
  try {
    return JSON.parse(JSON.stringify(raw)) as ToolResultValue;
  } catch {
    return String(raw);
  }
}

// ─── GET /api/chat?resumeId=…&sessionId=… ─────────────────────────────────────
//
// Two flavours:
//   ?resumeId=…                → list the user's chat sessions for this resume
//   ?resumeId=…&sessionId=…    → list that session's messages (in chronological order)
//
// `sessionId` requires `resumeId` so the ownership check can run on the resume
// before we return any session/message data.

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const resumeId = searchParams.get('resumeId');
  const sessionId = searchParams.get('sessionId');

  const parsed = ListSessionsSchema.safeParse({ resumeId });
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid resumeId' }, { status: 400 });
  }

  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const userId = session.user.id;

  const [ownership] = await db
    .select({ id: resumes.id })
    .from(resumes)
    .where(and(eq(resumes.id, parsed.data.resumeId), eq(resumes.userId, userId)))
    .limit(1);

  if (!ownership) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // ── Session messages ─────────────────────────────────────────────────────
  if (sessionId) {
    const owned = await getChatSession(sessionId, userId);
    if (!owned || owned.resumeId !== resumeId) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }
    const rows = await getChatMessages(sessionId);
    // Map DB rows → ChatMessageRow shape the client expects.
    // `toolCalls` is stored as a JSON string in the JSONB column; parse it back.
    const messages = rows.map((row) => ({
      id: row.id,
      role: row.role as 'user' | 'assistant',
      content: row.content,
      toolCalls: parseChatToolCalls(row.toolCalls),
      toolResult: (row.toolResult ?? undefined) as unknown
    }));
    return NextResponse.json({
      session: {
        id: owned.id,
        title: owned.title,
        updatedAt: owned.updatedAt
      },
      messages
    });
  }

  // ── Sessions list ─────────────────────────────────────────────────────────
  const sessions = await listChatSessions(userId, parsed.data.resumeId);
  return NextResponse.json({ sessions });
}

// ─── POST /api/chat ──────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const json = await req.json().catch(() => null);
  const parsed = SendMessageSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request', details: parsed.error.flatten() }, { status: 400 });
  }

  const { sessionId: existingSessionId, resumeId, message } = parsed.data;

  // ── Auth ──────────────────────────────────────────────────────────────────
  const authSession = await auth.api.getSession({ headers: await headers() });
  if (!authSession?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const userId = authSession.user.id;

  // ── Ownership check ───────────────────────────────────────────────────────
  const resume = await getResume(resumeId, userId);
  if (!resume) {
    return NextResponse.json({ error: 'Resume not found' }, { status: 404 });
  }

  // ── Quota gate (atomic, plan-aware) ──────────────────────────────────────
  //
  // Consumes the turn in the SAME statement that checks it, so
  // concurrent requests can't race past the limit. Previously this
  // was a SELECT-then-compare-then-increment (increment happened in
  // the stream's `finally`), which let N parallel requests all pass
  // the gate. See `tryConsumeChatTurn` for the full reasoning.
  //
  // The limit comes from the caller's actual plan, not a hardcoded
  // Free constant — otherwise a Pro user silently inherits the Free
  // cap when we flip soft-launch off.
  let plan: ReturnType<typeof asPlanId>;
  try {
    const sub = await getSubscription();
    plan = asPlanId(sub.plan);
  } catch (err) {
    // Surface a clean 503 instead of an opaque 500 if the subscription
    // lookup fails (DB hiccup, Neon cold start, etc.). The client can
    // show "service temporarily unavailable" and the user can retry.
    // Logged to stderr so Sentry's auto-instrumentation can pick it up.
    console.error('[api/chat] subscription lookup failed', err);
    return NextResponse.json(
      { error: 'Service temporarily unavailable', code: 'SUBSCRIPTION_LOOKUP_FAILED' },
      { status: 503 }
    );
  }
  // Since 2026-11-24 neither plan has a TURN gate. Free's first 20
  // turns/day use the Pro chain and turn 21+ uses the $0 chain; Pro was
  // already unlimited. The one enforced quota is the per-plan token cap,
  // and it stays inside the same atomic `ON CONFLICT ... WHERE` as the
  // turn increment so concurrent turns cannot all slip past it.
  // `Infinity` omits the turn predicate in `tryConsumeChatTurn`.
  const displayedAllowance = PLANS[plan].chatMessagesPerDay;
  const tokenLimit = PLANS[plan].chatTokensPerDay;
  const usage = await tryConsumeChatTurn(userId, Number.POSITIVE_INFINITY, tokenLimit);
  if (!usage) {
    // Zero rows back means the token `ON CONFLICT ... WHERE` predicate
    // failed — the user is over their daily spend cap. We don't have a row
    // to read `resetsAt` from, so the decision helper recomputes today's
    // UTC date, matching what the `date` column is keyed on.
    //
    // The plan is passed EXPLICITLY: Free no longer has a finite turn
    // limit that could be used to infer it, and the copy must not tell a
    // Free user they spent their "Pro" allowance. This read is on the
    // rejection path only (rare), so it never touches the hot path.
    const decision = decideChatQuotaRejection({
      usage: await getTodayChatUsage(userId),
      tokenLimit,
      turnLimit: displayedAllowance,
      plan
    });
    return NextResponse.json(decision.body, { status: 429 });
  }

  // ── Resolve or create session ─────────────────────────────────────────────
  let sessionId = existingSessionId;
  let isNewSession = false;
  if (sessionId) {
    const existing = await getChatSession(sessionId, userId);
    if (!existing || existing.userId !== userId || existing.resumeId !== resumeId) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }
  } else {
    const created = await createChatSession(userId, resumeId);
    sessionId = created.id;
    isNewSession = true;
  }

  trackServer(userId, PostHogEvents.CHAT_MESSAGE_SENT, {
    sessionId,
    resumeId,
    isNewSession
  });

  // ── Build system prompt (fresh context every turn) ────────────────────────
  //
  // The ATS score is READ, not recomputed.
  //
  // It used to be re-computed here with the SYNC engine on every turn,
  // because the snapshot is only written by `recomputeScoreAction` and the
  // user may not have clicked it since their last edit. But the scorecard
  // on the variant page renders the PERSISTED breakdown — the enhanced
  // (Jev) score — so the agent was quoting a DIFFERENT NUMBER from the
  // one on the user's screen. Not a stale number: a different number,
  // produced by a different engine, from the same resume and JD.
  //
  // The two engines disagree exactly where the hybrid engine is designed
  // to disagree with token matching (ATS keyword evidence, content
  // quality, intent coverage), so this was the normal case rather than an
  // edge case.
  //
  // So the agent now reads the score through the SAME resolver the page
  // uses — `resolveVariantScore` — and the number it quotes is the number
  // the user is looking at. The "measure my own edit" case is what the
  // `getAtsScore` tool is for: it recomputes with the hybrid engine and
  // persists the result, so the scorecard and the agent move together.
  //
  // Gated on `resume.resume.isMaster` (master resumes don't have JDs)
  // and on a non-null `jobContext` (the score is meaningless without one).
  const variantScore =
    !resume.resume.isMaster && resume.data.jobContext
      ? await resolveVariantScore({
          resumeId: resume.resume.id,
          resume: resume.data,
          job: resume.data.jobContext
        })
      : null;

  const atsScore = variantScore?.breakdown ?? null;
  const atsScoreSource = variantScore?.source ?? null;

  // The FIRST-SESSION ANALYSIS, if one has been computed for this
  // (resume, JD) pair. It is written when the user pastes a job
  // description — see `runFirstSessionAnalysis` — and cached against
  // the JD's hash, so changing the JD invalidates it automatically.
  //
  // When present it goes into the system prompt, so the assistant
  // OPENS the conversation already knowing the verdict, the strengths,
  // the gaps and — importantly — the skills the resume already
  // demonstrates, so it does not ask the user for things they already
  // listed.
  const analysis = resume.data.jobContext
    ? await getLatestResumeAnalysis(
        resume.resume.id,
        hashJobDescription(resume.data.jobContext.description ?? '')
      )
    : null;

  const system = buildSystemPrompt(
    resume.data,
    resume.data.jobContext ?? undefined,
    atsScore,
    await resolveResumeKind(resume.resume, userId),
    resume.data.jobContext
      ? coercePrintSettings(resume.resume.printSettings)
      : null,
    analysis as FirstSessionAnalysis | null,
    undefined, // hiddenSections — defaults to the envelope's print settings
    atsScoreSource
  );

  // ── Load chat history (last 20 messages to keep prompt size manageable) ───
  const history = await getChatMessages(sessionId);
  const recentHistory = history.slice(-20);

  // Rebuild a real `ModelMessage[]` transcript from the DB rows.
  //
  // The previous version produced the AI SDK **v4 UIMessage** shape —
  // `{ role, content, toolInvocations: [...] }` with a fresh
  // `toolCallId: call_${Math.random()...}` on every request. That is not a
  // valid `ModelMessage`, so the SDK saw an assistant message with a plain
  // string body plus tool calls it could not pair with any result. The model
  // therefore never learned what its own tools had returned, and multi-turn
  // tool use degraded into "I did the thing" claims with no grounding.
  //
  // The correct v5/v6 encoding is two messages per tool turn:
  //   assistant: content: [{type:'text'…}, {type:'tool-call', toolCallId, toolName, input}]
  //   tool:      content: [{type:'tool-result', toolCallId, toolName, output}]
  // The `toolCallId` must be the SAME on both, so we persist it with the
  // tool call and read it back here rather than inventing one.
  const messages: ModelMessage[] = [];
  for (const row of recentHistory) {
    if (row.role === 'user') {
      messages.push({ role: 'user', content: row.content });
      continue;
    }

    const calls = parseChatToolCalls(row.toolCalls);
    if (!calls || calls.length === 0) {
      messages.push({ role: 'assistant', content: row.content });
      continue;
    }

    const assistantContent: Array<
      | { type: 'text'; text: string }
      | { type: 'tool-call'; toolCallId: string; toolName: string; input: unknown }
    > = [];
    if (row.content.trim().length > 0) {
      assistantContent.push({ type: 'text', text: row.content });
    }
    for (const call of calls) {
      assistantContent.push({
        type: 'tool-call',
        // Fall back to a deterministic id for rows written before ids were
        // persisted — stable across turns, which is what the pairing needs.
        toolCallId: call.id ?? `legacy-${row.id}-${call.name}`,
        toolName: call.name,
        input: call.args
      });
    }
    messages.push({ role: 'assistant', content: assistantContent });

    // Replay the result so the model can see what the tool actually did.
    // The column is `[{ id, result }]` per tool.
    const resultById = new Map<string, unknown>();
    if (Array.isArray(row.toolResult)) {
      for (const entry of row.toolResult as Array<{ id?: string; result?: unknown }>) {
        if (entry && typeof entry === 'object' && entry.id) {
          resultById.set(entry.id, entry.result);
        }
      }
    }

    // The SDK requires a `ToolResultOutput` discriminator whose `value` is a
    // `JSONValue`. Tool results come back as `unknown` from the JSONB column,
    // so coerce defensively — an unserialisable value would otherwise reach
    // the model as `[object Object]` and read as a failed tool.
    const toolContent: ToolResultPart[] = [];
    for (const call of calls) {
      const toolCallId = call.id ?? `legacy-${row.id}-${call.name}`;
      const raw = resultById.get(toolCallId) ?? { ok: true, result: 'applied' };
      toolContent.push({
        type: 'tool-result',
        toolCallId,
        toolName: call.name,
        output: { type: 'json', value: toJsonValue(raw) }
      });
    }
    messages.push({ role: 'tool', content: toolContent });
  }

  // Append the user's message to the DB immediately
  await appendChatMessage(sessionId, {
    role: 'user',
    content: message,
    toolCalls: null,
    toolResult: null
  });

  // Auto-title new sessions with a preview of the first user message.
  // `recentHistory` was loaded BEFORE we persisted the current turn, so if
  // it's empty this is the first message in the session and we should
  // replace the placeholder "New conversation" title with something useful.
  if (recentHistory.length === 0) {
    const preview = message
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 50)
      .trimEnd();
    const newTitle = preview.length < message.trim().length ? preview + '…' : preview;
    // The title is persisted here and read back by the history sidebar
    // through `GET /api/chat`. It is deliberately NOT sent as a response
    // header: header values are ByteStrings (0–255) and this is
    // arbitrary user text, so a `•` or the `…` appended above would make
    // `new Response()` throw and 500 the whole turn. See
    // lib/chat/response-headers.ts.
    await updateChatSessionTitle(sessionId, userId, newTitle);
  }

  // Include the just-sent user message in the in-memory messages array
  // BEFORE calling streamText. Without this, `messages` only contains the
  // past history (which is empty for a brand-new session) and the SDK
  // throws `AI_InvalidPromptError: messages must not be empty`.
  messages.push({ role: 'user', content: message });

  // ── Build tools as a ToolSet object (AI SDK v6 requires Record<string, Tool>) ─
  //
  // AI SDK v6 renamed the per-tool schema field from `parameters` to
  // `inputSchema` — see `BaseTool<INPUT>` in @ai-sdk/provider-utils.
  // If we leave it as `parameters`, the SDK treats the tool as
  // schemaless and the model has no idea what shape to fill in.
  // Symptom: model emits the tool call but with `args: {}` (empty).
  //
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tools = Object.fromEntries(
    Object.entries(CHAT_TOOLS).map(([toolName, tool]) => [
      toolName,
      {
        description: tool.description,
        // CHAT_TOOLS stores the Zod schema under `parameters`; remap to the
        // SDK's expected `inputSchema` (AI SDK v6 renamed it).
        inputSchema: tool.parameters,
        execute: async (args: unknown) => {
          try {
            return await executeTool(resumeId, toolName, args);
          } catch (err) {
            return { ok: false, error: (err as Error).message };
          }
        }
      }
    ])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ) as unknown as ToolSet;

  // ── Stream response ────────────────────────────────────────────────────────
  //
  // The chain depends on the plan AND the post-consume turn count. Free
  // turns 1–20 get the Pro chain; turn 21+ gets the $0-only chain, with
  // no turn-limit rejection in between. Pro always gets the full chain.
  // `turnsUsed` is the value returned by the atomic increment above, so
  // every concurrent request resolves from the same authoritative count.
  // The gateway `order` means a model unavailable on this account
  // degrades to the next one instead of failing the turn.
  //
  // CHAT_MODEL's paid siblings, not PARSER_MODEL. The parser needs
  // strict-JSON structured output on a huge schema; the chat needs
  // multi-turn instruction following and tool calling.
  const chatPlan = resolveChatModelForTurn(plan, usage.turnsUsed);
  const model = getModel(chatPlan.model, {
    distinctId: userId,
    sessionId,
    traceId: randomUUID()
  });

  const result = await streamText({
    model,
    system,
    messages,
    tools,
    providerOptions: chatPlan.providerOptions,
    // Without this the SDK stops after ONE step, so a turn that spends its
    // step on a tool call can never read the result and confirm to the user.
    // That is what made a successful edit look like nothing happened.
    stopWhen: stepCountIs(CHAT_MAX_STEPS),
    maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS,
    temperature: 0.3
  });

  // ── Create a ReadableStream we can await on to record usage after send ───
  const resultStream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();

      let assistantText = '';
      // Tool calls, each carrying the SDK-assigned `toolCallId`. Persisting
      // the id is what lets the NEXT turn pair a `tool-result` message with
      // its `tool-call` (the route used to mint a random id per request,
      // which made that pairing impossible).
      const toolCallsJson: Array<{ id: string; name: string; args: unknown }> = [];
      // One entry per tool result, keyed by the same id, so a multi-step turn
      // that edits twice round-trips both.
      const toolResultsJson: Array<{ id: string; result: unknown }> = [];
      let finishReason: string | null = null;
      // Set when a resume-mutating tool ran, so we can tell the client to
      // revalidate the editor before the stream closes.
      let resumeMutated = false;
      // A surgical edit to an inline-issue leaf changes a measured value.
      // Its tool-call id is remembered here so only a SUCCESSFUL result
      // triggers a recompute —
      // setting this on the call itself would leave a stale marker after a
      // no-op or failed edit. The result check is the source of truth.
      const scoreEditCallIds = new Set<string>();
      let scoreMutated = false;

      try {
        // AI SDK v6: iterate `fullStream` for typed TextStreamPart events.
        // `textStream` only yields plain strings (accumulated text), not
        // typed events — we need fullStream to detect tool-call, tool-result,
        // finish, etc.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for await (const part of result.fullStream as AsyncIterable<any>) {
          if (part.type === 'text-delta') {
            assistantText += part.text;
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type: 'text-delta', delta: part.text })}\n\n`)
            );
          } else if (part.type === 'tool-call') {
            toolCallsJson.push({
              id: part.toolCallId,
              name: part.toolName,
              args: part.input
            });
            if (part.toolName === 'editResume' || part.toolName === 'switchTemplate') {
              resumeMutated = true;
            }
            if (
              part.toolName === 'editResume' &&
              editResumeHasMeasuredLeafEdit(part.input)
            ) {
              scoreEditCallIds.add(part.toolCallId);
            }
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type: 'tool_call', toolCallId: part.toolCallId, toolName: part.toolName, args: part.input })}\n\n`)
            );
          } else if (part.type === 'tool-result') {
            toolResultsJson.push({ id: part.toolCallId, result: part.output });
            if (
              scoreEditCallIds.delete(part.toolCallId) &&
              toolResultSucceeded(part.output)
            ) {
              scoreMutated = true;
            }
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type: 'tool_result', toolCallId: part.toolCallId, result: part.output })}\n\n`)
            );
          } else if (part.type === 'finish') {
            finishReason = part.finishReason ?? null;
          }
        }

        // Tell the client a resume-mutating tool actually landed, so the
        // editor revalidates and the user sees their own change instead of a
        // stale page sitting next to a chat claiming it was updated. Emitted
        // before `done` (and before the controller closes) so the client
        // processes it in order.
        if (resumeMutated) {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ type: 'resume_updated' })}\n\n`)
          );
        }

        // A surgical edit changed a measured leaf the attention icon came
        // from. Persist a fresh full snapshot before `done`, then
        // tell the client so its coalesced refresh reads the new score and
        // the icon disappears. A recompute failure must not break the chat
        // stream — the successful edit is still on disk.
        if (scoreMutated) {
          try {
            await recomputeVariantScore(resumeId, userId);
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type: 'score_updated' })}\n\n`)
            );
          } catch (err) {
            console.error('[api/chat] post-edit score recompute failed', err);
            // The revision is on disk, but the snapshot is stale. Tell the
            // client so it can refresh the saved edit and explain how to
            // retry the score — silence here leaves the attention icon
            // looking unchanged with no clue why.
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type: 'score_refresh_failed' })}\n\n`)
            );
          }
        }

        // Final done marker
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: 'done', finishReason })}\n\n`)
        );
      } catch (err) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: 'error', error: (err as Error).message })}\n\n`)
        );
      } finally {
        controller.close();
      }

      // ── Persist the assistant message to DB ─────────────────────────────
      try {
        await appendChatMessage(sessionId, {
          role: 'assistant',
          content: assistantText,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          toolCalls: toolCallsJson.length > 0 ? (JSON.stringify(toolCallsJson) as any) : null,
          toolResult: toolResultsJson.length > 0 ? toolResultsJson : null
        });

        // ── Record real token consumption ────────────────────────────────
        // Previously this was `upsertChatUsage(userId, 0)` — a
        // hardcoded zero — so `tokens_used` was permanently 0 and
        // the column did nothing. The turn itself was already
        // consumed atomically above; this only adds the token delta.
        // `result.usage` is populated once the stream has drained.
        // AI SDK 6's `result.usage` is a PromiseLike, so it has to be
        // awaited. The turn itself was already consumed atomically
        // above; this only adds the token delta.
        const usage = await result.usage;
        const totalTokens = (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0);
        await addChatTokens(userId, totalTokens);
      } catch {
        // Persist failure is silent — the client already received the
        // assistant message via SSE. Dropping it on the floor here just
        // means we won't have history for next time.
      }
    }
  });

  return new Response(resultStream, {
    headers: chatResponseHeaders({
      sessionId,
      turnsUsed: usage.turnsUsed,
      // No plan has a turn rejection any more. Reporting the displayed
      // 20 allowance here would make the client disable the composer at
      // turn 20 even though turn 21 is valid on the $0 chain.
      turnLimit: 'unlimited',
      // Names the selected chain, not a gateway fallback chosen after the
      // stream starts — headers are already on the wire by then.
      modelLabel: chatModelLabelForTurn(plan, usage.turnsUsed)
    })
  });
}