import type {
  BackgroundCompleter,
  BackgroundScheduler,
} from "../../../util/background/background.js";
import type { SimAwsAccountRegionContainer } from "../sim-aws-account-region-scope.js";
import type { SimAws } from "../sim-aws.js";
import type { SimAwsDefaultCaller } from "../caller/sim-aws-caller.js";
import type { SimAwsAmbientCaller } from "../caller/sim-aws-ambient-caller.js";
import {
  simAwsEventBridgeDeliveryTargets,
  simAwsEventBridgeElsewhere,
  simAwsRekognitionImages,
  simAwsSchedulerDeliveryTargets,
  simAwsSecretsManagerCollaborators,
  simAwsStatesTaskTargets,
} from "./sim-aws-cross-account-collaborators.js";
import { SimCloudFormation } from "../../cloudformation/index.js";
import { SimCloudWatch } from "../../cloudwatch/index.js";
import { simAwsCloudWatchCollaborators } from "./sim-aws-cloudwatch-collaborators.js";
import { SimCognitoIdentityProvider } from "../../cognito/index.js";
import { SimEcs } from "../../ecs/index.js";
import { simAwsCognitoEmailSenders } from "../../cognito/user-pool/message/sim-aws-cognito-email-senders.js";
import { simAwsCognitoTriggerFunctions } from "../../cognito/user-pool/trigger/sim-aws-cognito-trigger-functions.js";
import { SimEventBridge } from "../../eventbridge/index.js";
import type { SimIamRegistry } from "../../iam/registry/sim-iam-registry.js";
import { SimLambda } from "../../lambda/index.js";
import { SimLogs } from "../../logs/index.js";
import { simAwsLogsCollaborators } from "./sim-aws-logs-collaborators.js";
import type { SimLambdaUrlRegistry } from "../../lambda/registry/sim-lambda-url-registry.js";
import { SimPersonalize } from "../../personalize/index.js";
import { SimRekognition } from "../../rekognition/index.js";
import { SimS3 } from "../../s3/sim-s3.js";
import { SimScheduler } from "../../scheduler/index.js";
import { SimSecretsManager } from "../../secretsmanager/index.js";
import { SimAwsSesEventDeliveries } from "../../ses/event/delivery/sim-aws-ses-event-deliveries.js";
import { SimSesV2 } from "../../ses/index.js";
import { SimStepFunctions } from "../../stepfunctions/index.js";
import { SimS3StatesDefinitionStore } from "../../stepfunctions/definition/store/sim-s3-states-definition-store.js";
import { simAwsEcsCollaborators } from "./sim-aws-ecs-collaborators.js";
import { simAwsLambdaCollaborators } from "./sim-aws-lambda-collaborators.js";
import { simAwsS3NotificationDestinations } from "./sim-aws-s3-notification-destinations.js";
import { SimSns } from "../../sns/index.js";
import { simAwsSnsDeliveryEndpoints } from "../../sns/delivery/sim-aws-sns-delivery-endpoints.js";
import { SimSts } from "../../sts/sim-sts.js";
import { SimWafV2 } from "../../wafv2/index.js";
import { SimAwsWafProtectedResources } from "../../wafv2/association/sim-aws-waf-protected-resources.js";
import type { SimAwsMessageLog } from "../message/sim-aws-message-log.js";
import type { SimAwsAccountServiceCache } from "./sim-aws-account-service-cache.js";
import type { SimAwsScopedServiceProperties } from "./sim-aws-scoped-service-properties.js";
import type { SimAwsScopedServiceRegistries } from "./sim-aws-scoped-service-registries.js";

interface SimAwsAccountRegionServiceBuilderProperties {
  readonly simAws: SimAws;
  readonly background: BackgroundScheduler & BackgroundCompleter;
  readonly registries: SimAwsScopedServiceRegistries;
  readonly iamRegistry: SimIamRegistry;
  readonly lambdaUrlRegistry: SimLambdaUrlRegistry;
  readonly accountServices: SimAwsAccountServiceCache;
  readonly messageLog: SimAwsMessageLog;

