import {
  simSdkCallerOptions,
  type SimSdkCommandRoute,
} from "../../../sdk/index.js";
import type { SimUpdateAliasCommand } from "../command/alias/alias.command.js";
import type { SimUpdateKeyDescriptionCommand } from "../command/key/key.command.js";
import type {
  SimDisableKeyRotationCommand,
  SimEnableKeyRotationCommand,
  SimGetKeyRotationStatusCommand,
  SimListKeyRotationsCommand,
  SimRotateKeyOnDemandCommand,
} from "../command/rotation/rotation.command.js";
import type { SimKms } from "../sim-kms.js";

/**
 * The routes for the Commands that rotate a key, and for those that change
 * what it is called.
 */
export function simKmsKeyManagementRoutes(
  simKms: SimKms,
): readonly (readonly [string, SimSdkCommandRoute])[] {
  return [
    [
      "EnableKeyRotationCommand",
      async (command, context): Promise<unknown> =>
        await simKms.enableKeyRotation(
          command as SimEnableKeyRotationCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DisableKeyRotationCommand",
      async (command, context): Promise<unknown> =>
        await simKms.disableKeyRotation(
          command as SimDisableKeyRotationCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "RotateKeyOnDemandCommand",
      async (command, context): Promise<unknown> =>
        await simKms.rotateKeyOnDemand(
          command as SimRotateKeyOnDemandCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "GetKeyRotationStatusCommand",
      async (command, context): Promise<unknown> =>
        await simKms.getKeyRotationStatus(
          command as SimGetKeyRotationStatusCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "ListKeyRotationsCommand",
      async (command, context): Promise<unknown> =>
        await simKms.listKeyRotations(
          command as SimListKeyRotationsCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "UpdateKeyDescriptionCommand",
      async (command, context): Promise<unknown> =>
        await simKms.updateKeyDescription(
          command as SimUpdateKeyDescriptionCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "UpdateAliasCommand",
      async (command, context): Promise<unknown> =>
        await simKms.updateAlias(
          command as SimUpdateAliasCommand,
          simSdkCallerOptions(context),
        ),
    ],
  ];
}
