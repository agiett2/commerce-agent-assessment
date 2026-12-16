import { type BaseLlm } from '@google/adk';
import type { Logger } from '../../logger.js';
import { StoreClient } from '../../store/store-client.js';

export interface IAgentConfigs {
  llm: BaseLlm; store: StoreClient; logger: Logger
}