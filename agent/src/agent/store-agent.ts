import { type BaseLlm, LlmAgent, type LlmRequest, type LlmResponse } from '@google/adk';
import type { Logger } from '../logger.js';
import type { StoreClient } from '../store/store-client.js';
import { INSTRUCTIONS } from './instructions.js';
import { createOrderTools } from './order-tools.js';
import { createProductTools } from './product-tools.js';
import { isDecided, toolResultsIn } from './tool-result.js';

export function createStoreAgent(deps: { llm: BaseLlm; store: StoreClient; logger: Logger }): LlmAgent {
  return new LlmAgent({
    name: 'store_admin_agent',
    description: 'Helps a store administrator manage orders and products.',
    model: deps.llm,
    instruction: INSTRUCTIONS,
    tools: [...createOrderTools(deps.store, deps.logger), ...createProductTools(deps.store, deps.logger)],
    // Low temperature: choosing a tool and copying its arguments should be repeatable.
    generateContentConfig: { temperature: 0.1 },
    beforeModelCallback: ({ request }) => reportDecidedChange(request),
  });
}

/**
 * After a confirmation, answers with the tool's own message instead of asking the model to rephrase
 * it. What the administrator reads about a write is then always exactly what happened.
 */
export function reportDecidedChange(request: LlmRequest): LlmResponse | undefined {
  const decided = toolResultsIn(request.contents.at(-1)?.parts).filter(isDecided);
  if (decided.length === 0) return undefined;
  return { content: { role: 'model', parts: [{ text: decided.map(({ message }) => message).join('\n') }] } };
}
