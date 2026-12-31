import { SimSesError } from "./sim-ses.error.js";

/**
 * An event destination that names something the simulation does not have.
 */
export class SimSesEventDeliveryError extends SimSesError {
  public override readonly name: string = "SimSesEventDeliveryError";
}

/**
 * An event destination SES has no permission to publish to.
 */
export class SimSesEventNotPermittedError extends SimSesEventDeliveryError {
  public override readonly name = "SimSesEventNotPermittedError";
}
