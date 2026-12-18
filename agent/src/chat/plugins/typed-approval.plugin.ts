import { BasePlugin, type Context } from '@google/adk';
import type { Content } from '@google/genai';
import { remindToConfirm } from '../utils/typed-approval.util.js';

/** Answers a typed "yes" to an open proposal before the agent runs, so the model is never asked. */
export class TypedApprovalPlugin extends BasePlugin {
  constructor() {
    super('typed-approval');
  }

  /**
   * Returns a reminder to use the card instead of running the agent, when the message answers an
   * open proposal.
   */
  override async beforeAgentCallback({
    callbackContext,
  }: {
    callbackContext: Context;
  }): Promise<Content | undefined> {
    return remindToConfirm(callbackContext.session.events);
  }
}