  /**
   * The caller this simulation attributes a request naming none to.
   */
  readonly defaultCaller?: SimAwsDefaultCaller | undefined;

  /**
   * Where a request naming no caller looks before the default.
   */
  readonly ambientCaller?: SimAwsAmbientCaller | undefined;
}

/**
 * Builder for simulated AWS services scoped to one Account and Region.
 *
 * SimAwsServiceFactory owns the top-level policy of which scope a service
 * belongs to. This class is the half of that split holding the services whose
 * AWS state is scoped to an account/region pair, as SimAwsAccountServiceCache
 * is the half holding the services scoped to a whole account.
 *
 * A service whose wiring says nothing but which scope it is in belongs in
 * SimAwsSelfContainedServiceBuilder instead, so what is left here is the
 * services that reach for something outside their own scope.
 *
 * Nothing is cached here, which is the point of the split: a service in this
 * class is built fresh for the scope that asks for it, because on real AWS its
 * state does not cross a Region boundary. Each build method is therefore just
 * the wiring for one service, and says in its own doc comment what makes that
 * service Region-scoped.
 *
 * Services here reach account-scoped ones, IAM above all, through the same
 * account cache the factory uses, so a Region's services decide against the
 * one IAM its Account owns.
 */
export class SimAwsAccountRegionServiceBuilder {
  private readonly simAws: SimAws;
  private readonly background: BackgroundScheduler & BackgroundCompleter;
  private readonly registries: SimAwsScopedServiceRegistries;
  private readonly iamRegistry: SimIamRegistry;
  private readonly lambdaUrlRegistry: SimLambdaUrlRegistry;
  private readonly accountServices: SimAwsAccountServiceCache;
  private readonly messageLog: SimAwsMessageLog;
  private readonly defaultCaller?: SimAwsDefaultCaller | undefined;
  private readonly ambientCaller?: SimAwsAmbientCaller | undefined;

  constructor(properties: SimAwsAccountRegionServiceBuilderProperties) {
    this.simAws = properties.simAws;
    this.background = properties.background;
    this.registries = properties.registries;
    this.iamRegistry = properties.iamRegistry;
    this.lambdaUrlRegistry = properties.lambdaUrlRegistry;
    this.accountServices = properties.accountServices;
    this.messageLog = properties.messageLog;
    this.defaultCaller = properties.defaultCaller;
    this.ambientCaller = properties.ambientCaller;
  }

  /** Create simulated ACM for an Account Region scope. */
  /** Create simulated CloudFormation for an Account Region scope. */
  createCloudFormation(scope: SimAwsAccountRegionContainer): SimCloudFormation {
    return new SimCloudFormation({
      ...this.scoped(scope),
      simAws: this.simAws,
    });
  }

  /**
   * Create simulated CloudWatch metrics and alarms for an Account Region
   * scope.
   *
   * Metrics are Region-scoped on real AWS: a metric published in one Region is
   * invisible from another, and there is no ARN by which to reach one across
   * the boundary. An alarm's SNS topic has to be in that Region too, which is
   * what this reaches the rest of the simulation for.
   */
  createCloudWatch(scope: SimAwsAccountRegionContainer): SimCloudWatch {
    return new SimCloudWatch({
      ...this.scoped(scope),
      ...simAwsCloudWatchCollaborators(this.simAws, scope.accountRegionScope),
    });
  }

  /**
   * Create simulated Cognito user pools for an Account Region scope.
   *
   * User pools are Region-scoped on real AWS: a pool id names its Region, and
   * a pool cannot be reached from another one.
   */
  createCognitoIdentityProvider(
    scope: SimAwsAccountRegionContainer,
  ): SimCognitoIdentityProvider {
    return new SimCognitoIdentityProvider({
      ...this.scoped(scope),
      userPoolRegistry: this.registries.cognito,
      domainRegistry: this.registries.cognitoDomains,
      triggerFunctions: simAwsCognitoTriggerFunctions(this.simAws),
      // A pool's SourceArn names its own Region, which need not be this one,
      // so the SES it sends through comes from the whole simulation.
      emailSenders: simAwsCognitoEmailSenders(this.simAws),
      messageLog: this.messageLog,
      // A web ACL protecting a pool is in the same Account and Region as the
      // pool, as it is on AWS, so this scope's own WAFv2 is the one to ask.
      webAcls: scope.wafV2().protection(),
      // A pool's AWS/Cognito metrics belong to the Account and Region it is
      // in, the way every metric does.
      metrics: scope.cloudWatch().serviceWriter(),
    });
  }

