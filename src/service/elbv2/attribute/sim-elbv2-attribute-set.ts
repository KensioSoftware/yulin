import {
  SimElbV2InvalidConfigurationRequestException,
  SimElbV2ValidationError,
} from "../error/sim-elbv2.error.js";
import type {
  SimElbV2AttributeDefinition,
  SimElbV2AttributeRequirement,
} from "./sim-elbv2-attribute-definition.js";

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
  private readonly requirements: readonly SimElbV2AttributeRequirement[];
  private readonly values: Map<string, string>;

  /**
   * Hold a resource's attributes at their defaults. `described` is what holds
   * them, as a refusal names it. `requirements` are the rules between them.
   */
  constructor(
    described: string,
    definitions: readonly SimElbV2AttributeDefinition[],
    requirements: readonly SimElbV2AttributeRequirement[] = [],
  ) {
    this.described = described;
    this.requirements = requirements;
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
   * value leaves the resource as it was. The rules between attributes are
   * checked against the values the request would leave behind.
   */
  apply(attributes: readonly SimElbV2AttributeInput[]): void {
    const changes = attributes.map((attribute) => this.checked(attribute));

    this.requireCompatible(
      new Map([
        ...this.values,
        ...changes.map(({ Key: key, Value: value }) => [key, value] as const),
      ]),
    );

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

  private requireCompatible(values: ReadonlyMap<string, string>): void {
    for (const { key, off, requires, values: allowed } of this.requirements) {
      const other = values.get(requires) ?? "";

      if (values.get(key) !== off && !allowed.includes(other)) {
        throw new SimElbV2InvalidConfigurationRequestException(
          `Attribute '${key}' cannot be set while '${requires}' is ` +
            `'${other}'. It needs ${allowed.join(" or ")}.`,
        );
      }
    }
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
