import type { SimSesEventDestination } from "../../../../ses/configuration-set/event-destination/sim-ses-event-destination.js";
import type { SimCfnTemplateValue } from "../../../template/value/sim-cfn-template-value.js";
import type { SimCfnResourceValueAdapter } from "../sim-cfn-resource-value-adapter.js";

interface SimSesEventDestinationCfnProperties {
  readonly eventDestination: SimSesEventDestination;
}

/**
 * CloudFormation-facing values for a simulated SES event destination.
 *
 * Both a Ref and `Fn::GetAtt` `Id` answer with the resource's ID. AWS gives no
 * format for it. This one is the names of the set and the destination, because
 * a destination's name is only unique within its set.
 */
export class SimSesEventDestinationCfn implements SimCfnResourceValueAdapter {
  readonly #eventDestination: SimSesEventDestination;

  constructor(properties: SimSesEventDestinationCfnProperties) {
    this.#eventDestination = properties.eventDestination;
  }

  refValue(): SimCfnTemplateValue {
    const { configurationSetName, name } = this.#eventDestination;

    return `${configurationSetName}|${name}`;
  }

  attributeValue(attributeName: string): SimCfnTemplateValue {
    if (attributeName === "Id") {
      return this.refValue();
    }

    const type = "AWS::SES::ConfigurationSetEventDestination";

    throw new Error(`Unsupported ${type} attribute ${attributeName}`);
  }
}
