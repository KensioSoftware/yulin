import { SimApiGatewayV2Error } from "../../error/sim-api-gateway-v2.error.js";

/**
 * Simulated API Gateway management API GoneException. The connection has
 * closed, or never existed.
 */
export class SimWebSocketGone extends SimApiGatewayV2Error {
  public override readonly name = "GoneException";

  constructor(message: string) {
    super(message, { httpStatusCode: 410 });
  }
}

/**
 * Simulated API Gateway management API ForbiddenException. The caller may not
 * manage the connection, or the endpoint reaches no stage of a WebSocket API.
 */
export class SimWebSocketForbidden extends SimApiGatewayV2Error {
  public override readonly name = "ForbiddenException";

  constructor(message: string) {
    super(message, { httpStatusCode: 403 });
  }
}

/**
 * Simulated API Gateway management API PayloadTooLargeException. The message
 * is over the size a WebSocket API carries.
 */
export class SimWebSocketPayloadTooLarge extends SimApiGatewayV2Error {
  public override readonly name = "PayloadTooLargeException";

  constructor(message: string) {
    super(message, { httpStatusCode: 413 });
  }
}
