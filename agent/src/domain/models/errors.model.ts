/** A request the agent must refuse. The message is written for the administrator. */
export class RuleViolation extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'RuleViolation';
  }
}

/** The store API understood the request and refused it. */
export class StoreApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'StoreApiError';
  }
}

/** The store API could not be reached, timed out, or failed internally. */
export class StoreUnavailableError extends Error {
  constructor(cause: unknown) {
    super('The store API is unavailable', { cause });
    this.name = 'StoreUnavailableError';
  }
}
