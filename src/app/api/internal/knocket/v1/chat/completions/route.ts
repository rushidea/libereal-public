import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { z } from 'zod';
import {
  authorizeKnocketOpenAi, enqueueAndWait, hasKnocketToolFields, knocketChatCompletionSchema,
  knocketOpenAiError, knocketOpenAiHeaders, resolveRelayRegion,
} from '@/lib/harness-tools/knocket-relay';
import { boundedText, MonitorFailure } from '@/lib/harness-tools/monitor-request';

export const dynamic = 'force-dynamic';

function summarizeMessageShape(message: unknown) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return { type: typeof message };
  }
  const record = message as Record<string, unknown>;
  const role = typeof record.role === 'string' && /^[a-z0-9_-]{1,32}$/i.test(record.role) ? record.role : 'invalid';
  const content = record.content;
  const contentType = Array.isArray(content) ? 'array' : content === null ? 'null' : typeof content;
  const contentLen = typeof content === 'string' || Array.isArray(content) ? content.length : 0;
  return {
    role,
    keys: Object.keys(record).slice(0, 12).map(key => key.slice(0, 40)),
    contentType,
    contentLen,
  };
}

function summarizeInvalidKnocketRequest(body: unknown, issues: readonly z.ZodIssue[]) {
  const record = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const messages = Array.isArray(record?.messages) ? record.messages : null;
  return {
    keys: record ? Object.keys(record).slice(0, 32).map(key => key.slice(0, 40)) : [],
    messageCount: messages ? messages.length : null,
    messages: messages ? messages.slice(0, 12).map(summarizeMessageShape) : [],
    issues: issues.slice(0, 10).map(issue => ({ path: issue.path.join('.'), code: issue.code })),
  };
}

export async function POST(req: NextRequest) {
  const denied = authorizeKnocketOpenAi(req);
  if (denied) return denied;
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return knocketOpenAiError(415, 'KNOCKET_RELAY_UNSUPPORTED_MEDIA_TYPE', 'Expected application/json.');
  }

  let body: unknown;
  try {
    body = JSON.parse(await boundedText(req, 65_536));
  } catch (error) {
    if (error instanceof MonitorFailure && error.status === 413) {
      return knocketOpenAiError(413, 'KNOCKET_RELAY_BODY_TOO_LARGE', 'The request body exceeds 65536 bytes.');
    }
    return knocketOpenAiError(400, 'KNOCKET_RELAY_INVALID_REQUEST', 'Invalid JSON request.');
  }

  if (hasKnocketToolFields(body)) {
    return knocketOpenAiError(400, 'KNOCKET_RELAY_TOOLS_FORBIDDEN', 'Tool and function fields are forbidden.');
  }
  const input = knocketChatCompletionSchema.safeParse(body);
  if (!input.success) {
    console.warn('[knocket-relay] invalid chat completion request', JSON.stringify(summarizeInvalidKnocketRequest(body, input.error.issues)));
    return knocketOpenAiError(400, 'KNOCKET_RELAY_INVALID_REQUEST', 'Invalid chat completion request.');
  }

  const completion = { id: 'chatcmpl-' + randomUUID(), created: Math.floor(Date.now() / 1000), model: input.data.model };
  const zeroUsage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  const region = resolveRelayRegion();
  if (!input.data.stream) {
    const { replyText } = await enqueueAndWait(input.data, req.signal, region);
    return Response.json({
      ...completion,
      object: 'chat.completion',
      choices: [{ index: 0, message: { role: 'assistant', content: replyText }, finish_reason: 'stop' }],
      usage: zeroUsage,
    }, { headers: knocketOpenAiHeaders });
  }

  const cancellation = new AbortController();
  const signal = AbortSignal.any([req.signal, cancellation.signal]);
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    async start(controller) {
      const chunk = (delta: { role?: 'assistant'; content?: string }, finishReason: 'stop' | null) => {
        const frame = { ...completion, object: 'chat.completion.chunk',
          choices: [{ index: 0, delta, finish_reason: finishReason }] };
        controller.enqueue(encoder.encode('data: ' + JSON.stringify(frame) + '\n\n'));
      };
      chunk({ role: 'assistant' }, null);
      const { replyText } = await enqueueAndWait(input.data, signal, region);
      if (cancellation.signal.aborted) return;
      if (!signal.aborted) {
        chunk({ content: replyText }, null);
        chunk({}, 'stop');
        if (input.data.stream_options?.include_usage) {
          const usageFrame = { ...completion, object: 'chat.completion.chunk', choices: [], usage: zeroUsage };
          controller.enqueue(encoder.encode('data: ' + JSON.stringify(usageFrame) + '\n\n'));
        }
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      }
      controller.close();
    },
    cancel() {
      cancellation.abort();
    },
  }), { headers: { ...knocketOpenAiHeaders, 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' } });
}
