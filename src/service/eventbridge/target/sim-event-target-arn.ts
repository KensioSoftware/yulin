import type { SimAwsAccountId } from "../../aws/sim-aws-account-id.js";
import type { AwsRegionName } from "../../aws/sim-aws-region.js";
import { SimEventBridgeValidationException } from "../error/sim-event-bridge.error.js";
import {
  isSimEventTargetService,
  simEventTargetResourceShapes,
  type SimEventTargetService,
} from "./sim-event-target-resource.js";

/**
 * The fewest colon separated parts any target ARN has.
 */
const minimumArnParts = 6;

interface SimEventTargetArnProperties {
  readonly value: string;
  readonly service: SimEventTargetService;
  readonly regionName: AwsRegionName;
  readonly accountId: SimAwsAccountId;
  readonly resource: string;
  readonly resourceName: string;
  readonly functionQualifier: string | undefined;
}

/**
 * The ARN of somewhere a rule sends events.
 *
 * Target ARNs are read here rather than by `parseSimArn`, because the services
 * this delivers to write their resource part several ways: a queue and a topic
 * put the name straight after the Account with no type in front of it, a
 * function writes `function:<name>`, and a cluster writes `cluster/<name>`.
 *
 * A target in another Account or Region is allowed, as real EventBridge
 * delivers across both.
 */
export class SimEventTargetArn {
  public readonly value: string;
  public readonly service: SimEventTargetService;
  public readonly regionName: AwsRegionName;
  public readonly accountId: SimAwsAccountId;

  /**
   * The resource part of the ARN, with no type separator taken off it.
   */
  public readonly resource: string;

  /**
   * The name of the queue, function, cluster or other resource this ARN names,
   * with the resource type taken off it.
   */
  public readonly resourceName: string;

  /**
   * The version or alias this ARN qualified a function with, or nothing when
   * it named the function itself.
   */
  public readonly functionQualifier: string | undefined;

  private constructor(properties: SimEventTargetArnProperties) {
    this.value = properties.value;
    this.service = properties.service;
    this.regionName = properties.regionName;
    this.accountId = properties.accountId;
    this.resource = properties.resource;
    this.resourceName = properties.resourceName;
    this.functionQualifier = properties.functionQualifier;
  }

  /**
   * Read a target ARN, refusing one this simulation cannot deliver to.
   *
   * An ARN naming a service that is not simulated as a target is refused when
   * the target is added rather than when an event first matches, so a rule
   * that cannot work says so at the point it was written.
   */
  static of(value: string | undefined): SimEventTargetArn {
    if (value === undefined || value === "") {
      throw new SimEventBridgeValidationException(
        "Invalid parameter: Target Arn is required",
      );
    }

    const parts = value.split(":");
    const [prefix, partition, service, regionName, accountId] = parts;
    const resource = parts.slice(minimumArnParts - 1).join(":");

    // Every part after a split is a string, so each one has to be checked for
    // being empty as well as for being there: `arn:aws:sqs:::` has six parts
    // and names nothing.
    if (
      prefix !== "arn" ||
      partition !== "aws" ||
      service === undefined ||
      regionName === undefined ||
      regionName === "" ||
      accountId === undefined ||
      accountId === "" ||
      resource === "" ||
      parts.length < minimumArnParts
    ) {
      throw new SimEventBridgeValidationException(
        `Invalid parameter: Target Arn Reason: ${value} is not an ARN`,
      );
    }

    if (!isSimEventTargetService(service)) {
      throw new SimEventBridgeValidationException(
        `Target ${value} names ${service}, and simulated EventBridge rules ` +
          `deliver to ${simEventTargetResourceShapes.keys().toArray().join(", ")} ` +
          `targets only.`,
      );
    }

    // Branded at the parse boundary, the way every other ARN reader in the
    // simulator does it: what came off the wire is a string, and this is where
    // it becomes a scope the rest of the simulation can be asked about.
    return new this({
      value,
      service,
      regionName: regionName as AwsRegionName,
      accountId: accountId as SimAwsAccountId,
      resource,
      ...this.namedResource(value, service, resource),
    });
  }

  /**
   * Read the resource the ARN names, refusing one of the right service that is
   * not something a rule can reach.
   */
  private static namedResource(
    value: string,
    service: SimEventTargetService,
    resource: string,
  ): Pick<SimEventTargetArnProperties, "resourceName" | "functionQualifier"> {
    const shape = simEventTargetResourceShapes.get(service);
    const { name, qualifier } = shape?.resource.exec(resource)?.groups ?? {};

    if (name === undefined) {
      throw new SimEventBridgeValidationException(
        `Invalid parameter: Target Arn Reason: ${value} names no ` +
          `${shape?.noun ?? service}. One is ` +
          `arn:aws:${service}:<region>:<account-id>:${shape?.example ?? ""}`,
      );
    }

    return { resourceName: name, functionQualifier: qualifier };
  }
}
