import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import {
  SimKmsAlreadyExistsException,
  SimKmsNotFoundException,
  SimKmsValidationException,
} from "../error/sim-kms.error.js";
import { SimKmsAlias, simKmsAwsAliasPrefix } from "./sim-kms-alias.js";
import { SimKmsKeyIdentifierParser } from "./sim-kms-key-identifier.js";
import type { SimKmsKey, SimKmsKeyId } from "./sim-kms-key.js";
import type { SimKmsKeyFactory } from "./sim-kms-key-factory.js";

interface SimKmsKeyStoreProperties {
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly keyFactory: SimKmsKeyFactory;
}

/**
 * The keys and aliases of one simulated KMS scope, and how a KeyId resolves.
 *
 * Every KMS operation takes its target as a `KeyId` that may be a key ID, a
 * key ARN, an alias name or an alias ARN, so resolution belongs in one place
 * rather than in each command handler.
 */
export class SimKmsKeyStore {
  public readonly keys = new Map<SimKmsKeyId, SimKmsKey>();
  public readonly aliases = new Map<string, SimKmsAlias>();

  private readonly accountRegionScope: SimAwsAccountRegionScope;
  private readonly keyFactory: SimKmsKeyFactory;
  private readonly identifiers: SimKmsKeyIdentifierParser;

  constructor(properties: SimKmsKeyStoreProperties) {
    this.accountRegionScope = properties.accountRegionScope;
    this.keyFactory = properties.keyFactory;
    this.identifiers = new SimKmsKeyIdentifierParser(
      properties.accountRegionScope,
    );
  }

  /**
   * Store a newly created key.
   */
  add(key: SimKmsKey): void {
    this.keys.set(key.keyId, key);
  }

  /**
   * Take a key away for good, and every alias pointing at it.
   */
  remove(key: SimKmsKey): void {
    this.keys.delete(key.keyId);

    for (const { aliasName } of this.aliasesFor(key.keyId)) {
      this.removeAlias(aliasName);
    }
  }

  /**
   * Resolve a KeyId to the key it names, or refuse.
   */
  require(keyId: string | undefined): SimKmsKey {
    if (keyId === undefined || keyId === "") {
      throw new SimKmsValidationException("KeyId is required");
    }

    const key = this.find(keyId);

    if (key === undefined) {
      throw new SimKmsNotFoundException(
        `Key '${keyId}' does not exist in Account ${this.accountRegionScope.accountId} Region ${this.accountRegionScope.regionName}`,
      );
    }

    return key;
  }

  /**
   * Resolve a KeyId in any of the forms real KMS accepts.
   *
   * An alias of an AWS managed key resolves to a key created on demand, since
   * that is how such a key comes into existence on real AWS: the service that
   * needs it asks for it, and it appears without anyone creating it.
   */
  find(keyId: string): SimKmsKey | undefined {
    const identifier = this.identifiers.parse(keyId);

    if (identifier.aliasName !== undefined) {
      return this.findByAlias(identifier.aliasName);
    }

    if (identifier.keyId === undefined) {
      return undefined;
    }

    return this.keys.get(identifier.keyId);
  }

  /**
   * The alias a request's KeyId names its key by, if it does.
   */
  aliasNameIn(keyId: string | undefined): string | undefined {
    return keyId === undefined
      ? undefined
      : this.identifiers.parse(keyId).aliasName;
  }

  /**
   * Point an alias at a key, refusing a name already in use.
   */
  addAlias(aliasName: string, targetKey: SimKmsKey): SimKmsAlias {
    if (this.aliases.has(aliasName)) {
      throw new SimKmsAlreadyExistsException(
        `Alias '${aliasName}' already exists`,
      );
    }

    const alias = new SimKmsAlias({
      aliasName,
      targetKeyId: targetKey.keyId,
      accountRegionScope: this.accountRegionScope,
    });

    this.aliases.set(aliasName, alias);

    return alias;
  }

  /**
   * Find a stored alias by its name.
   *
   * Unlike `find`, this does not materialise an AWS managed key for a reserved
   * `alias/aws/` name: it reports the alias that exists, not the key one would
   * reach.
   */
  findAlias(aliasName: string): SimKmsAlias | undefined {
    return this.aliases.get(aliasName);
  }

  /**
   * Remove an alias, leaving the key it pointed at alone.
   *
   * An alias is a name for a key rather than part of it, so this is the one
   * KMS removal that destroys nothing.
   */
  removeAlias(aliasName: string): void {
    this.aliases.delete(aliasName);
  }

  /**
   * The aliases pointing at one key, or all of them.
   */
  aliasesFor(keyId: SimKmsKeyId | undefined): readonly SimKmsAlias[] {
    const all = this.aliases.values().toArray();

    if (keyId === undefined) {
      return all;
    }

    return all.filter((alias) => alias.targetKeyId === keyId);
  }

  /**
   * Find the key an alias points at, creating an AWS managed key if the alias
   * is a reserved one that has not been used yet.
   */
  private findByAlias(aliasName: string): SimKmsKey | undefined {
    const alias = this.aliases.get(aliasName);

    if (alias !== undefined) {
      return this.keys.get(alias.targetKeyId);
    }

    if (!aliasName.startsWith(simKmsAwsAliasPrefix)) {
      return undefined;
    }

    return this.makeAwsManagedKey(aliasName);
  }

  /**
   * Create an AWS managed key on first reference to its reserved alias.
   *
   * The service that owns the key is the part of the alias after the reserved
   * prefix, so `alias/aws/ssm` is the key Systems Manager owns. That is also
   * the service its policy is scoped to through `kms:ViaService`.
   */
  private makeAwsManagedKey(aliasName: string): SimKmsKey {
    const serviceName = aliasName.slice(simKmsAwsAliasPrefix.length);

    const key = this.keyFactory.make({
      description: `Default key that protects my ${serviceName} resources when no other key is defined`,
      awsManagedService: serviceName,
    });

    this.add(key);
    this.addAlias(aliasName, key);

    return key;
  }
}
