import {
  simSdkCallerOptions,
  type SimSdkCommandRoute,
} from "../../../sdk/index.js";
import type {
  SimDecryptCommand,
  SimEncryptCommand,
  SimGenerateDataKeyCommand,
  SimGenerateRandomCommand,
  SimReEncryptCommand,
} from "../command/crypto/crypto.command.js";
import type {
  SimGenerateMacCommand,
  SimVerifyMacCommand,
} from "../command/mac/mac.command.js";
import type {
  SimGetPublicKeyCommand,
  SimSignCommand,
  SimVerifyCommand,
} from "../command/sign/sign.command.js";
import type { SimKms } from "../sim-kms.js";

/**
 * The routes for the Commands that use a key for cryptography.
 */
export function simKmsCryptographyRoutes(
  simKms: SimKms,
): readonly (readonly [string, SimSdkCommandRoute])[] {
  return [
    [
      "EncryptCommand",
      async (command, context): Promise<unknown> =>
        await simKms.encrypt(
          command as SimEncryptCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "DecryptCommand",
      async (command, context): Promise<unknown> =>
        await simKms.decrypt(
          command as SimDecryptCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "GenerateDataKeyCommand",
      async (command, context): Promise<unknown> =>
        await simKms.generateDataKey(
          command as SimGenerateDataKeyCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "SignCommand",
      async (command, context): Promise<unknown> =>
        await simKms.sign(
          command as SimSignCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "VerifyCommand",
      async (command, context): Promise<unknown> =>
        await simKms.verify(
          command as SimVerifyCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "GetPublicKeyCommand",
      async (command, context): Promise<unknown> =>
        await simKms.getPublicKey(
          command as SimGetPublicKeyCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "ReEncryptCommand",
      async (command, context): Promise<unknown> =>
        await simKms.reEncrypt(
          command as SimReEncryptCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "GenerateDataKeyWithoutPlaintextCommand",
      async (command, context): Promise<unknown> =>
        await simKms.generateDataKeyWithoutPlaintext(
          command as SimGenerateDataKeyCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "GenerateRandomCommand",
      async (command, context): Promise<unknown> =>
        await simKms.generateRandom(
          command as SimGenerateRandomCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "GenerateMacCommand",
      async (command, context): Promise<unknown> =>
        await simKms.generateMac(
          command as SimGenerateMacCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "VerifyMacCommand",
      async (command, context): Promise<unknown> =>
        await simKms.verifyMac(
          command as SimVerifyMacCommand,
          simSdkCallerOptions(context),
        ),
    ],
  ];
}
