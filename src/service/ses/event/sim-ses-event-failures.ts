import type { SimSesEventType } from "../configuration-set/event-destination/sim-ses-event-type.js";
import { SimSesEventNotPermittedError } from "../error/sim-ses-event-delivery.error.js";

/**
 * One event a destination asked for and did not get.
 */
export interface SimSesEventFailure {
  readonly configurationSetName: string;
  readonly eventDestinationName: string;
  readonly eventType: SimSesEventType;
  readonly messageId: string;

  /** Why the event did not arrive. */
  readonly reason: string;
}

/**
 * The events that could not be published.
 *
 * SES reports none of these to the sender. The send had already succeeded, and
 * the event is lost. They are kept for a test to read.
 */
export class SimSesEventFailures {
  readonly #failures: SimSesEventFailure[] = [];
  readonly #warned = new Set<string>();

  get all(): readonly SimSesEventFailure[] {
    return [...this.#failures];
  }

  /**
   * Keep a failure, and warn about the first of its kind.
   *
   * A refusal by a policy is an outcome a test may be written to check. It is
   * recorded without a warning.
   */
  record(failure: Omit<SimSesEventFailure, "reason">, error: unknown): void {
    const reason = error instanceof Error ? error.message : String(error);

    this.#failures.push({ ...failure, reason });

    if (error instanceof SimSesEventNotPermittedError) {
      return;
    }

    const warning =
      `Simulated SES could not publish to event destination ` +
      `${failure.eventDestinationName} of configuration set ` +
      `${failure.configurationSetName}: ${reason}`;

    if (this.#warned.has(warning)) {
      return;
    }

    this.#warned.add(warning);
    // oxlint-disable-next-line no-console
    console.warn(warning);
  }
}
