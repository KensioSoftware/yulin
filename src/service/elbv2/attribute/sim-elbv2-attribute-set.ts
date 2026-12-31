import {
  SimElbV2InvalidConfigurationRequestException,
  SimElbV2ValidationError,
} from "../error/sim-elbv2.error.js";
import type { SimElbV2AttributeDefinition } from "./sim-elbv2-attribute-definition.js";

/**
 * Minimal structural sim ELBv2 attribute, as a request names it.
 */
export interface SimElbV2AttributeInput {
  readonly Key?: string | undefined;
  readonly Value?: string | undefined;
}

/**
 * Minimal structural sim ELBv2 attribute, as a describe reports it.
 */
export interface SimElbV2AttributeView {
  readonly Key: string;
  readonly Value: string;
}

/**
 * The attributes of one resource, and the value each of them has.
 *
 * A describe reports every attribute the resource supports, at its default
 * until a request changes it. A request changes the ones it names and leaves
 * the rest as they were.
 */
export class SimElbV2AttributeSet {
  private readonly definitions: ReadonlyMap<
    string,
    SimElbV2AttributeDefinition
  >;
  private readonly described: string;
  private readonly values: Map<string, string>;

  /**
   * Hold a resource's attributes at their defaults. `described` is what holds
   * them, as a refusal names it.
   */
  constructor(
    described: string,
    definitions: readonly SimElbV2AttributeDefinition[],
  ) {
    this.described = described;
    this.definitions = new Map(
      definitions.map((definition) => [definition.key, definition]),
    );
    this.values = new Map(
      definitions.map((definition) => [definition.key, definition.initial]),
    );
  }

  /**
   * Whether an attribute is turned on.
   */
  isOn(key: string): boolean {
    return this.values.get(key) === "true";
  }

  /**
   * Whether this resource has an attribute by this name at all.
   */
  supports(key: string): boolean {
    return this.definitions.has(key);
  }

  /**
   * Change the attributes a request names.
   *
   * All of them are checked before any is changed, so a request with one bad
   * value leaves the resource as it was.
   */
  apply(attributes: readonly SimElbV2AttributeInput[]): void {
    const changes = attributes.map((attribute) => this.checked(attribute));

    for (const { Key: key, Value: value } of changes) {
      this.values.set(key, value);
    }
  }

  /**
   * Every attribute, in the shape the SDK reads it back in.
   */
  view(): readonly SimElbV2AttributeView[] {
    return this.values
      .entries()
      .map(([key, value]) => ({ Key: key, Value: value }))
      .toArray();
  }

  private checked(attribute: SimElbV2AttributeInput): SimElbV2AttributeView {
    const { Key: key, Value: value } = attribute;

    if (key === undefined || value === undefined) {
      throw new SimElbV2ValidationError(
        "An attribute requires a Key and a Value",
      );
    }

    const definition = this.definitions.get(key);

    if (definition === undefined) {
      throw new SimElbV2InvalidConfigurationRequestException(
        `Attribute '${key}' is not supported on ${this.described}`,
      );
    }

    if (!definition.accepts(value)) {
      throw new SimElbV2InvalidConfigurationRequestException(
        `Attribute '${key}' cannot be '${value}'. It takes ` +
          `${definition.expected}.`,
      );
    }

    return { Key: key, Value: value };
  }
}
