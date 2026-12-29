import { SimPayload1IamCaller } from "../../../../../serve/payload-1/sim-payload-1-iam-caller.js";
import { SimIamCallerIdentifier } from "../../../../iam/error/sim-iam-caller-identifier.js";
import { simAwsSourceIpCondition } from "../../../../iam/request/sim-aws-source-ip-condition.js";
import { simExecuteApiInvokeAction } from "../../../serve/auth/sim-http-api-iam-route-authorizer.js";
import type { SimApiGatewayV2Router } from "../../../serve/sim-api-gateway-v2-router.js";
import {
  type SimWebSocketAuthorization,
  type SimWebSocketAuthorizationRequest,
  simWebSocketAuthorizationRefusal,
  simWebSocketRouteArn,
} from "./sim-web-socket-authorization.js";

/**
 * Decides whether a signed caller may have an `AWS_IAM` `$connect` route.
 *
 * The caller's own policies have to allow `execute-api:Invoke` on the route. A
 * WebSocket API has no resource policy, and a caller from another Account
 * needs an Allow on both sides. Such a caller is always refused.
 */
export class SimWebSocketIamAuthorizer {
  readonly #router: SimApiGatewayV2Router;
  readonly #callerIdentifier = new SimIamCallerIdentifier();

  constructor(properties: { readonly router: SimApiGatewayV2Router }) {
    this.#router = properties.router;
  }

  /**
   * Evaluate `execute-api:Invoke` for the caller of an upgrade request.
   *
   * The two messages are ones AWS was measured to answer with.
   *
   * https://github.com/ministackorg/ministack/pull/1975
   */
  authorize(
    request: SimWebSocketAuthorizationRequest,
  ): SimWebSocketAuthorization {
    const { connection, serviceRequest } = request;
    const routeArn = simWebSocketRouteArn(request);
    const { caller, sourceIp } = serviceRequest;

    if (caller.principal.kind === "anonymous") {
      return simWebSocketAuthorizationRefusal(
        403,
        "Missing Authentication Token",
      );
    }

    const decision = this.#router.iamFor(connection.api).authorize({
      action: simExecuteApiInvokeAction,
      resource: routeArn,
      caller: caller.toCaller(),
      conditionContext: simAwsSourceIpCondition(sourceIp),
    });

    const identity = new SimPayload1IamCaller(caller).identity();

    if (decision.isDenied) {
      const { accountId } = connection.api.accountRegionScope;
      const missing =
        identity.accountId === accountId ? "identity-based" : "resource-based";
      const reason =
        decision.denialReason ??
        (decision.isExplicitDeny === true
          ? "with an explicit deny in an identity-based policy"
          : `because no ${missing} policy allows the ` +
            `${simExecuteApiInvokeAction} action`);

      return simWebSocketAuthorizationRefusal(
        403,
        `User: ${this.#callerIdentifier.format(caller.principal)} is not ` +
          `authorized to perform: ${simExecuteApiInvokeAction} on resource: ` +
          `${maskedAccount(routeArn)} ${reason}`,
      );
    }

    return {
      kind: "admitted",
      admission: {
        identity: Object.fromEntries(
          Object.entries(identity).filter(
            (member): member is [string, string] => member[1] !== null,
          ),
        ),
      },
    };
  }
}

/**
 * An `execute-api` ARN with its Account id masked to the last four digits.
 */
function maskedAccount(arn: string): string {
  return arn.replace(
    /^(arn:[^:]+:execute-api:[^:]*:)\d{8}(\d{4}:)/u,
    "$1********$2",
  );
}
