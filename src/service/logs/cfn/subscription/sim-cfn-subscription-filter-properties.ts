import { SimCfnGeneratedResourceName } from "../../../cloudformation/resource/name/sim-cfn-generated-resource-name.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type {
  SimCfnTemplateValue,
  SimCfnTemplateValueRecord,
} from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import {
  metricFilterRequiredString,
  metricFilterString,
} from "../metric/sim-cfn-metric-filter-value.js";

const maximumNameLength = 512;

interface SimCfnSubscriptionFilterPropertiesProperties {
  readonly resource: SimCfnResource;
  readonly properties: SimCfnTemplateValueRecord;
}

/**
 * The PutSubscriptionFilter input a Resource asks for.
 */
export interface SimCfnSubscriptionFilterInput {
  readonly logGroupName: string;
  readonly filterName: string;
  readonly filterPattern: string;
  readonly destinationArn: string;
  readonly roleArn: string | undefined;
  readonly distribution: string | undefined;
}

/**
 * Reads AWS::Logs::SubscriptionFilter CloudFormation properties.
 */
export class SimCfnSubscriptionFilterProperties {
  readonly #resource: SimCfnResource;
  readonly #properties: SimCfnTemplateValueRecord;

  constructor(properties: SimCfnSubscriptionFilterPropertiesProperties) {
    this.#resource = properties.resource;
    this.#properties = properties.properties;
  }

  /**
   * The input of the command that puts the filter.
   *
   * An unnamed filter is named after the stack and the logical ID, as real
   * CloudFormation names one. CDK's `SubscriptionFilter` construct leaves the
   * property off unless a name is given.
   */
  commandInput(): SimCfnSubscriptionFilterInput {
    return {
      logGroupName: this.required(
        "LogGroupName",
        this.#properties["LogGroupName"],
      ),
      filterName:
        this.optional("FilterName", this.#properties["FilterName"]) ??
        this.generatedName(),
      filterPattern: this.required(
        "FilterPattern",
        this.#properties["FilterPattern"],
      ),
      destinationArn: this.required(
        "DestinationArn",
        this.#properties["DestinationArn"],
      ),
      roleArn: this.optional("RoleArn", this.#properties["RoleArn"]),
      distribution: this.optional(
        "Distribution",
        this.#properties["Distribution"],
      ),
    };
  }

  private generatedName(): string {
    const { stackName, logicalId } = this.#resource;

    return new SimCfnGeneratedResourceName({
      stackName,
      logicalId,
      maximumLength: maximumNameLength,
    }).value;
  }

  private required(
    name: string,
    value: SimCfnTemplateValue | undefined,
  ): string {
    return metricFilterRequiredString(this.#resource.logicalId, value, name);
  }

  private optional(
    name: string,
    value: SimCfnTemplateValue | undefined,
  ): string | undefined {
    return metricFilterString(this.#resource.logicalId, value, name);
  }
}
