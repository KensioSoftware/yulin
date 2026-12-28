import type { SimCreateIntegrationCommandInput } from "../command/integration/integration.command.js";
import type { SimHttpApiOpenApiObject } from "./sim-http-api-openapi-object.js";
import type { SimHttpApiOpenApiValue } from "./sim-http-api-openapi-value.js";

/**
 * The integration members that configure something this simulation does not do
 * with a request, all deferred rather than dropped.
 *
 * `integrationMethod` is not a member AWS documents. A document names the method
 * `httpMethod`. The connection members configure a private integration through
 * a VPC link.
 */
const deferredMembers = [
  "integrationMethod",
  "integrationSubtype",
  "requestParameters",
  "credentials",
  "tlsConfig",
  "responseTransferMode",
  "connectionId",
  "connectionType",
];

const deferred =
  "configures something this simulation does not do with a request, so an " +
  "integration carrying it would behave differently here than on AWS";

/**
 * One `x-amazon-apigateway-integration` object, read into the
 * CreateIntegration input it asks for.
 *
 * The values are handed to CreateIntegration rather than checked here, so what
 * an integration URI may be and which payload formats are simulated are stated
 * in one place. Only the translation is here: a document names an integration
 * type in lower case, and the command takes the upper case name the SDK uses.
 */
export class SimHttpApiOpenApiIntegration {
  private readonly value: SimHttpApiOpenApiValue;

  constructor(value: SimHttpApiOpenApiValue) {
    this.value = value;
  }

  /**
   * The CreateIntegration input this integration asks for.
   */
  createIntegrationInput(apiId: string): SimCreateIntegrationCommandInput {
    const object = this.value.object();
    object.refuseMembers(deferredMembers, deferred);
    // The type is read first, because each type reads `httpMethod` its own way.
    const integrationType = object
      .member("type")
      .requiredString()
      .toUpperCase();

    return {
      ApiId: apiId,
      IntegrationType: integrationType,
      ...this.integrationMethod(object, integrationType),
      IntegrationUri: object.member("uri").requiredString(),
      PayloadFormatVersion: object
        .member("payloadFormatVersion")
        .requiredString(),
    };
  }

  /**
   * The method an HTTP proxy integration calls its endpoint with, which a
   * document names `httpMethod`.
   *
   * A Lambda proxy integration takes no method. An absent `httpMethod` is
   * accepted on one, because API Gateway invokes a function the one way
   * whether or not the document says so. POST is the method it calls Lambda's
   * invoke API with, and any other says the document meant something else.
   */
  private integrationMethod(
    object: SimHttpApiOpenApiObject,
    integrationType: string,
  ): Pick<SimCreateIntegrationCommandInput, "IntegrationMethod"> {
    const declared = object.member("httpMethod");
    const httpMethod = declared.optionalString();

    if (integrationType === "HTTP_PROXY") {
      return { IntegrationMethod: httpMethod };
    }

    if (httpMethod !== undefined && httpMethod !== "POST") {
      throw declared.refusal(
        `is '${httpMethod}', and a Lambda proxy integration is declared with ` +
          `POST, which is the method API Gateway calls Lambda with`,
      );
    }

    return {};
  }
}
