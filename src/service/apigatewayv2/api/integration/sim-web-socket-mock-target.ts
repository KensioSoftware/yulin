/**
 * The target of a WebSocket API's `MOCK` integration, which answers for
 * itself. Nothing is invoked.
 *
 * On AWS the integration's request template produces the status code. AWS has
 * no documented answer for a mock without one, and people report that it
 * fails. Mapping templates are not simulated, and every mock succeeds here.
 */
export class SimWebSocketMockTarget {
  /** A mock has no address. CloudFormation and CDK write an empty one. */
  public readonly uri = "";

  /** What the integration answers, in the shape a function returns. */
  answer(): { readonly statusCode: number } {
    return { statusCode: 200 };
  }
}
