import { simAwsRequestHostname } from "../../../../../serve/http/url/sim-aws-request-hostname.js";
import type { SimElbV2RuleTransformInput } from "../../../command/rule/rule-transform.command.js";
import { SimElbV2ValidationError } from "../../../error/sim-elbv2.error.js";
import { SimElbV2Rewrite } from "./sim-elbv2-rewrite.js";

const hostHeaderRewrite = "host-header-rewrite";
const urlRewrite = "url-rewrite";

/**
 * A host name a rewritten Host header can carry.
 */
const hostName = /^[\w.-]+$/u;

/**
 * Read the one transform of a type, where a rule has one.
 */
function only(
  transforms: readonly SimElbV2RuleTransformInput[],
  type: string,
): SimElbV2RuleTransformInput | undefined {
  const [transform, ...others] = transforms.filter(
    (candidate) => candidate.Type === type,
  );

  if (others.length > 0) {
    throw new SimElbV2ValidationError(
      `A rule can only have one '${type}' transform`,
    );
  }

  return transform;
}

/**
 * The transforms on one rule, which rewrite a request the rule has claimed
 * before it goes to a target.
 *
 * They play no part in which rule claims a request. The conditions are
 * evaluated against what the client sent.
 */
export class SimElbV2RuleTransforms {
  private readonly input: readonly SimElbV2RuleTransformInput[];
  private readonly host: SimElbV2Rewrite | undefined;
  private readonly url: SimElbV2Rewrite | undefined;

  constructor(transforms: readonly SimElbV2RuleTransformInput[] = []) {
    const unknown = transforms.find(
      ({ Type: type }) => type !== hostHeaderRewrite && type !== urlRewrite,
    );

    if (unknown !== undefined) {
      throw new SimElbV2ValidationError(
        `'${unknown.Type ?? ""}' is not a rule transform type. The types are ` +
          `${hostHeaderRewrite} and ${urlRewrite}.`,
      );
    }

    const host = only(transforms, hostHeaderRewrite);
    const url = only(transforms, urlRewrite);

    this.input = structuredClone(transforms);
    // A host name has no case, and a path does.
    this.host =
      host &&
      SimElbV2Rewrite.read(
        host.HostHeaderRewriteConfig?.Rewrites,
        hostHeaderRewrite,
        "i",
      );
    this.url =
      url &&
      SimElbV2Rewrite.read(url.UrlRewriteConfig?.Rewrites, urlRewrite, "");
  }

  /**
   * The request a target is sent, or nothing when a rewrite leaves something
   * that is not a host name or a path.
   */
  apply(request: Request): Request | undefined {
    if (this.input.length === 0) {
      return request;
    }

    const asked = new URL(request.url);
    const host = simAwsRequestHostname(request);
    const target = asked.pathname + asked.search;
    const rewrittenHost = this.host?.apply(host) ?? host;
    const rewrittenTarget = this.url?.apply(target) ?? target;

    if (!hostName.test(rewrittenHost) || !rewrittenTarget.startsWith("/")) {
      return undefined;
    }

    const transformed = new Request(asked.origin + rewrittenTarget, request);

    transformed.headers.set("host", rewrittenHost);

    return transformed;
  }

  /**
   * Report these transforms in the shape the SDK reads them back in.
   *
   * It is a copy. A caller changing what it was given leaves the rule as it is.
   */
  view(): readonly SimElbV2RuleTransformInput[] {
    return structuredClone(this.input);
  }
}
