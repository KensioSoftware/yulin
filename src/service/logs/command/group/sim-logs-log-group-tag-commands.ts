import {
  type SimIamConditions,
  simIamRequestTagRecordConditions,
  simIamTagKeyConditions,
} from "../../../iam/tag/sim-iam-tag-conditions.js";
import type { SimLogsLogGroup } from "../../group/sim-logs-log-group.js";
import { requiredSimLogsLogGroupName } from "../../group/sim-logs-log-group-name.js";
import type { SimLogsLogGroupStore } from "../../group/sim-logs-log-group-store.js";
import type { SimLogsAuthorizer } from "../authorize/sim-logs-authorizer.js";
import type { SimLogsRequestOptions } from "../sim-logs-request-options.js";
import type {
  SimListTagsLogGroupCommand,
  SimListTagsLogGroupCommandOutput,
  SimTagLogGroupCommand,
  SimTagLogGroupCommandOutput,
  SimUntagLogGroupCommand,
  SimUntagLogGroupCommandOutput,
} from "./log-group-tag.command.js";

interface SimLogsLogGroupTagCommandsProperties {
  readonly groups: SimLogsLogGroupStore;
  readonly authorizer: SimLogsAuthorizer;
}

/**
 * The older tag commands, which name a log group by its name.
 *
 * AWS has deprecated the three in favour of the ones taking an ARN, and still
 * answers them. Both sets read and write the same tags. Each is an IAM action
 * of its own.
 */
export class SimLogsLogGroupTagCommands {
  readonly #groups: SimLogsLogGroupStore;
  readonly #authorizer: SimLogsAuthorizer;

  constructor(properties: SimLogsLogGroupTagCommandsProperties) {
    this.#groups = properties.groups;
    this.#authorizer = properties.authorizer;
  }

  /**
   * Add tags to a log group, replacing the value of any key it holds.
   */
  tagLogGroup(
    command: SimTagLogGroupCommand,
    options?: SimLogsRequestOptions,
  ): SimTagLogGroupCommandOutput {
    const tags = command.input.tags ?? {};

    this.#group(
      "logs:TagLogGroup",
      command.input.logGroupName,
      options,
      simIamRequestTagRecordConditions(tags),
    ).tags.apply(tags);

    return { $metadata: {} };
  }

  /**
   * Take the keys a request names off a log group.
   */
  untagLogGroup(
    command: SimUntagLogGroupCommand,
    options?: SimLogsRequestOptions,
  ): SimUntagLogGroupCommandOutput {
    const keys = command.input.tags ?? [];

    this.#group(
      "logs:UntagLogGroup",
      command.input.logGroupName,
      options,
      simIamTagKeyConditions(keys),
    ).tags.remove(keys);

    return { $metadata: {} };
  }

  /**
   * The tags a log group holds.
   */
  listTagsLogGroup(
    command: SimListTagsLogGroupCommand,
    options?: SimLogsRequestOptions,
  ): SimListTagsLogGroupCommandOutput {
    const group = this.#group(
      "logs:ListTagsLogGroup",
      command.input.logGroupName,
      options,
    );

    return { $metadata: {}, tags: group.tags.record() };
  }

  /**
   * The group a request names, once the caller is allowed the action on it.
   */
  #group(
    action: string,
    name: string | undefined,
    options: SimLogsRequestOptions | undefined,
    conditions?: SimIamConditions,
  ): SimLogsLogGroup {
    const logGroupName = requiredSimLogsLogGroupName(name);

    this.#authorizer.authorizeLogGroup(
      action,
      logGroupName,
      options?.caller,
      conditions,
    );

    return this.#groups.require(logGroupName);
  }
}
