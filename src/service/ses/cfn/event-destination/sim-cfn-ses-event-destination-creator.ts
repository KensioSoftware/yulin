import { assertDefined } from "../../../../util/type-guard/defined.js";
import { SimCfnGeneratedResourceName } from "../../../cloudformation/resource/name/sim-cfn-generated-resource-name.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimSesEventDestination } from "../../configuration-set/event-destination/sim-ses-event-destination.js";
import type { SimSesV2 } from "../../sim-ses-v2.js";
import { sesCfnString } from "../sim-cfn-ses-property-scalars.js";
import {
  simCfnSesResourceCreation,
  simCfnSesResourceError,
} from "../sim-cfn-ses-resource-error.js";
import { sesEventDestinationResourceType } from "../sim-cfn-ses-resource-types.js";
import {
  sesCfnRecord,
  SimCfnSesEventDestinationDefinition,
} from "./sim-cfn-ses-event-destination-definition.js";

const maximumNameLength = 64;

interface SimCfnSesEventDestinationCreatorProperties {
  readonly ses: SimSesV2;
}

/**
 * Creates event destinations from AWS::SES::ConfigurationSetEventDestination
 * Resources, through the ordinary command.
 */
export class SimCfnSesEventDestinationCreator {
  readonly #ses: SimSesV2;

  constructor(properties: SimCfnSesEventDestinationCreatorProperties) {
    this.#ses = properties.ses;
  }

  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimSesEventDestination> {
    const { logicalId, stackName } = resource;
    const fail = (reason: string): Error =>
      simCfnSesResourceError(
        sesEventDestinationResourceType,
        logicalId,
        reason,
      );
    const eventDestination = sesCfnRecord(
      properties["EventDestination"],
      "EventDestination",
      fail,
    );

    refusePinpoint(eventDestination);

    const read = new SimCfnSesEventDestinationDefinition(
      eventDestination,
      fail,
    );
    const configurationSetName = sesCfnString(
      properties["ConfigurationSetName"],
      "ConfigurationSetName",
      fail,
    );
    const name =
      read.name ??
      new SimCfnGeneratedResourceName({
        stackName,
        logicalId,
        maximumLength: maximumNameLength,
      }).value;

    return await simCfnSesResourceCreation(
      sesEventDestinationResourceType,
      logicalId,
      async () => {
        await this.#ses.createConfigurationSetEventDestination(
          {
            input: {
              ConfigurationSetName: configurationSetName,
              EventDestinationName: name,
              EventDestination: read.definition(),
            },
          },
          options,
        );

        const created = this.find(configurationSetName ?? "", name);

        assertDefined(created, `sim SES event destination ${name}`);

        return created;
      },
    );
  }

  /**
   * Delete the destination. It may be gone already, on its own or along with
   * the set it was on.
   */
  async delete(
    destination: SimSesEventDestination,
    options?: SimCfnResourceCallerOptions,
  ): Promise<void> {
    const { configurationSetName, name } = destination;

    if (this.find(configurationSetName, name) === undefined) {
      return;
    }

    await this.#ses.deleteConfigurationSetEventDestination(
      {
        input: {
          ConfigurationSetName: configurationSetName,
          EventDestinationName: name,
        },
      },
      options,
    );
  }

  private find(
    configurationSetName: string,
    name: string,
  ): SimSesEventDestination | undefined {
    return this.#ses
      .findConfigurationSet(configurationSetName)
      ?.eventDestinations.all.find((destination) => destination.name === name);
  }
}

/**
 * A destination that publishes to Pinpoint has nowhere to publish here. The
 * wording makes CloudFormation skip this one Resource and deploy the rest.
 */
function refusePinpoint(eventDestination: SimCfnTemplateValueRecord): void {
  if (eventDestination["PinpointDestination"] !== undefined) {
    throw new Error(
      `Unsupported sim SES CloudFormation property PinpointDestination of ` +
        `${sesEventDestinationResourceType}: Amazon Pinpoint is not simulated`,
    );
  }
}
