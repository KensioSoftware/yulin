import type { SimLogsSubscriptionFilter } from "../../../../logs/subscription/sim-logs-subscription-filter.js";
import type { SimCfnTemplateValue } from "../../../template/value/sim-cfn-template-value.js";
import type { SimCfnResourceValueAdapter } from "../sim-cfn-resource-value-adapter.js";

interface SimLogsSubscriptionFilterCfnProperties {
  readonly filter: SimLogsSubscriptionFilter;
}

/**
 * CloudFormation-facing values for a simulated CloudWatch Logs subscription
 * filter.
 */
export class SimLogsSubscriptionFilterCfn implements SimCfnResourceValueAdapter {
  readonly #filter: SimLogsSubscriptionFilter;

  constructor(properties: SimLogsSubscriptionFilterCfnProperties) {
    this.#filter = properties.filter;
  }

  /**
   * AWS::Logs::SubscriptionFilter Ref returns the filter name.
   */
  refValue(): SimCfnTemplateValue {
    return this.#filter.filterName;
  }

  /**
   * AWS::Logs::SubscriptionFilter attributes, of which real CloudFormation
   * returns none.
   */
  attributeValue(attributeName: string): SimCfnTemplateValue {
    throw new Error(
      `Unsupported AWS::Logs::SubscriptionFilter attribute ${attributeName}`,
    );
  }
}
