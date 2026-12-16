import { LlmAgent, type LlmRequest, type LlmResponse } from '@google/adk';
import { remindToConfirm } from '../chat/utils/typed-approval.util.js';
import { INSTRUCTIONS } from './prompts/instructions.prompt.js';
import { createOrderTools } from './tools/order.tool.js';
import { createProductTools } from './tools/product.tool.js';
import { isDecided, toolResultsIn } from './models/tool-result.model.js';
import { IAgentConfigs } from './models/agent.model.js';

export function createStoreAgent(agent: IAgentConfigs): LlmAgent {
  return new LlmAgent({
    name: 'store_admin_agent',
    description: 'Helps a store administrator manage orders and products.',
    model: agent.llm,
    instruction: INSTRUCTIONS,
    tools: [...createOrderTools(agent.store, agent.logger), ...createProductTools(agent.store, agent.logger)],
    // Low temperature: choosing a tool and copying its arguments should be repeatable.
    generateContentConfig: { temperature: 0.1, maxOutputTokens: agent.maxOutputTokens },
    beforeAgentCallback: ({ session }) => remindToConfirm(session.events),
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
