import type { JSONValue } from "../../../util/type-guard/json.js";
import type {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Unsimulated,
} from "../error/sim-api-gateway-v2.error.js";
import { SimHttpApiOpenApiObject } from "./sim-http-api-openapi-object.js";
import type { SimHttpApiOpenApiPointer } from "./sim-http-api-openapi-pointer.js";
import {
  simHttpApiOpenApiRefusal,
  simHttpApiOpenApiUnsimulated,
} from "./sim-http-api-openapi-refusal.js";

interface SimHttpApiOpenApiValueProperties {
  readonly pointer: SimHttpApiOpenApiPointer;
  readonly value: JSONValue | undefined;
}

const missing = "is required, and the document does not carry it";

/**
 * One value of the document being imported, at the pointer that reaches it.
 *
 * A document arrives as whatever JSON held, so every read narrows a value and
 * refuses the shapes it cannot be. Nothing here knows what any member means:
 * that is the readers above, which is what keeps the narrowing in one place
 * and the meaning in classes named after the thing they read.
 */
export class SimHttpApiOpenApiValue {
  public readonly pointer: SimHttpApiOpenApiPointer;
  private readonly value: JSONValue | undefined;

  constructor(properties: SimHttpApiOpenApiValueProperties) {
    this.pointer = properties.pointer;
    this.value = properties.value;
  }

  /**
   * Whether the document leaves this member out.
   */
  absent(): boolean {
    return this.value === undefined;
  }

  /**
   * Refuse this member, naming where it is in the document.
   */
  refusal(reason: string): SimApiGatewayV2BadRequest {
    return simHttpApiOpenApiRefusal(this.pointer, reason);
  }

  /**
   * Refuse this member as one AWS imports and this simulation does not.
   */
  unsimulated(reason: string): SimApiGatewayV2Unsimulated {
    return simHttpApiOpenApiUnsimulated(this.pointer, reason);
  }

  /**
   * This value as an object, refusing a document that left it out.
   */
  object(): SimHttpApiOpenApiObject {
    const object = this.optionalObject();

    if (object === undefined) {
      throw this.refusal(missing);
    }

    return object;
  }

  /**
   * This value as an object when the document carries one.
   */
  optionalObject(): SimHttpApiOpenApiObject | undefined {
    if (this.value === undefined) {
      return undefined;
    }

    if (
      typeof this.value !== "object" ||
      this.value === null ||
      Array.isArray(this.value)
    ) {
      throw this.refusal("has to be an object");
    }

    return new SimHttpApiOpenApiObject({
      pointer: this.pointer,
      members: new Map(Object.entries(this.value)),
    });
  }

  /**
   * This value as a string, refusing a document that left it out.
   */
  requiredString(): string {
    const text = this.optionalString();

    if (text === undefined || text.length === 0) {
      throw this.refusal(missing);
    }

    return text;
  }

  /**
   * This value as a string when the document carries one.
   */
  optionalString(): string | undefined {
    if (this.value === undefined) {
      return undefined;
    }

    if (typeof this.value !== "string") {
      throw this.refusal("has to be a string");
    }

    return this.value;
  }

  /**
   * This value as a boolean when the document carries one, which is the shape
   * an authorizer's `enableSimpleResponses` takes.
   */
  optionalBoolean(): boolean | undefined {
    if (this.value === undefined) {
      return undefined;
    }

    if (typeof this.value !== "boolean") {
      throw this.refusal("has to be a boolean");
    }

    return this.value;
  }

  /**
   * This value as a number when the document carries one, which is the shape
   * an authorizer's `authorizerResultTtlInSeconds` takes.
   */
  optionalNumber(): number | undefined {
    if (this.value === undefined) {
      return undefined;
    }

    if (typeof this.value !== "number") {
      throw this.refusal("has to be a number");
    }

    return this.value;
  }

  /**
   * The entries of this value as an array, when the document carries one.
   */
  optionalArray(): readonly SimHttpApiOpenApiValue[] | undefined {
    if (this.value === undefined) {
      return undefined;
    }

    if (!Array.isArray(this.value)) {
      throw this.refusal("has to be an array");
    }

    return this.value.map(
      (entry, index) =>
        new SimHttpApiOpenApiValue({
          pointer: this.pointer.child(String(index)),
          value: entry,
        }),
    );
  }

  /**
   * The entries of this value as strings, when the document carries them.
   */
  optionalStringList(): readonly string[] | undefined {
    return this.optionalArray()?.map((entry) => entry.requiredString());
  }
}
