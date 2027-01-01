import type { SimAws } from "../../aws/sim-aws.js";
import type { SimElbV2 } from "../sim-elbv2.js";
import { SimElbV2ErrorResponse } from "./sim-elbv2-error-response.js";
import { SimElbV2ForwardTarget } from "./sim-elbv2-forward-target.js";
import type { SimElbV2Router } from "./sim-elbv2-router.js";
import type { SimElbV2MatchedAction } from "./sim-elbv2-rule-evaluation.js";
import type { SimElbV2TargetInvocationInput } from "./sim-elbv2-target-invocation.js";
import { SimElbV2TargetInvocations } from "./sim-elbv2-target-invocations.js";

interface SimElbV2ForwardInput extends Omit<
  SimElbV2TargetInvocationInput,
  "targetGroup"
> {
  readonly matched: SimElbV2MatchedAction;
  readonly elbV2: SimElbV2;
}

/**
 * A response carrying more cookies, which is a copy because a response a
 * container answered with can have headers nothing may change.
 */
function withCookies(response: Response, cookies: readonly string[]): Response {
  if (cookies.length === 0) {
    return response;
  }

  const answered = new Response(response.body, response);

  for (const cookie of cookies) {
    answered.headers.append("set-cookie", cookie);
  }

  return answered;
}

/**
 * Carries out a `forward` action, from choosing a target group to the cookies
 * on the response.
 */
export class SimElbV2ForwardPerformer {
  private readonly target: SimElbV2ForwardTarget;
  private readonly invocations: SimElbV2TargetInvocations;
  private readonly errorResponse = new SimElbV2ErrorResponse();

  constructor(router: SimElbV2Router) {
    // Everything here is taken from the router's simulation, so that the
    // timestamps and draws belong to the simulation the request is routed in.
    const simAws: SimAws = router.simAws;

    this.target = new SimElbV2ForwardTarget({
      random: simAws.random,
      clock: simAws,
    });
    this.invocations = new SimElbV2TargetInvocations({ router, clock: simAws });
  }

  /**
   * Forward one request with one matched action.
   *
   * The rule's transforms apply once it has claimed the request, so a target
   * sees the rewritten request and the target group cookie is read from the
   * one the client sent.
   */
  async forward(input: SimElbV2ForwardInput): Promise<Response> {
    const { matched, elbV2, listener, sourceIp } = input;
    const request = matched.transforms.apply(input.request);

    if (request === undefined) {
      return this.errorResponse.internalServerError();
    }

    const chosen = this.target.resolve(matched, request, elbV2);

    if (chosen === undefined) {
      return this.errorResponse.serviceUnavailable();
    }

    const { targetGroup, cookies } = chosen;

    return withCookies(
      await this.invocations.invoke({
        listener,
        targetGroup,
        request,
        sourceIp,
      }),
      cookies,
    );
  }
}
