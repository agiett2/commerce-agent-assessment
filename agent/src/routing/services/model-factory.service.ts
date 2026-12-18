import type { Config } from '../../config.js';
import { OllamaLlm } from '../../llm/services/ollama-llm.service.js';
import type { Logger } from '../../logger.js';
import { type IRoutableLlm, RoutingLlm } from './routing-llm.service.js';

/** The model the agent talks to: the configured one, or a router when OLLAMA_COMPLEX_MODEL names another. */
export function createModel(config: Config, logger: Logger): IRoutableLlm {
  /** An Ollama model with the shared URL and context size. */
  const create = (model: string, think: boolean) =>
    new OllamaLlm({
      baseUrl: config.OLLAMA_URL,
      model,
      think,
      contextTokens: config.OLLAMA_CONTEXT_TOKENS,
    });
  const regular = create(config.OLLAMA_MODEL, config.OLLAMA_THINK);
  const complex = config.OLLAMA_COMPLEX_MODEL;
  if (!complex || complex === config.OLLAMA_MODEL) return regular;
  return new RoutingLlm(regular, create(complex, config.OLLAMA_COMPLEX_THINK), logger);
}
