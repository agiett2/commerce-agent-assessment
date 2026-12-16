import { createUIMessageStream, pipeUIMessageStreamToResponse } from 'ai';
import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { ChatService } from '../chat/services/chat.service.js';
import type { ChatMessage } from '../chat/models/contract.model.js';
import { ChatError } from '../chat/models/errors.model.js';
import { AgentRunError, toUiStream } from '../chat/utils/ui-stream.util.js';
import { LLM_UNAVAILABLE } from '../llm/services/ollama-llm.service.js';
import type { Logger } from '../logger.js';
import { parseChatRequest } from './models/chat-request.model.js';

export interface IAppDependencies {
  chat: ChatService;
  /** Named checks that must all pass before this instance should receive traffic. */
  readiness: Record<string, () => Promise<boolean>>;
  rateLimitPerMinute: number;
  logger: Logger;
}

export function createApp({ chat, readiness, rateLimitPerMinute, logger }: IAppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');
  // Rate limits need the browser's address, which only a proxy on our own network may vouch for.
  app.set('trust proxy', ['loopback', 'uniquelocal']);
  app.use(express.json({ limit: '32kb' }));

  app.get('/agent/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/agent/ready', async (_req, res) => {
    const checks = Object.fromEntries(
      await Promise.all(Object.entries(readiness).map(async ([name, check]) => [name, await check()] as const)),
    );
    res.status(Object.values(checks).every(Boolean) ? 200 : 503).json(checks);
  });

  app.post('/agent/chat', rateLimit({
    limit: rateLimitPerMinute,
    windowMs: 60_000,
    message: 'You are sending messages too quickly. Please wait a moment.',
  }), chatHandler(chat, logger));

  app.use(errorHandler(logger));
  return app;
}

function chatHandler(chat: ChatService, logger: Logger): RequestHandler {
  return (req, res) => {
    const { sessionId, input } = parseChatRequest(req.body);
    const startedAt = Date.now();
    const clientGone = new AbortController();
    res.on('close', () => {
      clientGone.abort();
      logger.info({ sessionId, input: input.type, durationMs: Date.now() - startedAt }, 'chat turn finished');
    });

    const stream = createUIMessageStream<ChatMessage>({
      execute: async ({ writer }) => {
        for await (const chunk of toUiStream(chat.runTurn(sessionId, input, clientGone.signal))) {
          writer.write(chunk);
        }
      },
      onError: (error) => {
        if (!(error instanceof ChatError) && !clientGone.signal.aborted) logger.error({ sessionId, err: error }, 'chat turn failed');
        return describeTurnError(error);
      },
    });
    pipeUIMessageStreamToResponse({ response: res, stream });
  };
}

/** The response has already started when a turn fails, so errors travel inside the stream. */
function describeTurnError(error: unknown): string {
  if (error instanceof ChatError) return error.message;
  const code = error instanceof AgentRunError ? error.code : undefined;
  if (code === LLM_UNAVAILABLE) {
    return 'The language model is not available. Check that Ollama is running and the model is installed.';
  }
  if (code === 'INVOCATION_ABORTED') {
    return 'Sorry, this is taking longer than it should, so I stopped. Could you try again in a moment? A shorter request may help.';
  }
  return 'Something went wrong. Please try again.';
}

function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof z.ZodError) {
      res.status(400).type('text').send(z.prettifyError(error));
    } else if (typeof error?.status === 'number' && error.status < 500) {
      res.status(error.status).type('text').send(error.message);
    } else {
      logger.error({ err: error }, 'unhandled request error');
      res.status(500).type('text').send('Something went wrong. Please try again.');
    }
  };
}
