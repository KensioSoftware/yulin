import type { SimCfnServiceResourceFactory } from "../../cloudformation/resource/factory/sim-cfn-resource-factory.type.js";
import type {
  SimCfnResource,
  SimCloudFormationResourceCreateContext,
  SimCloudFormationResourceDeleteContext,
} from "../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import {
  simCfnResourceCallerOptions,
  type SimCfnResourceCallerOptions,
} from "../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimLogsAuthorizer } from "../command/authorize/sim-logs-authorizer.js";
import type { SimLogs } from "../sim-logs.js";
import { SimCfnDeliveryAuthorization } from "./delivery/sim-cfn-delivery-authorization.js";
import { SimCfnDeliveryCreator } from "./delivery/sim-cfn-delivery-creator.js";
import { SimCfnDeliveryDestinationCreator } from "./delivery/sim-cfn-delivery-destination-creator.js";
import { SimCfnDeliverySourceCreator } from "./delivery/sim-cfn-delivery-source-creator.js";
import { SimCfnLogGroupCreator } from "./group/sim-cfn-log-group-creator.js";
import { SimCfnMetricFilterCreator } from "./metric/sim-cfn-metric-filter-creator.js";
import { SimCfnSubscriptionFilterCreator } from "./subscription/sim-cfn-subscription-filter-creator.js";
import { SimLogsCfnResourceDeleter } from "./sim-logs-cfn-resource-deleter.js";
import { unsupportedSimLogsResourceType } from "./sim-logs-cfn-unsupported-resource.js";

interface SimLogsCfnResourceFactoryProperties {
  readonly logs: SimLogs;
  readonly authorizer: SimLogsAuthorizer;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * What creates one CloudWatch Logs Resource type.
 */
interface SimLogsCfnResourceCreator {
  create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<object>;
}

/**
 * CloudFormation Resource factory for simulated CloudWatch Logs resources.
 *
 * Log groups and the three delivery Resource types. Delivery is the whole of
 * CloudFront standard logging v2 in a template. A distribution carries no
 * logging property of its own, and a stack that turns logging on is made of
 * those three Resources and nothing else.
 *
 * Metric filters and subscription filters are created here too. A metric filter
 * publishes into the simulated CloudWatch of the log group's own Account and
 * Region, and a subscription filter delivers to a function or stream there.
 */
export class SimLogsCfnResourceFactory implements SimCfnServiceResourceFactory {
  readonly #creatorsByType: ReadonlyMap<string, SimLogsCfnResourceCreator>;
  readonly #deleter: SimLogsCfnResourceDeleter;

  constructor(properties: SimLogsCfnResourceFactoryProperties) {
    const delivery = {
      logs: properties.logs,
      authorization: new SimCfnDeliveryAuthorization(properties),
    };

    const creators = {
      logGroups: new SimCfnLogGroupCreator(properties),
      metricFilters: new SimCfnMetricFilterCreator(properties),
      subscriptionFilters: new SimCfnSubscriptionFilterCreator(properties),
      deliverySources: new SimCfnDeliverySourceCreator(delivery),
      deliveryDestinations: new SimCfnDeliveryDestinationCreator(delivery),
      deliveries: new SimCfnDeliveryCreator(delivery),
    };

    this.#creatorsByType = new Map<string, SimLogsCfnResourceCreator>([
      ["LogGroup", creators.logGroups],
      ["MetricFilter", creators.metricFilters],
      ["SubscriptionFilter", creators.subscriptionFilters],
      ["DeliverySource", creators.deliverySources],
      ["DeliveryDestination", creators.deliveryDestinations],
      ["Delivery", creators.deliveries],
    ]);
    this.#deleter = new SimLogsCfnResourceDeleter(creators);
  }

  /**
   * Create a simulated CloudWatch Logs resource from a CloudFormation
   * Resource.
   */
  async create(
    resourceTypeName: string,
    resource: SimCfnResource,
    context: SimCloudFormationResourceCreateContext,
  ): Promise<object | undefined> {
    const values = context.resolvedProperties ?? resource.properties;
    const options = simCfnResourceCallerOptions(context.caller);

    const creator = this.#creatorsByType.get(resourceTypeName);

    if (creator === undefined) {
      throw unsupportedSimLogsResourceType(resourceTypeName, "");
    }

    return await creator.create(resource, values, options);
  }

  /**
   * Delete a simulated CloudWatch Logs resource created from a CloudFormation
   * Resource.
   */
  async delete(
    resourceTypeName: string,
    resource: SimCfnResource,
    context: SimCloudFormationResourceDeleteContext,
  ): Promise<void> {
    await this.#deleter.delete(
      resourceTypeName,
      resource,
      simCfnResourceCallerOptions(context.caller),
    );
  }
}
