import type { BackgroundScheduler } from "../../util/background/background.js";
import type { SimAwsAccountRegionScope } from "../aws/sim-aws-account-region-scope.js";
import { simAwsAccountRegionScopeFactory } from "../aws/sim-aws-account-region-scope.factory.js";
import type { SimIamInterServiceAuthZ } from "../iam/authorize/sim-iam-inter-service-auth-z.js";
import { simIamInRegion } from "../iam/authorize/sim-iam-region-auth-z.js";
import { SimKms } from "../kms/index.js";
import { SimSsmAuthorizer } from "./command/authorize/sim-ssm-authorizer.js";
import { SimSsmDeleteParameterCommands } from "./command/parameter/sim-ssm-delete-parameter-commands.js";
import { SimSsmDescribeParameters } from "./command/parameter/sim-ssm-describe-parameters.js";
import { SimSsmGetParameterCommands } from "./command/parameter/sim-ssm-get-parameter-commands.js";
import { SimSsmGetParameterHistory } from "./command/parameter/sim-ssm-get-parameter-history.js";
import { SimSsmGetParametersByPath } from "./command/parameter/sim-ssm-get-parameters-by-path.js";
import { SimSsmLabelCommands } from "./command/parameter/sim-ssm-label-commands.js";
import { SimSsmPutParameter } from "./command/parameter/sim-ssm-put-parameter.js";
import { SimSsmTagCommands } from "./command/parameter/sim-ssm-tag-commands.js";
import type { SimSsmEventBus } from "./event/sim-ssm-event-bus.js";
import { SimSsmParameterEvents } from "./event/sim-ssm-parameter-events.js";
import type { SimSsmSecretStore } from "./parameter/secret/sim-ssm-secret-store.js";
import { SimSsmParameterPolicySchedule } from "./parameter/policy/sim-ssm-parameter-policy-schedule.js";
import { SimSsmParameterEncryption } from "./parameter/sim-ssm-parameter-encryption.js";
import type { SimSsmKmsCrypto } from "./parameter/sim-ssm-kms-crypto.js";
import { SimSsmParameterStore } from "./parameter/sim-ssm-parameter-store.js";
import { simSsmTagConditionIam } from "./parameter/sim-ssm-resource-tags.js";
import { SimSsmParameterWriter } from "./parameter/sim-ssm-parameter-writer.js";

/**
 * How one simulated SSM is put together.
 */
export interface SimSsmProperties {
  readonly accountRegionScope?: SimAwsAccountRegionScope;
  readonly iam?: SimIamInterServiceAuthZ;
  readonly background?: BackgroundScheduler;

  /**
   * The simulated KMS that SecureString values are encrypted through. One is
   * created for this scope when none is supplied, so a standalone SimSsm still
   * encrypts rather than quietly storing secrets in the clear.
   */
  readonly kms?: SimSsmKmsCrypto;

  /**
   * Finds the event bus Parameter Store's events go to. A standalone SimSsm
   * has none, and its events go nowhere.
   */
  readonly eventBridge?: () => SimSsmEventBus;

  /**
   * Finds the Secrets Manager that `/aws/reference/secretsmanager/` names are
   * read from. A standalone SimSsm has none, and finds no secret.
   */
  readonly secretsManager?: () => SimSsmSecretStore;
}

/**
 * The commands of one simulated SSM scope, over the parameters they share.
 */
export class SimSsmCommands {
  public readonly parameters = new SimSsmParameterStore();
  public readonly put: SimSsmPutParameter;
  public readonly read: SimSsmGetParameterCommands;
  public readonly path: SimSsmGetParametersByPath;
  public readonly history: SimSsmGetParameterHistory;
  public readonly describe: SimSsmDescribeParameters;
  public readonly labels: SimSsmLabelCommands;
  public readonly deletion: SimSsmDeleteParameterCommands;
  public readonly tags: SimSsmTagCommands;

  constructor(
    properties: SimSsmProperties & { readonly background: BackgroundScheduler },
  ) {
    const {
      accountRegionScope = simAwsAccountRegionScopeFactory.make(),
      background,
    } = properties;
    const iam = simIamInRegion(properties.iam, accountRegionScope.regionName);
    const { kms = new SimKms({ accountRegionScope, iam, background }) } =
      properties;
    const events = new SimSsmParameterEvents({
      background,
      eventBridge: properties.eventBridge,
    });
    const shared = {
      accountRegionScope,
      authorizer: new SimSsmAuthorizer({
        iam: simSsmTagConditionIam(iam, this.parameters),
        accountRegionScope,
      }),
      encryption: new SimSsmParameterEncryption({ kms }),
      events,
      parameters: this.parameters,
    };

    this.put = new SimSsmPutParameter({
      ...shared,
      writer: new SimSsmParameterWriter({
        ...shared,
        clock: background,
        policies: new SimSsmParameterPolicySchedule({ ...shared, background }),
      }),
    });
    this.read = new SimSsmGetParameterCommands({
      ...shared,
      secretsManager: properties.secretsManager,
    });
    this.path = new SimSsmGetParametersByPath(shared);
    this.history = new SimSsmGetParameterHistory(shared);
    this.describe = new SimSsmDescribeParameters(shared);
    this.labels = new SimSsmLabelCommands(shared);
    this.deletion = new SimSsmDeleteParameterCommands(shared);
    this.tags = new SimSsmTagCommands(shared);
  }
}
