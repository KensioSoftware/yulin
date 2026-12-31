import type { SimElbV2RuleConditionInput } from "../../../command/rule/rule-condition.command.js";
import { SimElbV2ValidationError } from "../../../error/sim-elbv2.error.js";
import { SimElbV2PatternListMatcher } from "./sim-elbv2-condition-matcher.js";
import { readSimElbV2ConditionPatterns } from "./sim-elbv2-condition-patterns.js";
import type { SimElbV2MatchableRequest } from "./sim-elbv2-matchable-request.js";

/**
 * A header field name as RFC 7230 has one, up to the 40 characters ELB takes.
 *
 * RFC 7230 allows `*` in a name. ELB takes it as part of the name too, and not
 * as a wildcard.
 */
const headerName = /^[\w!#$%&'*+.^`|~-]{1,40}$/u;

/**
 * Read the header an `http-header` condition is written on.
 */
function requireHeaderName(input: SimElbV2RuleConditionInput): string {
  const name = input.HttpHeaderConfig?.HttpHeaderName;

  if (name === undefined || !headerName.test(name)) {
    throw new SimElbV2ValidationError(
      `An 'http-header' condition requires an HttpHeaderName that is a ` +
        `header name of at most 40 characters`,
    );
  }

  if (name.toLowerCase() === "host") {
    throw new SimElbV2ValidationError(
      `An 'http-header' condition cannot be written on the Host header. ` +
        `Use a 'host-header' condition.`,
    );
  }

  return name;
}

/**
 * An `http-header` condition, matched against one request header.
 *
 * Neither the name nor the value is compared with regard to case. A request
 * without the header does not match, whatever the values are. It is the header
 * the client sent that is read, before the load balancer adds its own
 * forwarding headers.
 */
export class SimElbV2HttpHeaderMatcher extends SimElbV2PatternListMatcher {
  private readonly name: string;

  constructor(input: SimElbV2RuleConditionInput, field: string) {
    const name = requireHeaderName(input);

    super(
      readSimElbV2ConditionPatterns(input, field, {
        config: input.HttpHeaderConfig,
        caseSensitive: false,
      }),
    );
    this.name = name;
  }

  protected override subject(
    request: SimElbV2MatchableRequest,
  ): string | undefined {
    return request.headers.get(this.name) ?? undefined;
  }
}
