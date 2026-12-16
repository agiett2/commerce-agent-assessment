import { type BaseLlm } from '@google/adk';
import type { Logger } from '../../logger.js';
import { StoreClient } from '../../store/services/store-client.service.js';

export interface IAgentConfigs {
  llm: BaseLlm; store: StoreClient; logger: Logger;
  /** The most tokens the model may write in one step, including hidden reasoning. */
  maxOutputTokens: number;
}