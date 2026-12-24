import { isRecord } from "../../../../util/type-guard/record.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValue } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { simCfnFirehoseDeliveryStreamPropertyError } from "../sim-cfn-firehose-resource-error.js";

/**
 * One group of fields in a delivery stream Resource, and where it sits.
 *
 * Each reader answers with nothing for a field the template left out, and
 * refuses one that is not the type it has to be.
 */
export class SimCfnFirehoseFields {
  readonly #resource: SimCfnResource;
  readonly #path: string;
  readonly #fields: ReadonlyMap<string, SimCfnTemplateValue>;

  constructor(
    resource: SimCfnResource,
    path: string,
    value: SimCfnTemplateValue,
  ) {
    this.#resource = resource;
    this.#path = path;

    if (!isRecord(value)) {
      throw this.#error(`${path} must be an object`);
    }

    this.#fields = new Map(Object.entries(value));
  }

  /**
   * A field that has to be a string.
   */
  text(field: string): string | undefined {
    const value = this.#fields.get(field);

    if (value !== undefined && typeof value !== "string") {
      throw this.#error(`${this.#path}.${field} must be a string`);
    }

    return value;
  }

  /**
   * A field that has to be a number.
   */
  number(field: string): number | undefined {
    const value = this.#fields.get(field);

    if (value !== undefined && typeof value !== "number") {
      throw this.#error(`${this.#path}.${field} must be a number`);
    }

    return value;
  }

  /**
   * A field that has to be a boolean, which a template can write as a string.
   */
  flag(field: string): boolean | undefined {
    const value = this.#fields.get(field);

    if (value === undefined || typeof value === "boolean") {
      return value;
    }

    if (value !== "true" && value !== "false") {
      throw this.#error(`${this.#path}.${field} must be a boolean`);
    }

    return value === "true";
  }

  /**
   * A field holding a group of its own.
   */
  group(field: string): SimCfnFirehoseFields | undefined {
    return this.nested(
      field,
      (value, path) => new SimCfnFirehoseFields(this.#resource, path, value),
    );
  }

  /**
   * A field holding a list of groups.
   */
  groups(field: string): readonly SimCfnFirehoseFields[] {
    const value = this.#fields.get(field) ?? [];

    if (!Array.isArray(value)) {
      throw this.#error(`${this.#path}.${field} must be a list`);
    }

    return value.map(
      (item: SimCfnTemplateValue, index) =>
        new SimCfnFirehoseFields(
          this.#resource,
          `${this.#path}.${field}.${String(index)}`,
          item,
        ),
    );
  }

  /**
   * A field read by something else, which is told where it is.
   */
  nested<T>(
    field: string,
    read: (value: SimCfnTemplateValue, path: string) => T,
  ): T | undefined {
    const value = this.#fields.get(field);

    return value === undefined
      ? undefined
      : read(value, `${this.#path}.${field}`);
  }

  /**
   * Record the fields here that this simulation gives no behaviour to.
   */
  ignore(reasons: ReadonlyMap<string, string>): void {
    for (const [field, reason] of reasons) {
      if (this.#fields.has(field)) {
        this.#resource.ignoreProperty(`${this.#path}.${field}`, reason);
      }
    }
  }

  /**
   * Record the whole group as one this simulation gives no behaviour to.
   */
  ignoreAll(reason: string): void {
    this.#resource.ignoreProperty(this.#path, reason);
  }

  #error(reason: string): Error {
    return simCfnFirehoseDeliveryStreamPropertyError(
      this.#resource.logicalId,
      reason,
    );
  }
}
