import { assertDefined } from "../../../util/type-guard/defined.js";
import type { SimClock } from "../../../util/clock/sim-clock.js";
import type { SimRandom } from "../../../util/random/sim-random.js";
import type { SimElbV2 } from "../sim-elbv2.js";
import type { SimElbV2TargetGroup } from "../target-group/sim-elbv2-target-group.js";
import type { SimElbV2MatchedAction } from "./sim-elbv2-rule-evaluation.js";
import { SimElbV2StickyTargetGroup } from "./sim-elbv2-sticky-target-group.js";

interface SimElbV2ForwardTargetProperties {
  /** Decides which of several weighted target groups takes a request. */
  readonly random: SimRandom;
  /** Clock deciding whether a client is still kept on a target group. */
  readonly clock: SimClock;
}

/**
 * The target group one request goes to, and the cookies keeping its client
 * there.
 */
interface SimElbV2ChosenTargetGroup {
  readonly targetGroup: SimElbV2TargetGroup;
  readonly cookies: readonly string[];
}

/**
 * Works out which target group a `forward` action sends a request to.
 *
 * Several target groups share requests by weight. With target group stickiness
 * on, a client sending back the cookie it was given goes to the group that
 * cookie names, and the weights decide only for a client without one.
 *
 * What a target group holds plays no part. A request sent to an empty group is
 * answered for that group, since ELB does not fail over to another one.
 */
export class SimElbV2ForwardTarget {
  private readonly random: SimRandom;
  private readonly sticky: SimElbV2StickyTargetGroup;

  constructor(properties: SimElbV2ForwardTargetProperties) {
    this.random = properties.random;
    this.sticky = new SimElbV2StickyTargetGroup(properties.clock);
  }

  /**
   * The target group a matched forward action sends a request to, or nothing
   * when every group it names has a weight of zero.
   */
  resolve(
    matched: SimElbV2MatchedAction,
    request: Request,
    elbV2: SimElbV2,
  ): SimElbV2ChosenTargetGroup | undefined {
    const { action, source } = matched;
    const { forward } = action;

    // The caller performs the other two action types itself.
    assertDefined(forward, `${source} does not forward`);

    const held = this.sticky.read(request, forward);
    const arn = held ?? forward.choose(this.random.next());

    if (arn === undefined) {
      return undefined;
    }

    const targetGroup = elbV2.findTargetGroupByArn(arn);

    // A forward action names a target group that exists when it is written,
    // and one anything forwards to cannot be deleted.
    assertDefined(
      targetGroup,
      `${source} forwards to the target group ${arn}, which is not there`,
    );

    return {
      targetGroup,
      cookies: held === undefined ? this.sticky.cookies(arn, forward) : [],
    };
  }
}
