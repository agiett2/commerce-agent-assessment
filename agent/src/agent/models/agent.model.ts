import { type BaseLlm } from '@google/adk';
import type { Logger } from '../../logger.js';
import type { IStore } from '../../domain/models/store-port.model.js';

export interface IAgentConfigs {
  llm: BaseLlm; store: IStore; logger: Logger;
  /** The most tokens the model may write in one step, including hidden reasoning. */
  maxOutputTokens: number;
}