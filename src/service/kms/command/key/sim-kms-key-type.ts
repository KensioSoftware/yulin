import {
  SimKmsInvalidKeyUsageException,
  SimKmsValidationException,
} from "../../error/sim-kms.error.js";
import {
  SimKmsKeyUsage,
  type SimKmsKeySpec,
} from "../../key/spec/sim-kms-key-spec.js";
import {
  simKmsKeySpecFor,
  simKmsKeySpecNames,
  simKmsKeyUsagesFor,
  simKmsKeySpecs,
  simKmsSymmetricKeySpecName,
} from "../../key/spec/sim-kms-key-specs.js";

const kmsOrigin = "AWS_KMS";

/**
 * The key usages this simulation has key specs for.
 */
const simKmsKeyUsages: ReadonlySet<string> = new Set(
  Object.values(SimKmsKeyUsage),
);

/**
 * Resolves the key spec a CreateKey request asks for.
 *
 * A key spec and key usage pair says what the key is, so a pair this
 * simulation does not model is refused rather than substituted: a key
 * agreement or post-quantum key behaves differently enough that another key
 * standing in for it would make a passing test meaningless. Imported key
 * material is refused for the same reason.
 */
export class SimKmsKeyType {
  /**
   * Resolve a requested key type, or refuse one this simulation does not
   * model.
   */
  require(
    keyUsage: string | undefined,
    keySpec: string | undefined,
    origin: string | undefined,
  ): SimKmsKeySpec {
    this.requireSimulatedOrigin(origin);
    this.requireSimulatedKeyUsage(keyUsage);

    const spec = this.requireSimulatedSpec(
      keySpec ?? simKmsSymmetricKeySpecName,
    );

    if (keyUsage === undefined) {
      this.requireDefaultableSpec(spec);

      return spec;
    }

    return this.requireSpecForUsage(spec, keyUsage, keySpec);
  }

  /**
   * Refuse a key usage no simulated key spec has.
   *
   * KEY_AGREEMENT is one this rules out. It has no spec here at all, so saying
   * the usage is unsimulated is more use than sending the caller looking for a
   * spec that would allow it.
   */
  private requireSimulatedKeyUsage(keyUsage: string | undefined): void {
    if (keyUsage === undefined || simKmsKeyUsages.has(keyUsage)) {
      return;
    }

    throw new SimKmsInvalidKeyUsageException(
      `KeyUsage '${keyUsage}' is not simulated: simulated KMS creates ${[...simKmsKeyUsages].join(", ")} keys`,
    );
  }

  /**
   * Refuse key material this simulation does not generate itself.
   */
  private requireSimulatedOrigin(origin: string | undefined): void {
    if (origin !== undefined && origin !== kmsOrigin) {
      throw new SimKmsValidationException(
        `Origin '${origin}' is not simulated: simulated KMS generates its own key material`,
      );
    }
  }

  /**
   * Resolve a key spec name, or refuse one this simulation does not create.
   */
  private requireSimulatedSpec(keySpecName: string): SimKmsKeySpec {
    const spec = simKmsKeySpecs.get(keySpecName);

    if (spec === undefined) {
      throw new SimKmsInvalidKeyUsageException(
        `KeySpec '${keySpecName}' is not simulated: simulated KMS creates ${simKmsKeySpecNames().join(", ")} keys`,
      );
    }

    return spec;
  }

  /**
   * Resolve the spec of that name with the usage asked for, which for RSA can
   * be either signing or encryption.
   *
   * A usage with no KeySpec is refused in its own words. The default spec is a
   * symmetric encryption key, and nothing else can go without naming one.
   */
  private requireSpecForUsage(
    spec: SimKmsKeySpec,
    keyUsage: string,
    requestedKeySpec: string | undefined,
  ): SimKmsKeySpec {
    const resolved = simKmsKeySpecFor(spec.name, keyUsage);

    if (resolved !== undefined) {
      return resolved;
    }

    if (requestedKeySpec === undefined) {
      throw new SimKmsInvalidKeyUsageException(
        `KeyUsage '${keyUsage}' needs a KeySpec: the default ${simKmsSymmetricKeySpecName} spec is ${spec.keyUsage} only`,
      );
    }

    throw new SimKmsInvalidKeyUsageException(
      `KeyUsage '${keyUsage}' with KeySpec '${spec.name}' is not simulated: simulated KMS creates ${spec.name} keys for ${simKmsKeyUsagesFor(spec.name).join(" or ")}`,
    );
  }

  /**
   * Refuse a spec that cannot take the default key usage.
   *
   * `KeyUsage` is optional only for a symmetric encryption key. Every other
   * spec requires it, so leaving it out is a request AWS refuses rather than
   * one it fills in, and filling it in here would create a key real KMS would
   * not have made.
   */
  private requireDefaultableSpec(spec: SimKmsKeySpec): void {
    if (spec.name === simKmsSymmetricKeySpecName) {
      return;
    }

    throw new SimKmsInvalidKeyUsageException(
      `KeySpec '${spec.name}' needs a KeyUsage: it is only optional for a ${simKmsSymmetricKeySpecName} key`,
    );
  }
}
