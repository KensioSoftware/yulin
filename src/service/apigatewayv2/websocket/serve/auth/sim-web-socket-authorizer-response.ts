import { jsonStringify } from "../../../../../util/type-guard/json.js";
import { isRecord } from "../../../../../util/type-guard/record.js";
import { simAwsSourceIpCondition } from "../../../../iam/request/sim-aws-source-ip-condition.js";
import { SimIamPolicyDocumentValidator } from "../../../../iam/validate/sim-iam-policy-document-validator.js";
import { SimHttpApiAuthorizerPolicy } from "../../../serve/auth/sim-http-api-authorizer-policy.js";
import { simExecuteApiInvokeAction } from "../../../serve/auth/sim-http-api-iam-route-authorizer.js";
import {
  type SimWebSocketAuthorization,
  simWebSocketAuthorizationRefusal,
} from "./sim-web-socket-authorization.js";

const policyValidator: SimIamPolicyDocumentValidator =
  new SimIamPolicyDocumentValidator();

/**
 * The message of a 401, and what an authorizer's function fails with to ask
 * for one.
 */
export const simWebSocketUnauthorizedMessage = "Unauthorized";

/**
 * The refusal of a client whose authorizer could not answer. AWS was measured
 * to send an empty message with it.
 *
 * https://github.com/ministackorg/ministack/pull/1929
 */
export const simWebSocketAuthorizerFailure = simWebSocketAuthorizationRefusal(
  500,
  "",
);

/**
 * Reads what a WebSocket API's Lambda authorizer answered.
 *
 * It has to be a `principalId`, an IAM `policyDocument` and maybe a `context`
 * of strings, numbers and booleans. Any other answer refuses the client.
 */
export class SimWebSocketAuthorizerResponse {
  readonly #routeArn: string;
  readonly #sourceIp: string;

  constructor(properties: {
    /** The route the policy has to allow `execute-api:Invoke` on. */
    readonly routeArn: string;
    readonly sourceIp: string;
  }) {
    this.#routeArn = properties.routeArn;
    this.#sourceIp = properties.sourceIp;
  }

  /**
   * Read what the function returned. Throws for a policy IAM cannot read.
   */
  read(result: unknown): SimWebSocketAuthorization {
    if (!isRecord(result)) {
      return simWebSocketAuthorizerFailure;
    }

    if (result["errorMessage"] === simWebSocketUnauthorizedMessage) {
      return this.#unauthorized();
    }

    const { principalId, policyDocument } = result;
    const context = authorizerContext(result["context"]);

    if (
      context === undefined ||
      typeof principalId !== "string" ||
      !isRecord(policyDocument)
    ) {
      return simWebSocketAuthorizerFailure;
    }

    // Evaluation passes over a statement with no Resource, which would drop
    // a Deny. Validating first refuses the whole document.
    policyValidator.validateRequired(jsonStringify(policyDocument));

    const decision = new SimHttpApiAuthorizerPolicy(policyDocument).decide(
      this.#routeArn,
      simAwsSourceIpCondition(this.#sourceIp),
    );

    if (decision.isDenied) {
      return simWebSocketAuthorizationRefusal(
        403,
        `User is not authorized to access this resource ${
          decision.isExplicitDeny
            ? "with an explicit deny in an identity-based policy"
            : `because no identity-based policy allows the ` +
              `${simExecuteApiInvokeAction} action`
        }`,
      );
    }

    return {
      kind: "admitted",
      admission: { authorizer: { ...context, principalId } },
    };
  }

  /**
   * Read the error the function failed with, or the one a returned policy
   * could not be read for.
   *
   * AWS's sample authorizer answers a client it does not know with
   * `callback("Unauthorized")`, which is a 401.
   */
  failed(error: unknown): SimWebSocketAuthorization {
    return error instanceof Error &&
      error.message === simWebSocketUnauthorizedMessage
      ? this.#unauthorized()
      : simWebSocketAuthorizerFailure;
  }

  #unauthorized(): SimWebSocketAuthorization {
    return simWebSocketAuthorizationRefusal(
      401,
      simWebSocketUnauthorizedMessage,
    );
  }
}

/**
 * The `context` a function returned, with its values as strings, or undefined
 * for one API Gateway does not take. AWS documents string, number and boolean
 * values.
 */
function authorizerContext(
  context: unknown,
): Record<string, string> | undefined {
  if (context === undefined || context === null) {
    return {};
  }

  if (!isRecord(context)) {
    return undefined;
  }

  // An undefined member is one JSON would have left out.
  const members = Object.entries(context).filter(
    ([, value]) => value !== undefined,
  );

  return members.every(([, value]) =>
    ["string", "number", "boolean"].includes(typeof value),
  )
    ? Object.fromEntries(members.map(([name, value]) => [name, String(value)]))
    : undefined;
}
