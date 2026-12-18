import { BaseLlm, type BaseLlmConnection, type LlmRequest, type LlmResponse } from '@google/adk';
import type { Content } from '@google/genai';
import { trace } from '@opentelemetry/api';
import { textOf } from '../../content.js';
import type { IMessage } from '../../domain/models/conversation.model.js';
import { LLM_UNAVAILABLE } from '../../llm/models/errors.model.js';
import type { Logger } from '../../logger.js';
import { classifyRequest, type IClassification } from '../rules/request-intent.rules.js';

/** A model that can say whether it can take requests right now, and if not, why. */
export interface IRoutableLlm extends BaseLlm {
  /** Whether the model can take requests now. */
  isReady(): Promise<boolean>;
  /** Why the model cannot take requests, or undefined when it can. */
  problem(): Promise<string | undefined>;
}

export interface IRoute extends IClassification {
  model: string;
}

/** How long a check whether the stronger model is installed stays valid. */
const AVAILABILITY_TTL_MS = 60_000;

/**
 * Sends complex changes to a stronger model and everything else to the regular one. Every step of a
 * turn goes to the same model, because the classification depends only on the conversation.
 *
 * When the stronger model is missing or fails to answer, the regular one takes over, so routing can
 * make answers better but never makes the assistant unavailable.
 */
export class RoutingLlm extends BaseLlm {
  /** The route of the most recent model call, for evals. */
  lastRoute?: IRoute;
  private availability?: { isAvailable: boolean; checkedAt: number };

  constructor(
    private readonly regular: IRoutableLlm,
    private readonly strong: IRoutableLlm,
    private readonly logger: Logger,
  ) {
    super({ model: regular.model });
  }

  /**
   * Classifies the request, sends it to the chosen model, and yields its replies. If the stronger
   * model fails before answering, the regular model answers instead.
   */
  override async *generateContentAsync(
    request: LlmRequest,
    stream = false,
    signal?: AbortSignal,
  ): AsyncGenerator<LlmResponse, void> {
    const classification = classifyRequest(messagesIn(request.contents));
    const wantsStrong = classification.complexity === 'complex' && classification.intent === 'change';
    let llm = wantsStrong && (await this.isStrongAvailable()) ? this.strong : this.regular;
    this.record({ ...classification, model: llm.model });

    let hasAnswered = false;
    for await (const response of llm.generateContentAsync(request, stream, signal)) {
      if (!hasAnswered && response.errorCode === LLM_UNAVAILABLE && llm === this.strong) {
        this.logger.warn({ model: llm.model, error: response.errorMessage }, 'strong model failed, using the regular one');
        this.availability = { isAvailable: false, checkedAt: Date.now() };
        llm = this.regular;
        this.record({ ...classification, model: llm.model });
        yield* llm.generateContentAsync(request, stream, signal);
        return;
      }
      hasAnswered = true;
      yield response;
    }
  }

  /** Not supported: live connections are not routed. */
  override connect(): Promise<BaseLlmConnection> {
    return Promise.reject(new Error('Live connections are not supported'));
  }

  /** Only the regular model is required: without the stronger one, requests still get answered. */
  isReady(): Promise<boolean> {
    return this.regular.isReady();
  }

  /** The regular model's problem, if any. The stronger model's is only logged. */
  problem(): Promise<string | undefined> {
    return this.regular.problem();
  }

  /**
   * Whether the stronger model can be used, checked at most once a minute. Logs when that changes.
   */
  async isStrongAvailable(): Promise<boolean> {
    const now = Date.now();
    if (this.availability && now - this.availability.checkedAt < AVAILABILITY_TTL_MS) {
      return this.availability.isAvailable;
    }
    const problem = await this.strong.problem();
    const isAvailable = problem === undefined;
    if (this.availability?.isAvailable !== isAvailable) {
      if (isAvailable) this.logger.info({ model: this.strong.model }, 'strong model available');
      else this.logger.warn({ model: this.strong.model, problem }, 'strong model not available, using the regular one');
    }
    this.availability = { isAvailable, checkedAt: now };
    return isAvailable;
  }

  /** Remembers the route for evals and records it on the span of the model call. */
  private record(route: IRoute): void {
    this.lastRoute = route;
    // The span of this model call. ADK records the regular model's name, so the real one is set here.
    const span = trace.getActiveSpan();
    span?.setAttribute('gen_ai.request.model', route.model);
    span?.setAttribute('store.intent', route.intent);
    span?.setAttribute('store.complexity', route.complexity);
    if (route.reasons.length > 0) span?.setAttribute('store.complexity.reasons', route.reasons);
  }
}

/** The typed messages and replies of the request. Tool calls and their results are left out. */
function messagesIn(contents: Content[]): IMessage[] {
  return contents.flatMap(({ role, parts }): IMessage[] => {
    if (parts?.some((part) => part.functionResponse)) return [];
    const text = textOf(parts);
    return text ? [{ from: role === 'model' ? 'assistant' : 'administrator', text }] : [];
  });
}
