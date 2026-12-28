import {
  simSdkCallerOptions,
  type SimSdkCommandRoute,
} from "../../../sdk/index.js";
import type { SimGetClientTokenCommand } from "../command/client/client-token.command.js";
import type {
  SimCreateResourceServerCommand,
  SimDeleteResourceServerCommand,
  SimDescribeResourceServerCommand,
  SimListResourceServersCommand,
  SimUpdateResourceServerCommand,
} from "../command/resource-server/resource-server.command.js";
import type { SimCognitoIdentityProvider } from "../sim-cognito-identity-provider.js";

/**
 * The SDK Command routes for resource servers and the tokens applications get
 * for themselves.
 */
export function simCognitoSdkResourceServerRoutes(
  simCognito: SimCognitoIdentityProvider,
): readonly (readonly [string, SimSdkCommandRoute])[] {
  return [
    [
      "CreateResourceServerCommand",
      async (command, context): Promise<unknown> =>
        await simCognito.createResourceServer(
          command as SimCreateResourceServerCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DescribeResourceServerCommand",
      async (command, context): Promise<unknown> =>
        await simCognito.describeResourceServer(
          command as SimDescribeResourceServerCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "UpdateResourceServerCommand",
      async (command, context): Promise<unknown> =>
        await simCognito.updateResourceServer(
          command as SimUpdateResourceServerCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DeleteResourceServerCommand",
      async (command, context): Promise<unknown> =>
        await simCognito.deleteResourceServer(
          command as SimDeleteResourceServerCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "ListResourceServersCommand",
      async (command, context): Promise<unknown> =>
        await simCognito.listResourceServers(
          command as SimListResourceServersCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "GetClientTokenCommand",
      async (command): Promise<unknown> =>
        await simCognito.getClientToken(command as SimGetClientTokenCommand),
    ],
  ];
}
