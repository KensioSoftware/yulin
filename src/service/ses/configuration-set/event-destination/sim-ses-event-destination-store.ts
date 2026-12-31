import {
  SimSesAlreadyExistsException,
  SimSesLimitExceededException,
  SimSesNotFoundException,
} from "../../error/sim-ses.error.js";
import {
  SimSesEventDestination,
  type SimSesEventDestinationSettings,
} from "./sim-ses-event-destination.js";
import type { SimSesEventType } from "./sim-ses-event-type.js";

/**
 * How many event destinations one configuration set may have.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/quotas.html
 */
const maximumEventDestinations = 10;

/**
 * The event destinations of one configuration set.
 */
export class SimSesEventDestinationStore {
  readonly #configurationSetName: string;
  readonly #destinations = new Map<string, SimSesEventDestination>();

  constructor(configurationSetName: string) {
    this.#configurationSetName = configurationSetName;
  }

  /**
   * Every destination, in the order they were created.
   */
  get all(): readonly SimSesEventDestination[] {
    return this.#destinations.values().toArray();
  }

  /**
   * The destinations an event of one type is published to.
   */
  wanting(type: SimSesEventType): readonly SimSesEventDestination[] {
    return this.all.filter((destination) => destination.wants(type));
  }

  /**
   * Add a destination, refusing a name that is taken.
   */
  create(
    name: string,
    settings: SimSesEventDestinationSettings,
  ): SimSesEventDestination {
    if (this.#destinations.has(name)) {
      throw new SimSesAlreadyExistsException(
        `Event destination ${name} already exists for configuration set ` +
          `${this.#configurationSetName}.`,
      );
    }

    if (this.#destinations.size >= maximumEventDestinations) {
      throw new SimSesLimitExceededException(
        `Configuration set ${this.#configurationSetName} already has ` +
          `${String(maximumEventDestinations)} event destinations.`,
      );
    }

    return this.put(name, settings);
  }

  /**
   * Replace what a destination was created with. It has to exist.
   */
  update(
    name: string,
    settings: SimSesEventDestinationSettings,
  ): SimSesEventDestination {
    this.require(name);

    return this.put(name, settings);
  }

  /**
   * Remove a destination. It has to exist.
   */
  delete(name: string): void {
    this.require(name);
    this.#destinations.delete(name);
  }

  private require(name: string): void {
    if (!this.#destinations.has(name)) {
      throw new SimSesNotFoundException(
        `Event destination ${name} does not exist for configuration set ` +
          `${this.#configurationSetName}.`,
      );
    }
  }

  private put(
    name: string,
    settings: SimSesEventDestinationSettings,
  ): SimSesEventDestination {
    const destination = new SimSesEventDestination({
      configurationSetName: this.#configurationSetName,
      name,
      settings,
    });

    this.#destinations.set(name, destination);

    return destination;
  }
}
