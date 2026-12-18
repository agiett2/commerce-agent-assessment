import { createUIMessageStream, pipeUIMessageStreamToResponse } from 'ai';
import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { IChatTurnRunner } from '../chat/models/chat.model.js';
import type { ChatMessage } from '../chat/models/contract.model.js';
import { ChatError } from '../chat/models/errors.model.js';
import { toUiStream } from '../chat/utils/ui-stream.util.js';
import type { Logger } from '../logger.js';
import { parseChatRequest } from './models/chat-request.model.js';
import { describeTurnError } from './utils/turn-error.util.js';

export interface IAppDependencies {
  chat: IChatTurnRunner;
  /** Named checks that must all pass before this instance should receive traffic. */
  readiness: Record<string, () => Promise<boolean>>;
  rateLimitPerMinute: number;
  logger: Logger;
}

/**
 * Builds the HTTP app: health and readiness checks, the rate-limited chat endpoint, and error
 * responses.
 */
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

/**
 * Handles POST /agent/chat: runs the turn and streams it to the browser. Logs unexpected failures;
 * the browser gets a readable error either way.
 */
function chatHandler(chat: IChatTurnRunner, logger: Logger): RequestHandler {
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

/**
 * Turns request errors into plain-text responses: 400 for an invalid request, the given status for
 * other client errors, and a generic 500 otherwise.
 */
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
