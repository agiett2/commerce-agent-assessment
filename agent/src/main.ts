import { type BaseSessionService, DatabaseSessionService, InMemorySessionService, LogLevel, setLogLevel } from '@google/adk';
import { createStoreAgent } from './agent/store.agent.js';
import { ChatService } from './chat/services/chat.service.js';
import { startSessionCleaner } from './chat/services/session-cleaner.service.js';
import { type Config, loadConfig } from './config.js';
import { createApp } from './http/app.js';
import { OllamaLlm } from './llm/services/ollama-llm.service.js';
import { createLogger } from './logger.js';
import { StoreClient } from './store/services/store-client.service.js';
import { startTracing } from './tracing.js';
import { IAgentConfigs } from './agent/models/agent.model.js';

const SHUTDOWN_GRACE_MS = 10_000;

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  setLogLevel(LogLevel.WARN);
  const stopTracing = config.OTEL_EXPORTER_OTLP_ENDPOINT
    ? startTracing(config.OTEL_EXPORTER_OTLP_ENDPOINT, logger)
    : async () => {};

  const store = new StoreClient({ baseUrl: config.STORE_API_URL });
  const llm = new OllamaLlm({
    baseUrl: config.OLLAMA_URL,
    model: config.OLLAMA_MODEL,
    think: config.OLLAMA_THINK,
    contextTokens: config.OLLAMA_CONTEXT_TOKENS,
  });
  const sessions = await createSessionService(config);
  startSessionCleaner(sessions, config.SESSION_TTL_MINUTES * 60_000, logger);

  const agent: IAgentConfigs =  {
    llm,
    store, 
    logger, 
    maxOutputTokens: config.AGENT_MAX_OUTPUT_TOKENS 
  }

  const app = createApp({
    chat: new ChatService(
      createStoreAgent(agent),
      sessions,
      {
        turnTimeoutMs: config.TURN_TIMEOUT_MS,
        maxSteps: config.AGENT_MAX_STEPS,
        contextTokens: config.OLLAMA_CONTEXT_TOKENS,
      },
      logger,
    ),
    readiness: { store: () => store.isHealthy(), llm: () => llm.isReady() },
    rateLimitPerMinute: config.RATE_LIMIT_PER_MINUTE,
    logger,
  });

  const server = app.listen(config.PORT, () => {
    logger.info({ port: config.PORT, model: config.OLLAMA_MODEL }, 'agent service listening');
  });

  // Let running turns finish so that approved changes are recorded.
  const shutDown = () => {
    logger.info('shutting down');
    server.close(() => void stopTracing().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), SHUTDOWN_GRACE_MS).unref();
  };
  process.once('SIGTERM', shutDown);
  process.once('SIGINT', shutDown);
}

async function createSessionService(config: Config): Promise<BaseSessionService> {
  if (!config.SESSION_DB_URL) return new InMemorySessionService();
  const sessions = new DatabaseSessionService(config.SESSION_DB_URL);
  await sessions.init();
  return sessions;
}

await main();
