import { randomUUID } from "node:crypto";

import { SimLambdaPreconditionFailedException } from "../../error/sim-lambda.error.js";
import { SimLambdaFunctionPolicy } from "../policy/sim-lambda-function-policy.js";
import {
  type SimLambdaAliasRoute,
  simLambdaAliasRouteTaken,
  type SimLambdaAliasRoutingConfig,
  simLambdaAliasRoutingOutput,
} from "./sim-lambda-alias-routing.js";
import type { SimLambdaFunctionArn } from "../sim-lambda-function-configuration.js";

/**
 * Minimal structural Lambda alias configuration, as returned by CreateAlias,
 * UpdateAlias, GetAlias and ListAliases.
 */
export interface SimLambdaFunctionAliasConfiguration {
  AliasArn: SimLambdaFunctionArn;
  Name: string;
  FunctionVersion: string;
  Description?: string | undefined;
  RoutingConfig?: SimLambdaAliasRoutingConfig;
  RevisionId: string;
}

interface SimLambdaFunctionAliasProperties {
  readonly arn: SimLambdaFunctionArn;
  readonly name: string;
  readonly functionVersion: string;
  readonly description?: string | undefined;
  readonly route?: SimLambdaAliasRoute | undefined;
}

/**
 * Simulated Lambda alias resource. An alias is a name for one published
 * version, or for two that share its traffic by weight.
 *
 * An alias is what a deployed application invokes, so the version it points at
 * changes while the name integrations were built against stays where it is.
 */
export class SimLambdaFunctionAlias {
  public readonly arn: SimLambdaFunctionArn;
  public readonly name: string;
  /**
   * This alias's own resource-based policy, which says who may act on the
   * alias.
   *
   * An alias holds a policy apart from the version it points at, as real
   * Lambda does. A grant made on `live` is what admits a call on `live`, and
   * moving the alias to another version carries the grant with the name rather
   * than leaving it behind.
   */
  public readonly resourcePolicy = new SimLambdaFunctionPolicy();

  #functionVersion: string;
  #description: string | undefined;
  #route: SimLambdaAliasRoute | undefined;
  #revisionId = randomUUID();

  constructor(properties: SimLambdaFunctionAliasProperties) {
    this.arn = properties.arn;
    this.name = properties.name;
    this.#functionVersion = properties.functionVersion;
    this.#description = properties.description;
    this.#route = properties.route;
  }

  /**
   * The published version this alias points at.
   */
  get functionVersion(): string {
    return this.#functionVersion;
  }

  /**
   * The second version this alias sends traffic to, if it splits it.
   */
  get route(): SimLambdaAliasRoute | undefined {
    return this.#route;
  }

  /**
   * Whether this alias points at a version, or sends it part of its traffic.
   */
  reaches(functionVersion: string): boolean {
    return [this.#functionVersion, this.#route?.functionVersion].includes(
      functionVersion,
    );
  }

  /**
   * The version one invocation through this alias runs.
   */
  invokedVersion(): string {
    return this.#route !== undefined && simLambdaAliasRouteTaken(this.#route)
      ? this.#route.functionVersion
      : this.#functionVersion;
  }

  /**
   * Refuse a change naming a `RevisionId` this alias has moved on from, as
   * real UpdateAlias refuses one.
   */
  assertRevision(revisionId: string | undefined): void {
    if (revisionId !== undefined && revisionId !== this.#revisionId) {
      throw new SimLambdaPreconditionFailedException(
        "The Revision Id provided does not match the latest Revision Id. " +
          "Call the GetFunction/GetAlias API to retrieve the latest Revision Id",
      );
    }
  }

  /**
   * Point this alias at another version, and describe it again.
   *
   * An omitted version or description is left as it is, as real UpdateAlias
   * leaves it. The route is the one the alias has from here on.
   * Every update moves the alias on to a new revision.
   */
  update(properties: {
    readonly functionVersion?: string | undefined;
    readonly description?: string | undefined;
    readonly route: SimLambdaAliasRoute | undefined;
  }): void {
    this.#functionVersion = properties.functionVersion ?? this.#functionVersion;
    this.#description = properties.description ?? this.#description;
    this.#route = properties.route;
    this.#revisionId = randomUUID();
  }

  /**
   * Get the AWS-like configuration for this alias.
   */
  configuration(): SimLambdaFunctionAliasConfiguration {
    return {
      AliasArn: this.arn,
      Name: this.name,
      FunctionVersion: this.#functionVersion,
      Description: this.#description,
      ...simLambdaAliasRoutingOutput(this.#route),
      RevisionId: this.#revisionId,
    };
  }
}