  /** Create simulated ECS for an Account Region scope. */
  createEcs(scope: SimAwsAccountRegionContainer): SimEcs {
    return new SimEcs({
      ...this.scoped(scope),
      ...simAwsEcsCollaborators(this.simAws, scope),
    });
  }

  /**
   * Create simulated EventBridge for an Account Region scope.
   *
   * Event buses are Region-scoped on real AWS: a bus ARN names its Region, and
   * an event put in one Region reaches no rule in another.
   */
  createEventBridge(scope: SimAwsAccountRegionContainer): SimEventBridge {
    return new SimEventBridge({
      ...this.scoped(scope),
      deliveryTargets: simAwsEventBridgeDeliveryTargets(this.simAws),
      elsewhere: simAwsEventBridgeElsewhere(this.simAws),
    });
  }

  /** Create simulated CloudWatch Logs for an Account Region scope. */
  createLogs(scope: SimAwsAccountRegionContainer): SimLogs {
    return new SimLogs({
      ...this.scoped(scope),
      ...simAwsLogsCollaborators(this.simAws, scope.accountRegionScope),
    });
  }

  /** Create simulated Lambda for an Account Region scope. */
  createLambda(scope: SimAwsAccountRegionContainer): SimLambda {
    return new SimLambda({
      ...this.scoped(scope),
      random: this.simAws.random,
      ...simAwsLambdaCollaborators({
        simAws: this.simAws,
        scope,
        urlRegistry: this.lambdaUrlRegistry,
        registries: this.registries,
      }),
    });
  }

  /** Create simulated Personalize for an Account Region scope. */
  createPersonalize(scope: SimAwsAccountRegionContainer): SimPersonalize {
    return new SimPersonalize({
      accountRegionScope: scope.accountRegionScope,
      iam: this.accountServices.createIam(scope),
      background: this.background,
    });
  }

  /**
   * Create simulated Rekognition for an Account Region scope.
   *
   * Rekognition is Region-scoped because the results declared against it are:
   * a detection made in one Region is answered by that Region's rules.
   */
  createRekognition(scope: SimAwsAccountRegionContainer): SimRekognition {
    return new SimRekognition({
      accountRegionScope: scope.accountRegionScope,
      iam: this.accountServices.createIam(scope),
      background: this.background,
      images: simAwsRekognitionImages(this.simAws, scope),
    });
  }

  /**
   * Create simulated S3 for an Account Region scope.
   *
   * Bucket event notification destinations are resolved when a configuration
   * is applied or an event is delivered, never here. Simulated Lambda already
   * reaches this scope's simulated S3 as it is built, for function code in a
   * Bucket, so building S3 by reaching for Lambda would be a cycle: the memo
   * only records a service once its factory has returned, and has no
   * re-entrancy guard. That holds for a service that would not close the cycle
   * today as well, since a later one could.
   */
  createS3(scope: SimAwsAccountRegionContainer): SimS3 {
    return new SimS3({
      accountRegionScope: scope.accountRegionScope,
      s3GlobalRegistry: this.registries.s3,
      iam: this.accountServices.createIam(scope),
      background: this.background,
      notificationDestinations: simAwsS3NotificationDestinations(this.simAws),
    });
  }

  /**
   * Create simulated Secrets Manager for an Account Region scope.
   *
   * Secret values are encrypted through that same scope's simulated KMS. A
   * rotation function and a secret shared from another Account can each be
   * outside the scope, and come from the whole simulation.
   */
  createSecretsManager(scope: SimAwsAccountRegionContainer): SimSecretsManager {
    return new SimSecretsManager({
      ...this.scoped(scope),
      ...simAwsSecretsManagerCollaborators(
        this.simAws,
        scope.accountRegionScope,
        this.defaultCaller,
      ),
      kms: scope.kms(),
    });
  }

