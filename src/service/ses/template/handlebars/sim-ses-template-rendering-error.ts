/**
 * A template and the data a send carried do not go together.
 *
 * SES has accepted the message by the time it finds this out, so the send
 * catches this and records the failure. The caller never sees it thrown.
 */
export class SimSesTemplateRenderingError extends Error {
  public override readonly name = "SimSesTemplateRenderingError";
}
