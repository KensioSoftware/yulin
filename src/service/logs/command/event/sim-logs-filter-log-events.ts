import { simLogsSearchOrder } from "./sim-logs-search-order.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { requiredSimLogsIdentifiedGroupName } from "../sim-logs-identified-group.js";
import { SimLogsFilterPattern } from "../../event/sim-logs-filter-pattern.js";
import type { SimLogsLogGroupStore } from "../../group/sim-logs-log-group-store.js";
import type { SimLogsAuthorizer } from "../authorize/sim-logs-authorizer.js";
import { SimLogsPage } from "../sim-logs-page.js";
import type { SimLogsRequestOptions } from "../sim-logs-request-options.js";
import {
  filteredSimLogsEvents,
  searchedSimLogsStreams,
} from "./sim-logs-searched-events.js";
import type {
  SimFilterLogEventsCommand,
  SimFilterLogEventsCommandOutput,
} from "./event.command.js";

const maximumLimit = 10_000;

interface SimLogsFilterLogEventsProperties {
  readonly groups: SimLogsLogGroupStore;
  readonly authorizer: SimLogsAuthorizer;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The command that searches a log group's events across its streams.
 *
 * This is the one a test reaches for: it names the group rather than a stream,
 * so an assertion about what a function logged does not have to know which
 * execution environment wrote it.
 */
export class SimLogsFilterLogEvents {
  readonly #groups: SimLogsLogGroupStore;
  readonly #authorizer: SimLogsAuthorizer;
  readonly #scope: SimAwsAccountRegionScope;

  constructor(properties: SimLogsFilterLogEventsProperties) {
    this.#groups = properties.groups;
    this.#authorizer = properties.authorizer;
    this.#scope = properties.accountRegionScope;
  }

  /**
   * Search a log group's events, oldest first unless the request asks for the
   * newest.
   */
  handle(
    command: SimFilterLogEventsCommand,
    options?: SimLogsRequestOptions,
  ): SimFilterLogEventsCommandOutput {
    const input = command.input;
    const logGroupName = requiredSimLogsIdentifiedGroupName(input, this.#scope);

    this.#authorizer.authorizeLogGroup(
      "logs:FilterLogEvents",
      logGroupName,
      options?.caller,
    );

    const pattern = new SimLogsFilterPattern(input.filterPattern);
    const group = this.#groups.require(logGroupName);
    const matched = searchedSimLogsStreams(group, input)
      .flatMap((stream) => filteredSimLogsEvents(stream, input, pattern))
      .toSorted(simLogsSearchOrder(input));

    const page = new SimLogsPage({
      listed: matched,
      limit: input.limit,
      nextToken: input.nextToken,
      maximumLimit,
    });

    return {
      $metadata: {},
      events: page.items,
      searchedLogStreams: [],
      nextToken: page.nextToken,
    };
  }
}