  /**
   * Create simulated SES for an Account Region scope.
   *
   * Identities are Region-scoped on real SES: verifying an address in one
   * Region verifies nothing in another, and a message sent through one Region
   * is invisible from the next. Each message it accepts is announced to the
   * simulation-wide message log, where a local server picks it up to print.
   */
  createSesV2(scope: SimAwsAccountRegionContainer): SimSesV2 {
    return new SimSesV2({
      ...this.scoped(scope),
      messageLog: this.messageLog,
      eventDeliveries: new SimAwsSesEventDeliveries({
        simAws: this.simAws,
        accountRegionScope: scope.accountRegionScope,
      }),
    });
  }

  /**
   * Create simulated SNS for an Account Region scope.
   *
   * Topics are Region-scoped on real AWS: a topic ARN names the Region. Where a
   * subscription delivers is not, since real SNS delivers to a queue or function
   * in any Account or Region, so the endpoints come from the whole simulation
   * and are resolved on delivery rather than here.
   */
  createSns(scope: SimAwsAccountRegionContainer): SimSns {
    const endpoints = simAwsSnsDeliveryEndpoints({ simAws: this.simAws });

    return new SimSns({
      ...this.scoped(scope),
      deliveryEndpoints: endpoints,
      messageLog: this.messageLog,
    });
  }

  /**
   * Create simulated Step Functions for an Account Region scope.
   *
   * State machines are Region-scoped on real AWS: a state machine ARN names
   * the Region, and one cannot be reached from another. A `Task` state
   * invokes a function in any Account and Region of the simulation, as a real
   * execution does, so the functions it can reach come from the whole
   * simulation rather than from this scope.
   *
   * A `DefinitionS3Location` on a CloudFormation Resource is read from this
   * scope's own simulated S3, which is where the CDK assets publisher put a
   * definition file staged in a cloud assembly.
   */
  createStepFunctions(scope: SimAwsAccountRegionContainer): SimStepFunctions {
    return new SimStepFunctions({
      ...this.scoped(scope),
      taskTargets: simAwsStatesTaskTargets(this.simAws, scope),
      definitions: new SimS3StatesDefinitionStore({ s3: scope.s3() }),
    });
  }

  /** Create simulated EventBridge Scheduler for an Account Region scope. */
  createScheduler(scope: SimAwsAccountRegionContainer): SimScheduler {
    return new SimScheduler({
      ...this.scoped(scope),
      deliveryTargets: simAwsSchedulerDeliveryTargets(this.simAws),
      random: this.simAws.random,
    });
  }

  /**
   * Create simulated WAFv2 for an Account Region scope.
   *
   * Web ACLs are Region-scoped on real AWS, and the `CLOUDFRONT` scope is held
   * in `us-east-1` because CloudFront is global. It reaches outside itself for
   * the resources an association can name: a stage ARN carries no Account, so
   * the resource it names is looked for in this same scope.
   */
  createWafV2(scope: SimAwsAccountRegionContainer): SimWafV2 {
    return new SimWafV2({
      ...this.scoped(scope),
      protectedResources: new SimAwsWafProtectedResources({
        simAws: this.simAws,
        accountRegionScope: scope.accountRegionScope,
      }),
    });
  }

  /** Create simulated STS for an Account/Region scope. */
  createSts(scope: SimAwsAccountRegionContainer): SimSts {
    this.accountServices.createIam(scope);

    return new SimSts({
      accountRegionScope: scope.accountRegionScope,
      background: this.background,
      iamResolver: this.iamRegistry,
      defaultCaller: this.defaultCaller,
      ambientCaller: this.ambientCaller,
    });
  }

  /**
   * The collaborators every service built here takes.
   */
  private scoped(
    scope: SimAwsAccountRegionContainer,
  ): SimAwsScopedServiceProperties {
    return this.accountServices.scopedServiceProperties(scope);
  }
}
