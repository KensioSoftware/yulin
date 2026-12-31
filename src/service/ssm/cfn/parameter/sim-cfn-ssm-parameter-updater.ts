import { assertDefined } from "../../../../util/type-guard/defined.js";
import {
  type SimCfnResourceCallerOptions,
  simCfnResourceCallerOptions,
} from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCloudFormationResourceInPlaceUpdateContext } from "../../../cloudformation/resource/sim-cfn-resource.type.js";
import type { SimSsmParameter } from "../../parameter/sim-ssm-parameter.js";
import type { SimSsm } from "../../sim-ssm.js";
import { simCfnSsmParameterWritten } from "./sim-cfn-ssm-parameter-change.js";
import { SimCfnSsmParameterProperties } from "./sim-cfn-ssm-parameter-properties.js";

interface SimCfnSsmParameterUpdaterProperties {
  readonly ssm: SimSsm;
}

/**
 * Applies a changed AWS::SSM::Parameter Resource to the deployed parameter.
 *
 * Every property but `Name` is applied with no interruption, as a PutParameter
 * that overwrites. The parameter keeps its version history and its labels.
 */
export class SimCfnSsmParameterUpdater {
  private readonly ssm: SimSsm;

  constructor(properties: SimCfnSsmParameterUpdaterProperties) {
    this.ssm = properties.ssm;
  }

  /**
   * Apply the new Resource definition to the deployed parameter.
   *
   * A Stack rolling back leaves alone the Resource whose update failed, and
   * the parameter has to be as it was. The value is written last for that
   * reason. A version cannot be taken back, and the tags can.
   */
  async update(
    current: SimCfnResource,
    updated: SimCfnResource,
    context: SimCloudFormationResourceInPlaceUpdateContext,
  ): Promise<SimSsmParameter> {
    const parameter = current.simResource as SimSsmParameter | undefined;
    assertDefined(
      parameter,
      `sim SSM Parameter for CloudFormation Resource ${current.logicalId}`,
    );

    const name = parameter.name.value;
    const options = simCfnResourceCallerOptions(context.caller);
    const properties = new SimCfnSsmParameterProperties({
      resource: updated,
      properties: context.updatedResolvedProperties,
    });

    const tags = properties.tags() ?? [];
    const deployedTags = parameter.tags.record();

    try {
      await this.retag(parameter, tags, options);

      if (
        simCfnSsmParameterWritten(
          context.currentResolvedProperties,
          context.updatedResolvedProperties,
        )
      ) {
        await this.ssm.putParameter(
          { input: { ...properties.written(), Name: name, Overwrite: true } },
          options,
        );
      }
    } catch (error) {
      parameter.tags.remove(Object.keys(parameter.tags.record()));
      parameter.tags.apply(deployedTags);

      throw error;
    }

    return parameter;
  }

  /**
   * Leave the parameter with the tags the new template names.
   */
  private async retag(
    parameter: SimSsmParameter,
    tags: readonly { Key: string; Value: string }[],
    options: SimCfnResourceCallerOptions | undefined,
  ): Promise<void> {
    const resource = {
      ResourceType: "Parameter",
      ResourceId: parameter.name.value,
    };
    const held = parameter.tags.record();
    const removed = Object.keys(held).filter((key) =>
      tags.every((tag) => tag.Key !== key),
    );
    const changed = tags.filter((tag) => held[tag.Key] !== tag.Value);

    if (changed.length > 0) {
      await this.ssm.addTagsToResource(
        { input: { ...resource, Tags: changed } },
        options,
      );
    }

    if (removed.length > 0) {
      await this.ssm.removeTagsFromResource(
        { input: { ...resource, TagKeys: removed } },
        options,
      );
    }
  }
}
