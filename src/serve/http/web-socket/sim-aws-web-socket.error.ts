/**
 * A simulated WebSocket connection that did not open.
 *
 * `statusCode` is the HTTP status the upgrade request was answered with.
 */
export class SimAwsWebSocketRefused extends Error {
  public override readonly name = "SimAwsWebSocketRefused";

  constructor(
    public readonly statusCode: number,
    public readonly body: string,
  ) {
    super(
      `Simulated WebSocket connection refused with status ${String(statusCode)}${body === "" ? "" : `: ${body}`}`,
    );
  }
}
