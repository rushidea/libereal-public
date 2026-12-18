import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { z } from 'zod';
import {
  authorizeKnocketOpenAi, enqueueAndWait, knocketChatCompletionSchema,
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

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function extractMessageText(content: unknown) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map(part => {
      const rec = asRecord(part);
      return rec && typeof rec.text === 'string' ? rec.text : '';
    })
    .join('');
}

function summarizeKnocketProtocol(body: unknown, req: NextRequest) {
  const record = asRecord(body);
  const rawTools = Array.isArray(record?.tools) ? record.tools.slice(0, 20) : [];
  const rawMessages = Array.isArray(record?.messages) ? record.messages.slice(0, 20) : [];
  return {
    userAgent: (req.headers.get('user-agent') ?? '').slice(0, 120),
    keys: record ? Object.keys(record).slice(0, 32).map(key => key.slice(0, 40)) : [],
    stream: Boolean(record?.stream),
    streamOptions: record?.stream_options ?? null,
    responseFormat: record?.response_format ?? null,
    toolChoice: record?.tool_choice ?? null,
    maxTokens: record?.max_tokens ?? null,
    maxCompletionTokens: record?.max_completion_tokens ?? null,
    tools: rawTools.map(entry => {
      const tool = asRecord(entry);
      const fn = asRecord(tool?.function) ?? tool;
      const params = asRecord(fn?.parameters);
      const props = asRecord(params?.properties);
      return {
        type: typeof tool?.type === 'string' ? tool.type.slice(0, 32) : null,
        name: typeof fn?.name === 'string' ? fn.name.slice(0, 64) : null,
        description: typeof fn?.description === 'string' ? fn.description.slice(0, 300) : null,
        parameterKeys: props ? Object.keys(props).slice(0, 20).map(key => key.slice(0, 40)) : [],
        required: Array.isArray(params?.required)
          ? params.required.slice(0, 20).filter((item): item is string => typeof item === 'string').map(item => item.slice(0, 40))
          : [],
      };
    }),
    messages: rawMessages.map(message => {
      const rec = asRecord(message);
      const shape = summarizeMessageShape(message);
      const rawText = rec ? extractMessageText(rec.content) : '';
      const isSystem = shape.role === 'system' || shape.role === 'developer';
      const runtimeMatch = rawText.match(/<runtime_context\b[\s\S]*?<\/runtime_context>/i);
      return {
        role: shape.role,
        contentType: shape.contentType,
        contentLen: shape.contentLen,
        ...(isSystem ? { systemText: rawText.slice(0, 16_000) } : {}),
        runtimeContextXml: runtimeMatch ? runtimeMatch[0].slice(0, 4000) : null,
      };
    }),
  };
}

function estimatePromptTokens(body: unknown) {
  const record = asRecord(body);
  const messages = Array.isArray(record?.messages) ? record.messages : [];
  const totalChars = messages.reduce((sum, message) => {
    const rec = asRecord(message);
    return sum + (rec ? extractMessageText(rec.content).length : 0);
  }, 0);
  return Math.max(1, Math.ceil(totalChars / 3));
}

function buildRelayUsage(promptTokens: number, replyText: string) {
  const completionTokens = Math.max(1, Math.ceil(replyText.length / 2));
  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: promptTokens + completionTokens,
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

  const input = knocketChatCompletionSchema.safeParse(body);
  if (!input.success) {
    console.warn('[knocket-relay] invalid chat completion request', JSON.stringify(summarizeInvalidKnocketRequest(body, input.error.issues)));
    return knocketOpenAiError(400, 'KNOCKET_RELAY_INVALID_REQUEST', 'Invalid chat completion request.');
  }

  const completion = { id: 'chatcmpl-' + randomUUID(), created: Math.floor(Date.now() / 1000), model: input.data.model };
  const promptTokens = estimatePromptTokens(body);
  const region = resolveRelayRegion();
  const logProtocol = process.env.KNOCKET_RELAY_LOG_PROTOCOL === '1';
  const startedAt = Date.now();
  if (logProtocol) {
    console.info('[knocket-relay] protocol_diag_request', JSON.stringify(summarizeKnocketProtocol(body, req)));
  }
  if (!input.data.stream) {
    const result = await enqueueAndWait(input.data, req.signal, region);
    if (logProtocol) {
      console.info('[knocket-relay] protocol_diag_response', JSON.stringify({
        stream: false,
        includeUsage: Boolean(input.data.stream_options?.include_usage),
        status: result.status,
        replyBytes: Buffer.byteLength(result.replyText, 'utf8'),
        aborted: req.signal.aborted,
        elapsedMs: Date.now() - startedAt,
      }));
    }
    return Response.json({
      ...completion,
      object: 'chat.completion',
      choices: [{ index: 0, message: { role: 'assistant', content: result.replyText }, logprobs: null, finish_reason: 'stop' }],
      usage: buildRelayUsage(promptTokens, result.replyText),
    }, { headers: knocketOpenAiHeaders });
  }

  const cancellation = new AbortController();
  const signal = AbortSignal.any([req.signal, cancellation.signal]);
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    async start(controller) {
      const chunk = (delta: { role?: 'assistant'; content?: string }, finishReason: 'stop' | null) => {
        const frame = {
          ...completion,
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta, logprobs: null, finish_reason: finishReason }],
          usage: null,
        };
        controller.enqueue(encoder.encode('data: ' + JSON.stringify(frame) + '\n\n'));
      };
      chunk({ role: 'assistant', content: '' }, null);
      const result = await enqueueAndWait(input.data, signal, region);
      if (logProtocol) {
        console.info('[knocket-relay] protocol_diag_response', JSON.stringify({
          stream: true,
          includeUsage: Boolean(input.data.stream_options?.include_usage),
          status: result.status,
          replyBytes: Buffer.byteLength(result.replyText, 'utf8'),
          aborted: signal.aborted,
          elapsedMs: Date.now() - startedAt,
        }));
      }
      if (cancellation.signal.aborted) return;
      if (!signal.aborted) {
        chunk({ content: result.replyText }, null);
        chunk({}, 'stop');
        if (input.data.stream_options?.include_usage) {
          const usageFrame = {
            ...completion,
            object: 'chat.completion.chunk',
            choices: [],
            usage: buildRelayUsage(promptTokens, result.replyText),
          };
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
