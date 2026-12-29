import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimLogs } from "../../sim-logs.js";
import type { SimLogsSubscriptionFilter } from "../../subscription/sim-logs-subscription-filter.js";
import { skippedSimLogsResourceError } from "../sim-logs-cfn-unsupported-resource.js";
import { ignoreSubscriptionFilterProperties } from "./sim-cfn-subscription-filter-ignored-properties.js";
import { SimCfnSubscriptionFilterProperties } from "./sim-cfn-subscription-filter-properties.js";

interface SimCfnSubscriptionFilterCreatorProperties {
  readonly logs: SimLogs;
}

/**
 * Creates simulated subscription filters from AWS::Logs::SubscriptionFilter
 * Resources.
 *
 * The command is the one an SDK caller would have used. A deployment fails here
 * when its principal may not call `logs:PutSubscriptionFilter`, and when the
 * destination does not admit CloudWatch Logs.
 */
export class SimCfnSubscriptionFilterCreator {
  readonly #logs: SimLogs;

  constructor(properties: SimCfnSubscriptionFilterCreatorProperties) {
    this.#logs = properties.logs;
  }

  /**
   * Create a subscription filter from its Resource.
   */
  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimLogsSubscriptionFilter> {
    const input = new SimCfnSubscriptionFilterProperties({
      resource,
      properties,
    }).commandInput();

    try {
      await this.#logs.putSubscriptionFilter({ input }, options);
    } catch (error) {
      throw skippedSimLogsResourceError(resource.logicalId, error);
    }

    ignoreSubscriptionFilterProperties(properties, resource);

    const filter = this.#logs
      .findLogGroup(input.logGroupName)
      ?.subscriptionFilters.find(input.filterName);

    assertDefined(
      filter,
      `sim subscription filter ${input.filterName} after CloudFormation creation`,
    );

    return filter;
  }

  /**
   * Delete a subscription filter created from its Resource.
   */
  async delete(
    filter: SimLogsSubscriptionFilter,
    options?: SimCfnResourceCallerOptions,
  ): Promise<void> {
    const { logGroupName, filterName } = filter;

    await this.#logs.deleteSubscriptionFilter(
      { input: { logGroupName, filterName } },
      options,
    );
  }
}
