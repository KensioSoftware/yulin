import { SimSnsInvalidParameterException } from "../../error/sim-sns.error.js";
import {
  setSimSnsTopicPolicy,
  simSnsTopicPermissions,
} from "../../topic/sim-sns-topic-permissions.js";
import type { SimSnsRequestOptions } from "../sim-sns-request-options.js";
import type {
  SimSnsAddPermissionCommand,
  SimSnsAddPermissionCommandOutput,
  SimSnsRemovePermissionCommand,
  SimSnsRemovePermissionCommandOutput,
} from "./permission.command.js";
import {
  simSnsPermissionGrant,
  simSnsPermissionLabel,
} from "./sim-sns-permission-input.js";
import type { SimSnsTopicAccess } from "./sim-sns-topic-access.js";

/**
 * The commands that add one statement to a topic policy and take one away.
 *
 * Each writes the topic's `Policy` attribute, so what they grant is evaluated
 * and reported the same way as a policy set through `SetTopicAttributes`.
 */
export class SimSnsPermissionCommands {
  private readonly access: SimSnsTopicAccess;

  constructor(access: SimSnsTopicAccess) {
    this.access = access;
  }

  /**
   * Allow other Accounts some actions on a topic, under a label.
   */
  add(
    { input }: SimSnsAddPermissionCommand,
    options?: SimSnsRequestOptions,
  ): SimSnsAddPermissionCommandOutput {
    const topic = this.access.requireByArn(
      "sns:AddPermission",
      input.TopicArn,
      options,
    );
    const grant = simSnsPermissionGrant(topic.arn.value, input);
    const held = simSnsTopicPermissions(topic);

    if (held.has(grant.label)) {
      throw new SimSnsInvalidParameterException(
        `Invalid parameter: Label Reason: a statement labelled ${grant.label} ` +
          `already exists`,
      );
    }

    setSimSnsTopicPolicy(topic, held.with(grant));

    return { $metadata: {} };
  }

  /**
   * Take away the permission a label names.
   *
   * AWS documents no error for a label the policy does not carry, so removing
   * one changes nothing.
   */
  remove(
    { input }: SimSnsRemovePermissionCommand,
    options?: SimSnsRequestOptions,
  ): SimSnsRemovePermissionCommandOutput {
    const topic = this.access.requireByArn(
      "sns:RemovePermission",
      input.TopicArn,
      options,
    );
    const label = simSnsPermissionLabel(input.Label);
    const held = simSnsTopicPermissions(topic);

    if (held.has(label)) {
      setSimSnsTopicPolicy(topic, held.without(label));
    }

    return { $metadata: {} };
  }
}
