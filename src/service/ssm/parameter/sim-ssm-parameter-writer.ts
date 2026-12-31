import type { SimAwsTagInput } from "../../aws/tag/sim-aws-resource-tags.js";
import type { SimClock } from "../../../util/clock/sim-clock.js";
import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimSsmParameterEvents } from "../event/sim-ssm-parameter-events.js";
import type { SimSsmParameterPolicySchedule } from "./policy/sim-ssm-parameter-policy-schedule.js";
import { SimSsmParameter } from "./sim-ssm-parameter.js";
import { SimSsmParameterArn } from "./sim-ssm-parameter-arn.js";
import type { SimSsmParameterEncryption } from "./sim-ssm-parameter-encryption.js";
import type { SimSsmParameterName } from "./sim-ssm-parameter-name.js";
import { SimSsmParameterOverwrite } from "./sim-ssm-parameter-overwrite.js";
import type { SimSsmParameterStore } from "./sim-ssm-parameter-store.js";
import type { SimSsmParameterType } from "./sim-ssm-parameter-type.js";
import { SimSsmParameterValue } from "./sim-ssm-parameter-value.js";
import type { SimSsmParameterVersion } from "./sim-ssm-parameter-version.js";
import {
  simSsmAcceptedConstraints,
  type SimSsmParameterConstraints,
} from "./sim-ssm-parameter-version-rules.js";

/**
 * One write of a parameter, as PutParameter describes it.
 *
 * This is the request rather than what gets stored, which is why it does not
 * share the version's details. The version holds what the request settled on
 * once its value was accepted.
 */
export interface SimSsmParameterWrite extends SimSsmParameterConstraints {
  readonly name: SimSsmParameterName;
  readonly value: string | undefined;
  readonly type: string | undefined;
  readonly overwrite: boolean | undefined;
  readonly lastModifiedUser: string | undefined;

  /**
   * The tags a new parameter is created with. PutParameter refuses tags on
   * an overwrite, so an existing parameter never meets them.
   */
  readonly tags: SimAwsTagInput;

  /**
   * The key the request asked to encrypt with, in any form KMS accepts: an
   * alias such as `alias/aws/ssm`, a key ID, or a key ARN. Undefined leaves
   * Parameter Store to pick its own AWS managed key.
   */
  readonly keyId: string | undefined;

  /**
   * The caller the KMS call for a SecureString is made as, so that encrypting
   * needs the caller's own `kms:Encrypt` permission on the key.
   */
  readonly caller: SimAwsCaller | undefined;
}

interface SimSsmParameterWriterProperties {
  readonly parameters: SimSsmParameterStore;
  readonly encryption: SimSsmParameterEncryption;
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly clock: SimClock;
  readonly events: SimSsmParameterEvents;
  readonly policies: SimSsmParameterPolicySchedule;
}

/**
 * The single path by which a simulated parameter is created or updated.
 *
 * Keeping creation and overwrite in one collaborator is what stops the two
 * drifting apart on the rules that only show up when they meet.
 */
export class SimSsmParameterWriter {
  private readonly parameters: SimSsmParameterStore;
  private readonly encryption: SimSsmParameterEncryption;
  private readonly accountRegionScope: SimAwsAccountRegionScope;
  private readonly clock: SimClock;
  private readonly events: SimSsmParameterEvents;
  private readonly policies: SimSsmParameterPolicySchedule;
  private readonly overwrite = new SimSsmParameterOverwrite();

  constructor(properties: SimSsmParameterWriterProperties) {
    this.parameters = properties.parameters;
    this.encryption = properties.encryption;
    this.accountRegionScope = properties.accountRegionScope;
    this.clock = properties.clock;
    this.events = properties.events;
    this.policies = properties.policies;
  }

  /**
   * Write a new version of a parameter, creating it if it is new.
   *
   * Everything is validated and encrypted before anything is stored, so a
   * request refused for its value, or for a key the caller may not encrypt
   * with, leaves no half-made parameter behind.
   *
   * Another write can land while this one is being encrypted. The tier and the
   * policies come from the version before, and this write starts again from the
   * version the other one left.
   */
  async write(request: SimSsmParameterWrite): Promise<SimSsmParameterVersion> {
    const submitted = SimSsmParameterValue.submitted(request.value);
    const existing = this.parameters.find(request.name.value);
    const previous = existing?.currentVersion;
    const type = this.overwrite.typeFor(request, existing);

    const constraints = simSsmAcceptedConstraints(
      request,
      type,
      submitted.value,
      previous,
    );
    const stored = await this.encryption.stored({
      type,
      tier: constraints.tier,
      parameterArn: this.arnFor(request.name),
      submitted,
      keyId: request.keyId,
      caller: request.caller,
    });

    if (this.parameters.find(request.name.value)?.currentVersion !== previous) {
      return await this.write(request);
    }

    const parameter = existing ?? this.created(request, type);
    const version = parameter.addVersion(stored.value, this.clock.now(), {
      ...constraints,
      description: request.description,
      lastModifiedUser: request.lastModifiedUser,
      keyId: stored.keyId,
    });

    this.policies.start(parameter, version);
    this.events.changed(
      parameter,
      existing === undefined ? "Create" : "Update",
    );

    return version;
  }

  /**
   * The ARN the parameter has or is about to have.
   *
   * It is needed before the parameter exists, because it is the encryption
   * context a SecureString value is bound to.
   */
  private arnFor(name: SimSsmParameterName): string {
    return new SimSsmParameterArn({
      resource: name.resource,
      accountRegionScope: this.accountRegionScope,
    }).value;
  }

  private created(
    request: SimSsmParameterWrite,
    type: SimSsmParameterType,
  ): SimSsmParameter {
    const parameter = new SimSsmParameter({
      name: request.name,
      type,
      accountRegionScope: this.accountRegionScope,
      tags: request.tags,
    });

    this.parameters.add(parameter);

    return parameter;
  }
}
