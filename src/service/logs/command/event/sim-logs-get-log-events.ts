import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { requiredSimLogsIdentifiedGroupName } from "../sim-logs-identified-group.js";
import { simLogsEventsInWindow } from "../../event/sim-logs-event-window.js";
import type { SimLogsLogGroupStore } from "../../group/sim-logs-log-group-store.js";
import { requiredSimLogsLogStreamName } from "../../stream/sim-logs-log-stream-name.js";
import type { SimLogsAuthorizer } from "../authorize/sim-logs-authorizer.js";
import type { SimLogsRequestOptions } from "../sim-logs-request-options.js";
import { requiredSimLogsLimit } from "../sim-logs-limit.js";
import { SimLogsEventCursor } from "./sim-logs-event-cursor.js";
import type {
  SimGetLogEventsCommand,
  SimGetLogEventsCommandOutput,
} from "./event.command.js";

const maximumLimit = 10_000;

interface SimLogsGetLogEventsProperties {
  readonly groups: SimLogsLogGroupStore;
  readonly authorizer: SimLogsAuthorizer;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The command that reads the events of one log stream.
 */
export class SimLogsGetLogEvents {
  readonly #groups: SimLogsLogGroupStore;
  readonly #authorizer: SimLogsAuthorizer;
  readonly #scope: SimAwsAccountRegionScope;

  constructor(properties: SimLogsGetLogEventsProperties) {
    this.#groups = properties.groups;
    this.#authorizer = properties.authorizer;
    this.#scope = properties.accountRegionScope;
  }

  /**
   * Read one stream's events, oldest first.
   */
  handle(
    command: SimGetLogEventsCommand,
    options?: SimLogsRequestOptions,
  ): SimGetLogEventsCommandOutput {
    const input = command.input;
    const logGroupName = requiredSimLogsIdentifiedGroupName(input, this.#scope);
    const logStreamName = requiredSimLogsLogStreamName(input.logStreamName);

    this.#authorizer.authorizeLogGroup(
      "logs:GetLogEvents",
      logGroupName,
      options?.caller,
    );

    const stream = this.#groups
      .require(logGroupName)
      .requireStream(logStreamName);

    const events = simLogsEventsInWindow(stream.events, input);
    const cursor = new SimLogsEventCursor({
      eventCount: events.length,
      limit: requiredSimLogsLimit(input.limit, maximumLimit),
      startFromHead: input.startFromHead ?? false,
      nextToken: input.nextToken,
    });

    return {
      $metadata: {},
      events: events
        .slice(cursor.startIndex, cursor.endIndex)
        .map(({ timestamp, ingestionTime, message }) => ({
          timestamp,
          ingestionTime,
          message,
        })),
      nextForwardToken: cursor.nextForwardToken,
      nextBackwardToken: cursor.nextBackwardToken,
    };
  }
}
