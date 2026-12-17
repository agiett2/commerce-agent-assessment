import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../config.js';
import { OllamaLlm } from '../../llm/services/ollama-llm.service.js';
import { createLogger } from '../../logger.js';
import { createModel } from './model-factory.service.js';
import { RoutingLlm } from './routing-llm.service.js';

describe('createModel', () => {
  const create = (env: Record<string, string>) => createModel(loadConfig(env), createLogger('silent'));

  it.each([
    ['by default', {}],
    ['when both models are the same', { OLLAMA_COMPLEX_MODEL: 'qwen3:8b' }],
  ])('does not route %s', (_, env) => {
    const model = create(env);
    expect(model).toBeInstanceOf(OllamaLlm);
    expect(model.model).toBe('qwen3:8b');
  });

  it('routes when a complex model is set', () => {
    expect(create({ OLLAMA_COMPLEX_MODEL: 'qwen3:30b' })).toBeInstanceOf(RoutingLlm);
  });
});
