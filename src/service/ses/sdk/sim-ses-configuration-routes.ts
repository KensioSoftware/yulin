import {
  simSdkCallerOptions,
  type SimSdkCommandRoute,
} from "../../../sdk/index.js";
import type * as simSesCommands from "../command/sim-ses-command.types.js";
import type { SimSesV2 } from "../sim-ses-v2.js";

/**
 * The routes of the Commands that change what an account, an identity or a
 * configuration set already has.
 */
export function simSesConfigurationRoutes(
  simSes: SimSesV2,
): readonly (readonly [string, SimSdkCommandRoute])[] {
  return [
    [
      "PutConfigurationSetSuppressionOptionsCommand",
      async (command, context): Promise<unknown> =>
        await simSes.putConfigurationSetSuppressionOptions(
          command as simSesCommands.SimPutConfigurationSetSuppressionOptionsCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "PutConfigurationSetSendingOptionsCommand",
      async (command, context): Promise<unknown> =>
        await simSes.putConfigurationSetSendingOptions(
          command as simSesCommands.SimPutConfigurationSetSendingOptionsCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "PutConfigurationSetDeliveryOptionsCommand",
      async (command, context): Promise<unknown> =>
        await simSes.putConfigurationSetDeliveryOptions(
          command as simSesCommands.SimPutConfigurationSetDeliveryOptionsCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "PutConfigurationSetReputationOptionsCommand",
      async (command, context): Promise<unknown> =>
        await simSes.putConfigurationSetReputationOptions(
          command as simSesCommands.SimPutConfigurationSetReputationOptionsCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "CreateConfigurationSetEventDestinationCommand",
      async (command, context): Promise<unknown> =>
        await simSes.createConfigurationSetEventDestination(
          command as simSesCommands.SimCreateConfigurationSetEventDestinationCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "UpdateConfigurationSetEventDestinationCommand",
      async (command, context): Promise<unknown> =>
        await simSes.updateConfigurationSetEventDestination(
          command as simSesCommands.SimUpdateConfigurationSetEventDestinationCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DeleteConfigurationSetEventDestinationCommand",
      async (command, context): Promise<unknown> =>
        await simSes.deleteConfigurationSetEventDestination(
          command as simSesCommands.SimDeleteConfigurationSetEventDestinationCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "GetConfigurationSetEventDestinationsCommand",
      async (command, context): Promise<unknown> =>
        await simSes.getConfigurationSetEventDestinations(
          command as simSesCommands.SimGetConfigurationSetEventDestinationsCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "PutEmailIdentityDkimAttributesCommand",
      async (command, context): Promise<unknown> =>
        await simSes.putEmailIdentityDkimAttributes(
          command as simSesCommands.SimPutEmailIdentityDkimAttributesCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "PutEmailIdentityDkimSigningAttributesCommand",
      async (command, context): Promise<unknown> =>
        await simSes.putEmailIdentityDkimSigningAttributes(
          command as simSesCommands.SimPutEmailIdentityDkimSigningAttributesCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "PutEmailIdentityMailFromAttributesCommand",
      async (command, context): Promise<unknown> =>
        await simSes.putEmailIdentityMailFromAttributes(
          command as simSesCommands.SimPutEmailIdentityMailFromAttributesCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "PutEmailIdentityFeedbackAttributesCommand",
      async (command, context): Promise<unknown> =>
        await simSes.putEmailIdentityFeedbackAttributes(
          command as simSesCommands.SimPutEmailIdentityFeedbackAttributesCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "PutEmailIdentityConfigurationSetAttributesCommand",
      async (command, context): Promise<unknown> =>
        await simSes.putEmailIdentityConfigurationSetAttributes(
          command as simSesCommands.SimPutEmailIdentityConfigurationSetAttributesCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "PutAccountSendingAttributesCommand",
      async (command, context): Promise<unknown> =>
        await simSes.putAccountSendingAttributes(
          command as simSesCommands.SimPutAccountSendingAttributesCommand,
          simSdkCallerOptions(context),
        ),
    ],
  ];
}
