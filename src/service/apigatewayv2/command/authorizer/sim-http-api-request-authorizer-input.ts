import type { SimHttpApiAuthorizerId } from "../../api/authorizer/sim-http-api-authorizer.js";
import { SimHttpApiIdentitySourceParser } from "../../api/authorizer/identity/sim-http-api-identity-source-parser.js";
import { SimHttpApiIdentitySources } from "../../api/authorizer/identity/sim-http-api-identity-sources.js";
import { SimHttpApiRequestAuthorizer } from "../../api/authorizer/sim-http-api-request-authorizer.js";
import type { SimHttpApiPayloadFormatVersion } from "../../api/integration/sim-http-api-integration.js";
import { simHttpApiPayloadFormatVersion } from "../sim-http-api-payload-format-version.js";
import { SimHttpApiLambdaUri } from "../../api/integration/sim-http-api-lambda-uri.js";
import { SimApiGatewayV2BadRequest } from "../../error/sim-api-gateway-v2.error.js";
import type { SimCreateAuthorizerCommandInput } from "./authorizer.command.js";
import type { SimHttpApiAuthorizerInput } from "./sim-http-api-authorizer-input.js";
import { SimHttpApiAuthorizerOptions } from "./sim-http-api-authorizer-options.js";

/**
 * The longest AWS holds a Lambda authorizer's decision for.
 */
const maximumResultTtlSeconds = 3600;

/**
 * Reads the inputs a Lambda `REQUEST` authorizer is created from.
 *
 * The function and the payload format are both required rather than defaulted.
 * An authorizer naming no function has nothing to ask, and AWS requires the
 * payload format of an HTTP API's Lambda authorizer.
 */
export class SimHttpApiRequestAuthorizerInput implements SimHttpApiAuthorizerInput {
  private readonly input: SimCreateAuthorizerCommandInput;
  private readonly options = new SimHttpApiAuthorizerOptions("REQUEST");
  private readonly identitySourceParser = new SimHttpApiIdentitySourceParser();

  constructor(input: SimCreateAuthorizerCommandInput) {
    this.input = input;
  }

  /**
   * The `REQUEST` authorizer this input asks for.
   */
  read(authorizerId: SimHttpApiAuthorizerId): SimHttpApiRequestAuthorizer {
    this.options.refuse(
      "JwtConfiguration",
      this.input.JwtConfiguration,
      "and a REQUEST authorizer verifies no token: its function decides",
    );
    const payloadFormatVersion = this.payloadFormatVersion();
    const resultTtlSeconds = this.resultTtlSeconds();

    return new SimHttpApiRequestAuthorizer({
      authorizerId,
      name: this.input.Name ?? "",
      lambdaUri: this.lambdaUri(),
      identitySources: this.identitySources(),
      payloadFormatVersion,
      enableSimpleResponses: this.enableSimpleResponses(payloadFormatVersion),
      resultTtlSeconds,
    });
  }

  /**
   * The function this authorizer invokes.
   *
   * An `AuthorizerUri` is written in the same wrapped form an integration URI
   * is, so it is read by the same parser and refused for the same reasons.
   */
  private lambdaUri(): SimHttpApiLambdaUri {
    const uri = this.input.AuthorizerUri;

    if (uri === undefined || uri.length === 0) {
      throw new SimApiGatewayV2BadRequest(
        "CreateAuthorizer with AuthorizerType REQUEST requires AuthorizerUri",
      );
    }

    return SimHttpApiLambdaUri.parseAuthorizerUri(uri);
  }

  /**
   * The payload format, which has to be stated.
   */
  private payloadFormatVersion(): SimHttpApiPayloadFormatVersion {
    const version = this.input.AuthorizerPayloadFormatVersion;

    if (version === undefined) {
      throw new SimApiGatewayV2BadRequest(
        "CreateAuthorizer with AuthorizerType REQUEST requires " +
          "AuthorizerPayloadFormatVersion: AWS has '1.0' and '2.0'",
      );
    }

    return simHttpApiPayloadFormatVersion(
      "CreateAuthorizer AuthorizerPayloadFormatVersion",
      version,
    );
  }

  /**
   * Whether the function answers yes or no in place of a policy, which AWS
   * documents for payload format 2.0 alone.
   */
  private enableSimpleResponses(
    payloadFormatVersion: SimHttpApiPayloadFormatVersion,
  ): boolean {
    const enabled = this.input.EnableSimpleResponses ?? false;

    if (enabled && payloadFormatVersion === "1.0") {
      throw new SimApiGatewayV2BadRequest(
        "CreateAuthorizer EnableSimpleResponses is set on an authorizer " +
          "taking payload format 1.0, which answers with an IAM policy",
      );
    }

    return enabled;
  }

  /**
   * How long this authorizer's decisions are held for.
   *
   * Zero, and saying nothing, both mean no caching, which is what AWS defaults
   * an authorizer to. AWS accepts a whole number of seconds up to an hour, so
   * anything else is refused here rather than held for a period no deployed
   * authorizer could be configured with. That includes `NaN`, which no
   * comparison refuses and which would otherwise hold a decision for ever.
   */
  private resultTtlSeconds(): number {
    const ttl = this.input.AuthorizerResultTtlInSeconds ?? 0;

    if (
      !Number.isSafeInteger(ttl) ||
      ttl < 0 ||
      ttl > maximumResultTtlSeconds
    ) {
      throw new SimApiGatewayV2BadRequest(
        `CreateAuthorizer AuthorizerResultTtlInSeconds is ${String(ttl)}: AWS ` +
          `holds an authorizer's decision for a whole number of seconds ` +
          `between 0 and ${String(maximumResultTtlSeconds)}`,
      );
    }

    if (ttl > 0 && (this.input.IdentitySource ?? []).length === 0) {
      throw new SimApiGatewayV2BadRequest(
        "CreateAuthorizer AuthorizerResultTtlInSeconds is set on an " +
          "authorizer with no IdentitySource: a cached decision is keyed on " +
          "the identity source values, so AWS has nothing to key it on",
      );
    }

    return ttl;
  }

  /**
   * The identity sources every request has to carry before the function is
   * invoked at all. An authorizer with none is invoked for every request.
   */
  private identitySources(): SimHttpApiIdentitySources {
    return new SimHttpApiIdentitySources(
      (this.input.IdentitySource ?? []).map((source) =>
        this.identitySourceParser.parse(source),
      ),
    );
  }
}
