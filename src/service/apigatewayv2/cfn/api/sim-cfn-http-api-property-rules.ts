import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { SimApiGatewayV2Unsimulated } from "../../error/sim-api-gateway-v2.error.js";

interface SimCfnHttpApiPropertyRulesProperties {
  readonly resource: SimCfnResource;
  readonly properties: SimCfnTemplateValueRecord;
}

/**
 * The AWS::ApiGatewayV2::Api rules about which properties may appear together.
 *
 * Each one says why that combination cannot be deployed as written, rather
 * than falling back on the generic "not simulated" wording. What happens to the
 * Resource turns on what real CloudFormation does with the same template. A
 * property AWS has no such thing as fails here too, and a `Body` asking for a
 * WebSocket API leaves the API undeployed.
 */
export class SimCfnHttpApiPropertyRules {
  private readonly resource: SimCfnResource;
  private readonly properties: SimCfnTemplateValueRecord;

  constructor(properties: SimCfnHttpApiPropertyRulesProperties) {
    this.resource = properties.resource;
    this.properties = properties.properties;
  }

  /**
   * Refuse a `Policy` property.
   *
   * The generic refusal reports a property as not simulated, which reads as a
   * gap that will be filled later. There is no such property on this Resource
   * type: HTTP APIs have no resource policies at all, so the only template
   * carrying one was written for a REST API.
   */
  requireNoResourcePolicy(): void {
    this.refuse(
      "Policy",
      "an HTTP API has no resource policy, and AWS has no such property on " +
        "this Resource type. A resource policy is a REST API feature, " +
        "declared on AWS::ApiGateway::RestApi. Authorize the API's routes " +
        "with AuthorizationType AWS_IAM instead.",
    );
  }

  /**
   * Record a `FailOnWarnings` on an API that imports nothing.
   *
   * There are no import warnings without an import, so the property says
   * nothing about this API either way, and real CloudFormation accepts the
   * same template.
   */
  ignoreFailOnWarningsWithoutBody(): void {
    this.ignore(
      "FailOnWarnings",
      "it says what to do with the warnings an OpenAPI import finds, and " +
        "this Resource has no Body to import",
    );
  }

  /**
   * Refuse an API declared with the WebSocket protocol. The template deploys
   * without it, and without everything that refers to it.
   */
  refuseWebSocketApi(): void {
    if (this.properties["ProtocolType"] !== "WEBSOCKET") {
      return;
    }

    throw new SimApiGatewayV2Unsimulated(
      "WebSocket APIs are not simulated in a CloudFormation template. " +
        "CreateApi makes one.",
    );
  }

  /**
   * Refuse a `ProtocolType` an imported API cannot have.
   */
  requireHttpProtocolType(protocolType: string | undefined): void {
    if (protocolType === undefined || protocolType === "HTTP") {
      return;
    }

    throw new SimApiGatewayV2Unsimulated(
      "ProtocolType asks for a WebSocket API, and an OpenAPI document " +
        "declares an HTTP API.",
    );
  }

  /**
   * Refuse a property this Resource carries, if it carries it.
   */
  private refuse(name: string, reason: string): void {
    if (!Object.keys(this.properties).includes(name)) {
      return;
    }

    throw this.error(name, reason);
  }

  /**
   * Record a property this Resource carries and is created without, if it
   * carries it.
   */
  private ignore(name: string, reason: string): void {
    if (!Object.keys(this.properties).includes(name)) {
      return;
    }

    this.resource.ignoreProperty(
      name,
      `AWS::ApiGatewayV2::Api property ${name} is not applied: ${reason}`,
    );
  }

  /**
   * The diagnostic for a property that cannot be deployed as written.
   */
  private error(name: string, reason: string): Error {
    return new Error(
      `AWS::ApiGatewayV2::Api ${this.resource.logicalId} property ${name} ` +
        `cannot be deployed: ${reason}`,
    );
  }
}
