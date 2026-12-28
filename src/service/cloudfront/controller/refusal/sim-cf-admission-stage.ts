import type { SimCloudFrontBehavior } from "../../behaviour/sim-cloud-front-behavior.js";
import type { SimCloudFrontBehaviorResolver } from "../../resolver/sim-cloud-front-behavior-resolver.js";
import type { SimCfCustomErrorResponder } from "../error/sim-cf-custom-error-responder.js";
import { simCfDefaultRootObjectRequest } from "../root-object/sim-cf-default-root-object-request.js";
import type { SimCfReceivedRequest } from "../sim-cf-received-request.js";
import type { SimCfWebAclGuard } from "../web-acl/sim-cf-web-acl-guard.js";
import { simCfMethodRefusal } from "./sim-cf-request-refusal.js";

/**
 * A request CloudFront took on, and the Behavior that serves it.
 */
interface SimCfAdmittedRequest {
  readonly request: Request;
  readonly behaviour: SimCloudFrontBehavior;
}

/**
 * Decides whether a Distribution takes a request on.
 *
 * CloudFront asks WAF before any content handling. A blocked request is
 * answered without a Behavior, an edge function or the Origin seeing it. The
 * Behavior is resolved next, and refuses a method it does not allow.
 */
export class SimCfAdmissionStage {
  constructor(
    private readonly webAclGuard: SimCfWebAclGuard,
    private readonly behaviourResolver: SimCloudFrontBehaviorResolver,
    private readonly customErrorResponder: SimCfCustomErrorResponder,
  ) {}

  /**
   * Take a request on, or answer it with CloudFront's refusal.
   *
   * Both 403s go through the Distribution's custom error responses, unless a
   * web ACL's block action named a response of its own.
   */
  async admit(
    received: SimCfReceivedRequest,
  ): Promise<SimCfAdmittedRequest | Response> {
    const { distribution } = received;
    const inspected = await this.webAclGuard.apply(
      received.request,
      distribution,
      received.viewer.ip,
    );

    if (inspected instanceof Response) {
      return inspected;
    }

    const request = simCfDefaultRootObjectRequest(inspected, distribution);
    const behaviour = this.behaviourResolver.resolve(request, distribution);
    const refused = simCfMethodRefusal(request, behaviour);

    return refused === undefined
      ? { request, behaviour }
      : await this.customErrorResponder.apply(request, distribution, refused);
  }
}
