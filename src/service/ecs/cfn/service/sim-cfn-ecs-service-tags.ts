import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimEcsService } from "../../service/sim-ecs-service.js";
import type { SimEcs } from "../../sim-ecs.js";
import type { SimEcsTag } from "../../task-definition/sim-ecs-task-definition-parts.js";

/**
 * Brings the tags of a deployed service to the ones a template declares.
 *
 * They go through UntagResource and TagResource, so the caller needs to be
 * allowed both, and only the tags that differ are asked for.
 */
export class SimCfnEcsServiceTags {
  private readonly ecs: SimEcs;

  constructor(ecs: SimEcs) {
    this.ecs = ecs;
  }

  /**
   * Change a service's tags for as long as an update goes through.
   *
   * The tags are settled before the update, so the tasks a new deployment
   * starts have them. An update that is refused leaves the service with the
   * tags it had.
   */
  async changeAround(
    service: SimEcsService,
    wanted: readonly SimEcsTag[],
    update: () => Promise<void>,
    options?: SimCfnResourceCallerOptions,
  ): Promise<void> {
    const previous = service.tags.toOutput();

    try {
      await this.untag(service, wanted, options);
      await this.tag(service, wanted, options);
      await update();
    } catch (error) {
      service.tags.replace(previous);
      throw error;
    }
  }

  private async untag(
    service: SimEcsService,
    wanted: readonly SimEcsTag[],
    options: SimCfnResourceCallerOptions | undefined,
  ): Promise<void> {
    const keys = new Set(wanted.map((tag) => tag.key));
    const tagKeys = Object.keys(service.tags.toRecord()).filter(
      (key) => !keys.has(key),
    );

    if (tagKeys.length > 0) {
      await this.ecs.untagResource(
        { input: { resourceArn: service.serviceArn, tagKeys } },
        options,
      );
    }
  }

  private async tag(
    service: SimEcsService,
    wanted: readonly SimEcsTag[],
    options: SimCfnResourceCallerOptions | undefined,
  ): Promise<void> {
    const held = new Map(Object.entries(service.tags.toRecord()));
    const tags = wanted.filter(
      ({ key = "", value = "" }) => held.get(key) !== value,
    );

    if (tags.length > 0) {
      await this.ecs.tagResource(
        { input: { resourceArn: service.serviceArn, tags } },
        options,
      );
    }
  }
}
