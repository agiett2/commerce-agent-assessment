import { z } from 'zod';

const ConfigSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
  STORE_API_URL: z.url().default('http://localhost:3000'),
  OLLAMA_URL: z.url().default('http://localhost:11434'),
  OLLAMA_MODEL: z.string().startsWith('qwen3').default('qwen3:8b'),
  /**
   * For complex changes. Unset, or the same as OLLAMA_MODEL, means no routing: off by default, because
   * qwen3:30b scored lower on the evals than qwen3:8b alone. Unavailable means OLLAMA_MODEL is used.
   */
  OLLAMA_COMPLEX_MODEL: z.string().startsWith('qwen3').optional(),
  /** For OLLAMA_COMPLEX_MODEL. qwen3:30b always reasons first; without thinking on, its reasoning ends up in the reply. */
  OLLAMA_COMPLEX_THINK: z.stringbool().default(true),
  OLLAMA_THINK: z.stringbool().default(false),
  /** Room for instructions, tools, history and the reply. Must not exceed what the models support. */
  OLLAMA_CONTEXT_TOKENS: z.coerce.number().int().min(8192).default(16_384),
  AGENT_MAX_STEPS: z.coerce.number().int().min(2).default(8),
  /** Includes hidden reasoning, which qwen3:30b always does before it answers. */
  AGENT_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(256).default(4096),
  /** An OpenTelemetry collector. Unset means no tracing. */
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
  SESSION_DB_URL: z.string().optional(),
  SESSION_TTL_MINUTES: z.coerce.number().positive().default(120),
  TURN_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(60),
}).refine((config) => config.AGENT_MAX_OUTPUT_TOKENS <= config.OLLAMA_CONTEXT_TOKENS / 2, {
  path: ['AGENT_MAX_OUTPUT_TOKENS'],
  error: 'Must be at most half of OLLAMA_CONTEXT_TOKENS, because the prompt and the reply share the context',
});

export type Config = z.infer<typeof ConfigSchema>;

/** Validates the environment up front so a bad deployment fails at startup, not mid-conversation. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Docker Compose passes unset optional variables as empty strings.
  const defined = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const result = ConfigSchema.safeParse(defined);
  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
