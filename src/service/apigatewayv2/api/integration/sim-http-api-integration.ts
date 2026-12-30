import { faker } from "@faker-js/faker/locale/en";

import type { Brand } from "../../../../util/brand.type.js";
import { SimHttpApiHttpTarget } from "./sim-http-api-http-target.js";
import type { SimHttpApiLambdaUri } from "./sim-http-api-lambda-uri.js";
import { SimWebSocketMockTarget } from "./sim-web-socket-mock-target.js";

/**
 * The id API Gateway allocates for one integration.
 */
export type SimHttpApiIntegrationId = Brand<string, "SimHttpApiIntegrationId">;

/**
 * The integration types simulated. An HTTP API has a Lambda proxy and an HTTP
 * proxy. A WebSocket API has a Lambda proxy and a mock.
 */
export type SimHttpApiIntegrationType = "AWS_PROXY" | "HTTP_PROXY" | "MOCK";

/**
 * Where an integration sends a request. An `AWS_PROXY` integration has a
 * Lambda function, and an `HTTP_PROXY` one has an HTTP endpoint. A `MOCK` one
 * sends it nowhere.
 */
export type SimHttpApiIntegrationTarget =
  | SimHttpApiHttpTarget
  | SimHttpApiLambdaUri
  | SimWebSocketMockTarget;

/**
 * The two formats API Gateway sends a request to a function in. A handler or
 * an authorizer written for one reads event fields the other does not have.
 */
export type SimHttpApiPayloadFormatVersion = "1.0" | "2.0";

/**
 * Whether a payload format version is one API Gateway has.
 */
export function isSimHttpApiPayloadFormatVersion(
  version: string | undefined,
): version is SimHttpApiPayloadFormatVersion {
  return version === "1.0" || version === "2.0";
}

/**
 * Allocate an integration id.
 *
 * Real API Gateway ids are opaque short lowercase alphanumeric strings; the
 * exact length is not part of the API contract, so only the shape is matched.
 */
export function makeSimHttpApiIntegrationId(): SimHttpApiIntegrationId {
  return faker.helpers.fromRegExp(/[a-z0-9]{8}/) as SimHttpApiIntegrationId;
}

interface SimHttpApiIntegrationProperties {
  readonly integrationId: SimHttpApiIntegrationId;
  readonly target: SimHttpApiIntegrationTarget;
  readonly payloadFormatVersion: SimHttpApiPayloadFormatVersion;
  /**
   * The method a WebSocket API reports for its Lambda integration. An HTTP
   * endpoint carries its own.
   */
  readonly integrationMethod?: string | undefined;
  readonly description?: string | undefined;
}

/**
 * Minimal structural integration view, as the Create and Get commands return.
 */
export interface SimHttpApiIntegrationView {
  IntegrationId: string;
  IntegrationType: SimHttpApiIntegrationType;
  IntegrationMethod?: string;
  /** Absent on a mock integration, which has none. */
  IntegrationUri?: string;
  PayloadFormatVersion: SimHttpApiPayloadFormatVersion;
  Description?: string;
}

/**
 * A simulated integration: what the API does with a request one of
 * its routes matched.
 *
 * The target settles the integration type. The payload format is the one a
 * Lambda function is invoked with, and is always `1.0` for an HTTP endpoint.
 */
export class SimHttpApiIntegration {
  public readonly integrationId: SimHttpApiIntegrationId;
  public readonly target: SimHttpApiIntegrationTarget;
  public readonly payloadFormatVersion: SimHttpApiPayloadFormatVersion;
  public readonly integrationMethod?: string | undefined;
  public readonly description?: string | undefined;

  constructor(properties: SimHttpApiIntegrationProperties) {
    this.integrationId = properties.integrationId;
    this.target = properties.target;
    this.payloadFormatVersion = properties.payloadFormatVersion;
    this.integrationMethod =
      properties.target instanceof SimHttpApiHttpTarget
        ? properties.target.method
        : properties.integrationMethod;
    this.description = properties.description;
  }

  /**
   * The type of this integration, as its target settles it.
   */
  get integrationType(): SimHttpApiIntegrationType {
    if (this.target instanceof SimHttpApiHttpTarget) {
      return "HTTP_PROXY";
    }

    if (this.target instanceof SimWebSocketMockTarget) {
      return "MOCK";
    }

    return "AWS_PROXY";
  }

  /**
   * The function ARN or the endpoint URL this integration sends requests to,
   * as the request gave it and the API hands it back.
   */
  get integrationUri(): string {
    return this.target.uri;
  }

  /**
   * Get the AWS-like view of this integration.
   */
  view(): SimHttpApiIntegrationView {
    const view: SimHttpApiIntegrationView = {
      IntegrationId: this.integrationId,
      IntegrationType: this.integrationType,
      ...(this.integrationMethod !== undefined && {
        IntegrationMethod: this.integrationMethod,
      }),
      ...(this.integrationUri !== "" && {
        IntegrationUri: this.integrationUri,
      }),
      PayloadFormatVersion: this.payloadFormatVersion,
      ...(this.description !== undefined && {
        Description: this.description,
      }),
    };

    return view;
  }
}
