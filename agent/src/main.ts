import { type BaseSessionService, DatabaseSessionService, InMemorySessionService, LogLevel, setLogLevel } from '@google/adk';
import { createStoreAgent } from './agent/store.agent.js';
import { ChatService } from './chat/services/chat.service.js';
import { startSessionCleaner } from './chat/services/session-cleaner.service.js';
import { type Config, loadConfig } from './config.js';
import { createApp } from './http/app.js';
import { createLogger } from './logger.js';
import { createModel } from './routing/services/model-factory.service.js';
import { RoutingLlm } from './routing/services/routing-llm.service.js';
import { StoreClient } from './store/services/store-client.service.js';
import { startTracing } from './tracing.js';
import { IAgentConfigs } from './agent/models/agent.model.js';

const SHUTDOWN_GRACE_MS = 10_000;

/**
 * Starts the agent service: loads the config, connects to the store and model, starts the session
 * cleaner and HTTP server, and shuts down gracefully on SIGTERM or SIGINT.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  setLogLevel(LogLevel.WARN);
  const stopTracing = config.OTEL_EXPORTER_OTLP_ENDPOINT
    ? startTracing(config.OTEL_EXPORTER_OTLP_ENDPOINT, logger)
    : async () => {};

  const store = new StoreClient({ baseUrl: config.STORE_API_URL });
  const llm = createModel(config, logger);
  // Logs at startup whether complex changes can go to the stronger model.
  if (llm instanceof RoutingLlm) void llm.isStrongAvailable();
  void llm.problem().then((problem) => problem && logger.error({ problem }, 'model not usable'));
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
    logger.info(
      { port: config.PORT, model: config.OLLAMA_MODEL, complexModel: config.OLLAMA_COMPLEX_MODEL ?? 'none' },
      'agent service listening',
    );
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

/** Stores sessions in the database at SESSION_DB_URL, or in memory when it is not set. */
async function createSessionService(config: Config): Promise<BaseSessionService> {
  if (!config.SESSION_DB_URL) return new InMemorySessionService();
  const sessions = new DatabaseSessionService(config.SESSION_DB_URL);
  await sessions.init();
  return sessions;
}

await main();
