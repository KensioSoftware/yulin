/**
 * The command types of every simulated KMS operation, in one place.
 *
 * The SimKms facade handles all of them, so gathering the types here keeps it
 * a delegation rather than a page of imports.
 */
export type {
  SimCreateAliasCommand,
  SimCreateAliasCommandOutput,
  SimDeleteAliasCommand,
  SimDeleteAliasCommandOutput,
  SimListAliasesCommand,
  SimListAliasesCommandOutput,
  SimUpdateAliasCommand,
  SimUpdateAliasCommandOutput,
} from "./alias/alias.command.js";

export type {
  SimDecryptCommand,
  SimDecryptCommandOutput,
  SimEncryptCommand,
  SimEncryptCommandOutput,
  SimGenerateDataKeyCommand,
  SimGenerateDataKeyCommandOutput,
  SimGenerateDataKeyWithoutPlaintextCommandOutput,
  SimGenerateRandomCommand,
  SimGenerateRandomCommandOutput,
  SimReEncryptCommand,
  SimReEncryptCommandOutput,
} from "./crypto/crypto.command.js";

export type {
  SimCancelKeyDeletionCommand,
  SimCancelKeyDeletionCommandOutput,
  SimCreateKeyCommand,
  SimCreateKeyCommandOutput,
  SimDescribeKeyCommand,
  SimDescribeKeyCommandOutput,
  SimDisableKeyCommand,
  SimDisableKeyCommandOutput,
  SimEnableKeyCommand,
  SimEnableKeyCommandOutput,
  SimGetKeyPolicyCommand,
  SimGetKeyPolicyCommandOutput,
  SimListKeysCommand,
  SimListKeysCommandOutput,
  SimPutKeyPolicyCommand,
  SimPutKeyPolicyCommandOutput,
  SimScheduleKeyDeletionCommand,
  SimScheduleKeyDeletionCommandOutput,
  SimUpdateKeyDescriptionCommand,
  SimUpdateKeyDescriptionCommandOutput,
} from "./key/key.command.js";

export type {
  SimGenerateMacCommand,
  SimGenerateMacCommandOutput,
  SimVerifyMacCommand,
  SimVerifyMacCommandOutput,
} from "./mac/mac.command.js";

export type {
  SimGetPublicKeyCommand,
  SimGetPublicKeyCommandOutput,
  SimSignCommand,
  SimSignCommandOutput,
  SimVerifyCommand,
  SimVerifyCommandOutput,
} from "./sign/sign.command.js";
export type {
  SimKmsTagResourceCommand,
  SimKmsTagResourceCommandInput,
  SimKmsTagResourceCommandOutput,
  SimKmsUntagResourceCommand,
  SimKmsUntagResourceCommandInput,
  SimKmsUntagResourceCommandOutput,
  SimListResourceTagsCommand,
  SimListResourceTagsCommandInput,
  SimListResourceTagsCommandOutput,
} from "./tag/tag.command.js";

export type {
  SimEnableKeyRotationCommand,
  SimEnableKeyRotationCommandOutput,
  SimDisableKeyRotationCommand,
  SimDisableKeyRotationCommandOutput,
  SimRotateKeyOnDemandCommand,
  SimRotateKeyOnDemandCommandOutput,
  SimGetKeyRotationStatusCommand,
  SimGetKeyRotationStatusCommandOutput,
  SimListKeyRotationsCommand,
  SimListKeyRotationsCommandOutput,
} from "./rotation/rotation.command.js";
