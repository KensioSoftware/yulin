import {
  simSdkCallerOptions,
  type SimSdkCommandRoute,
} from "../../../sdk/index.js";
import type {
  SimDeleteDeliveryDestinationCommand,
  SimDescribeDeliveryDestinationsCommand,
  SimGetDeliveryDestinationCommand,
  SimPutDeliveryDestinationCommand,
} from "../command/delivery/delivery-destination.command.js";
import type {
  SimDeleteDeliverySourceCommand,
  SimDescribeDeliverySourcesCommand,
  SimGetDeliverySourceCommand,
  SimPutDeliverySourceCommand,
} from "../command/delivery/delivery-source.command.js";
import type {
  SimCreateDeliveryCommand,
  SimDeleteDeliveryCommand,
  SimDescribeDeliveriesCommand,
  SimGetDeliveryCommand,
} from "../command/delivery/delivery.command.js";
import type { SimLogs } from "../sim-logs.js";

/**
 * The SDK Command routes for delivery sources, destinations and deliveries.
 */
export function simLogsSdkDeliveryRoutes(
  simLogs: SimLogs,
): readonly (readonly [string, SimSdkCommandRoute])[] {
  return [
    [
      "PutDeliverySourceCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.putDeliverySource(
          command as SimPutDeliverySourceCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DescribeDeliverySourcesCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.describeDeliverySources(
          command as SimDescribeDeliverySourcesCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DeleteDeliverySourceCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.deleteDeliverySource(
          command as SimDeleteDeliverySourceCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "PutDeliveryDestinationCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.putDeliveryDestination(
          command as SimPutDeliveryDestinationCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DescribeDeliveryDestinationsCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.describeDeliveryDestinations(
          command as SimDescribeDeliveryDestinationsCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DeleteDeliveryDestinationCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.deleteDeliveryDestination(
          command as SimDeleteDeliveryDestinationCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "CreateDeliveryCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.createDelivery(
          command as SimCreateDeliveryCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DescribeDeliveriesCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.describeDeliveries(
          command as SimDescribeDeliveriesCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DeleteDeliveryCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.deleteDelivery(
          command as SimDeleteDeliveryCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "GetDeliverySourceCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.getDeliverySource(
          command as SimGetDeliverySourceCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "GetDeliveryDestinationCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.getDeliveryDestination(
          command as SimGetDeliveryDestinationCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "GetDeliveryCommand",
      async (command, context): Promise<unknown> =>
        await simLogs.getDelivery(
          command as SimGetDeliveryCommand,
          simSdkCallerOptions(context),
        ),
    ],
  ];
}
