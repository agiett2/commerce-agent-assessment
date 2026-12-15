/** A chat request that cannot be served. The message is shown to the administrator. */
export class ChatError extends Error {
  constructor(
    readonly httpStatus: number,
    message: string,
  ) {
    super(message);
    this.name = 'ChatError';
  }
}
