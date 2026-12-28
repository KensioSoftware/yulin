import type * as simKmsCommands from "./command/sim-kms-command.types.js";
import type { SimKmsRequestOptions } from "./command/sim-kms-request-options.js";
import { SimKmsCommands, type SimKmsProperties } from "./sim-kms-commands.js";

/**
 * The commands that use a key for cryptography.
 *
 * `SimKms` extends this, so a caller reaches every operation on the one
 * service object the way the real API presents them. They are split off
 * because the facade grows by one method for every operation added.
 */
export abstract class SimKmsCryptography {
  protected readonly commands: SimKmsCommands;

  protected constructor(properties: SimKmsProperties) {
    this.commands = new SimKmsCommands(properties);
  }

  /**
   * Handle an Encrypt Command from the SDK.
   */
  async encrypt(
    command: simKmsCommands.SimEncryptCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimEncryptCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.crypto.encrypt(command, options);
  }

  /**
   * Handle a Decrypt Command from the SDK.
   */
  async decrypt(
    command: simKmsCommands.SimDecryptCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimDecryptCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.crypto.decrypt(command, options);
  }

  /**
   * Handle a GenerateDataKey Command from the SDK.
   */
  async generateDataKey(
    command: simKmsCommands.SimGenerateDataKeyCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimGenerateDataKeyCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.generateDataKey.handle(command, options);
  }

  /**
   * Handle a ReEncrypt Command from the SDK.
   */
  async reEncrypt(
    command: simKmsCommands.SimReEncryptCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimReEncryptCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.reEncrypt.handle(command, options);
  }

  /**
   * Handle a GenerateDataKeyWithoutPlaintext Command from the SDK.
   */
  async generateDataKeyWithoutPlaintext(
    command: simKmsCommands.SimGenerateDataKeyCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimGenerateDataKeyWithoutPlaintextCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.generateDataKey.withoutPlaintext(command, options);
  }

  /**
   * Handle a GenerateRandom Command from the SDK.
   */
  async generateRandom(
    command: simKmsCommands.SimGenerateRandomCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimGenerateRandomCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.generateDataKey.random(command, options);
  }

  /**
   * Handle a GenerateMac Command from the SDK.
   */
  async generateMac(
    command: simKmsCommands.SimGenerateMacCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimGenerateMacCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.macs.generate(command, options);
  }

  /**
   * Handle a VerifyMac Command from the SDK.
   */
  async verifyMac(
    command: simKmsCommands.SimVerifyMacCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimVerifyMacCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.macs.verify(command, options);
  }

  /**
   * Handle a Sign Command from the SDK.
   */
  async sign(
    command: simKmsCommands.SimSignCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimSignCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.signing.sign(command, options);
  }

  /**
   * Handle a Verify Command from the SDK.
   */
  async verify(
    command: simKmsCommands.SimVerifyCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimVerifyCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.signing.verify(command, options);
  }

  /**
   * Handle a GetPublicKey Command from the SDK.
   */
  async getPublicKey(
    command: simKmsCommands.SimGetPublicKeyCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimGetPublicKeyCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.publicKeys.handle(command, options);
  }
}
