import type { SimCfnServiceResourceFactory } from "../../cloudformation/resource/factory/sim-cfn-resource-factory.type.js";
import type {
  SimCfnResource,
  SimCloudFormationResourceCreateContext,
  SimCloudFormationResourceDeleteContext,
} from "../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCloudFormationResourceInPlaceUpdateContext } from "../../cloudformation/resource/sim-cfn-resource.type.js";
import { simCfnResourceCallerOptions } from "../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimSecretsManager } from "../sim-secrets-manager.js";
import { SimCfnSecretsManagerResourcePolicy } from "./attachment/sim-cfn-secrets-manager-resource-policy.js";
import { SimCfnSecretsManagerRotationSchedule } from "./attachment/sim-cfn-secrets-manager-rotation-schedule.js";
import { SimCfnSecretsManagerTargetAttachment } from "./attachment/sim-cfn-secrets-manager-target-attachment.js";
import { SimCfnSecretsManagerSecretResource } from "./secret/sim-cfn-secrets-manager-secret-resource.js";
import { SimCfnSecretsManagerSecretUpdater } from "./secret/sim-cfn-secrets-manager-secret-updater.js";
import { simCfnSecretsManagerSecretReplaced } from "./secret/sim-cfn-secrets-manager-secret-change.js";
import {
  type SimCfnSecretsManagerResourceType,
  simCfnSecretsManagerResourceTypeNamed,
} from "./sim-cfn-secrets-manager-resource-type.js";

const secretResourceTypeName = "Secret";

interface SimSecretsManagerCfnResourceFactoryProperties {
  readonly secretsManager: SimSecretsManager;
}

/**
 * CloudFormation Resource factory for simulated Secrets Manager resources.
 *
 * A Resource type this has no entry for is reported as unsupported, and the
 * Stack skips it.
 */
export class SimSecretsManagerCfnResourceFactory implements SimCfnServiceResourceFactory {
  private readonly resourceTypes: ReadonlyMap<
    string,
    SimCfnSecretsManagerResourceType
  >;
  private readonly secretUpdater: SimCfnSecretsManagerSecretUpdater;

  constructor(properties: SimSecretsManagerCfnResourceFactoryProperties) {
    const { secretsManager } = properties;

    this.secretUpdater = new SimCfnSecretsManagerSecretUpdater({
      secretsManager,
    });
    this.resourceTypes = new Map<string, SimCfnSecretsManagerResourceType>([
      [
        secretResourceTypeName,
        new SimCfnSecretsManagerSecretResource(secretsManager),
      ],
      [
        "RotationSchedule",
        new SimCfnSecretsManagerRotationSchedule(secretsManager),
      ],
      [
        "ResourcePolicy",
        new SimCfnSecretsManagerResourcePolicy(secretsManager),
      ],
      [
        "SecretTargetAttachment",
        new SimCfnSecretsManagerTargetAttachment(secretsManager),
      ],
    ]);
  }

  /**
   * Create a simulated Secrets Manager resource from a CloudFormation
   * Resource.
   */
  async create(
    resourceTypeName: string,
    resource: SimCfnResource,
    context: SimCloudFormationResourceCreateContext,
  ): Promise<object | undefined> {
    return await simCfnSecretsManagerResourceTypeNamed(
      this.resourceTypes,
      resourceTypeName,
    ).create(
      resource,
      context.resolvedProperties ?? resource.properties,
      simCfnResourceCallerOptions(context.caller),
    );
  }

  /**
   * Whether a changed secret can be applied to the deployed one.
   *
   * Name is the only property real CloudFormation replaces a secret for.
   * Everything else is applied with no interruption, which is what keeps a
   * generated value across a change to the secret's description or tags.
   *
   * A changed Resource of any other type is replaced. Deleting the old one
   * takes its setting off the secret, and creating the new one puts the
   * changed setting on.
   */
  updatesInPlace(
    resourceTypeName: string,
    current: SimCfnResource,
    updated: SimCfnResource,
  ): boolean {
    return (
      resourceTypeName === secretResourceTypeName &&
      !simCfnSecretsManagerSecretReplaced(current, updated)
    );
  }

  /**
   * Apply a changed AWS::SecretsManager::Secret Resource to the deployed
   * secret.
   */
  async updateInPlace(
    _resourceTypeName: string,
    current: SimCfnResource,
    updated: SimCfnResource,
    context: SimCloudFormationResourceInPlaceUpdateContext,
  ): Promise<object | undefined> {
    return await this.secretUpdater.update(current, updated, context);
  }

  /**
   * Delete a simulated Secrets Manager resource created from a CloudFormation
   * Resource.
   */
  async delete(
    resourceTypeName: string,
    resource: SimCfnResource,
    context: SimCloudFormationResourceDeleteContext,
  ): Promise<void> {
    await simCfnSecretsManagerResourceTypeNamed(
      this.resourceTypes,
      resourceTypeName,
    ).delete(resource, simCfnResourceCallerOptions(context.caller));
  }
}
