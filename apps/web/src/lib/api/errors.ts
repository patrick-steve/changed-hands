/**
 * An error a backend can throw to choose the HTTP status the route returns.
 * Anything else thrown becomes a 500 with a generic message.
 */
export class DemoError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'DemoError';
  }
}
