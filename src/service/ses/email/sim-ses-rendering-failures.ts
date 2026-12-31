import type { SimSesSentEmailDestination } from "./sim-ses-sent-email.js";

/**
 * A message SES accepted and then could not render, so never sent.
 */
export interface SimSesRenderingFailure {
  /** What `SendEmail` answered with, as SES answers before it renders. */
  readonly messageId: string;

  readonly fromEmailAddress: string;
  readonly destination: SimSesSentEmailDestination;

  /** The stored template, or undefined for one written into the send. */
  readonly templateName: string | undefined;

  readonly templateData: Readonly<Record<string, unknown>> | undefined;
  readonly configurationSetName: string | undefined;

  /** What went wrong, worded as the SES rendering failure event words it. */
  readonly errorMessage: string;

  readonly failedDate: Date;
}

/**
 * The messages one simulated SES scope accepted and could not render.
 *
 * The caller of `SendEmail` hears nothing about these. Each distinct one is
 * warned about once, because the message a test is looking for is otherwise
 * missing from the record without explanation.
 */
export class SimSesRenderingFailures {
  readonly #failures: SimSesRenderingFailure[] = [];
  readonly #warned = new Set<string>();

  /**
   * Every rendering failure in this scope, oldest first.
   */
  get all(): readonly SimSesRenderingFailure[] {
    return [...this.#failures];
  }

  /**
   * Keep a message that failed to render.
   */
  record(failure: SimSesRenderingFailure): void {
    this.#failures.push(failure);

    const template = failure.templateName ?? "written into the send";
    const warning =
      `Simulated SES accepted a message and could not render its template ` +
      `(${template}), so it was not sent. ${failure.errorMessage}`;

    if (this.#warned.has(warning)) {
      return;
    }

    this.#warned.add(warning);

    // oxlint-disable-next-line no-console
    console.warn(warning);
  }
}
