import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('loadConfig', () => {
  it('limits steps and output tokens by default', () => {
    expect(loadConfig({})).toMatchObject({ AGENT_MAX_STEPS: 8, AGENT_MAX_OUTPUT_TOKENS: 4096, OLLAMA_CONTEXT_TOKENS: 16_384 });
  });

  it('does not route complex changes to another model unless one is set', () => {
    expect(loadConfig({}).OLLAMA_COMPLEX_MODEL).toBeUndefined();
    expect(loadConfig({ OLLAMA_COMPLEX_MODEL: 'qwen3:30b' }).OLLAMA_COMPLEX_MODEL).toBe('qwen3:30b');
  });

  it('rejects a collector address that is not a URL', () => {
    expect(() => loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: 'localhost' })).toThrow('OTEL_EXPORTER_OTLP_ENDPOINT');
  });

  it.each([
    ['AGENT_MAX_STEPS', { AGENT_MAX_STEPS: '0' }],
    ['AGENT_MAX_OUTPUT_TOKENS', { AGENT_MAX_OUTPUT_TOKENS: '-1' }],
    ['AGENT_MAX_OUTPUT_TOKENS', { AGENT_MAX_OUTPUT_TOKENS: '6000', OLLAMA_CONTEXT_TOKENS: '8192' }],
    ['OLLAMA_CONTEXT_TOKENS', { OLLAMA_CONTEXT_TOKENS: '4096' }],
  ])('rejects an unsafe %s', (name, env) => {
    expect(() => loadConfig(env)).toThrow(name);
  });
});
