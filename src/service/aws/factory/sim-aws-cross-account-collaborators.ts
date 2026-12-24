import { SimRoute53AcmDnsRecords } from "../../acm/validation/sim-route53-acm-dns-records.js";
import { SimCognitoRestApiUserPools } from "../../apigateway/api/authorizer/sim-cognito-rest-api-user-pools.js";
import { SimCognitoHttpApiJwtIssuerKeys } from "../../apigatewayv2/api/authorizer/sim-cognito-http-api-jwt-issuer-keys.js";
import { SimAwsEventBridgeDeliveryTargets } from "../../eventbridge/delivery/sim-aws-event-bridge-delivery-targets.js";
import type { SimEventBridgeElsewhere } from "../../eventbridge/routing/sim-event-bridge-inbound-events.js";
import { SimAwsRekognitionImageObjects } from "../../rekognition/image/s3/sim-aws-rekognition-image-objects.js";
import { SimAwsSchedulerDeliveryTargets } from "../../scheduler/delivery/sim-aws-scheduler-delivery-targets.js";
import { SimAwsStatesTaskTargets } from "../../stepfunctions/task/sim-aws-states-task-targets.js";
import type { SimAwsDefaultCaller } from "../caller/sim-aws-caller.js";
import { SimAwsSecretsManagerRotationFunctions } from "../../secretsmanager/rotation/sim-aws-secrets-manager-rotation-functions.js";
import { SimAwsSecretsManagerSecretOwners } from "../../secretsmanager/sdk/sim-aws-secrets-manager-secret-owners.js";
import type {
  SimAwsAccountRegionContainer,
  SimAwsAccountRegionScope,
} from "../sim-aws-account-region-scope.js";
import type { SimAwsAccountId } from "../sim-aws-account.js";
import type { AwsRegionName } from "../sim-aws-region.js";
import type { SimAws } from "../sim-aws.js";
import type { SimAwsScopedServiceRegistries } from "./sim-aws-scoped-service-registries.js";

/**
 * The DNS a simulated ACM certificate validates against.
 *
 * Certificates validate against Hosted Zones from any simulated Account, as
 * real ACM validates against public DNS, so this reads the whole simulation's
 * Route 53 rather than one scope's.
 */
export function simAwsAcmDnsRecords(
  registries: SimAwsScopedServiceRegistries,
): SimRoute53AcmDnsRecords {
  return new SimRoute53AcmDnsRecords({ route53Registry: registries.route53 });
}

/**
 * The keys a simulated HTTP API's JWT authorizer verifies against.
 *
 * A JWT authorizer can name a user pool in any Account, as a real one can, so
 * this reads the whole simulation's Cognito rather than one scope's.
 */
export function simAwsHttpApiJwtIssuerKeys(
  registries: SimAwsScopedServiceRegistries,
): SimCognitoHttpApiJwtIssuerKeys {
  return new SimCognitoHttpApiJwtIssuerKeys({
    userPoolRegistry: registries.cognito,
  });
}

/**
 * The user pools a simulated REST API's Cognito authorizer verifies against.
 *
 * An authorizer can name a pool in any Account, as a real one can, so this
 * reads the whole simulation's Cognito rather than one scope's.
 */
export function simAwsRestApiUserPools(
  registries: SimAwsScopedServiceRegistries,
): SimCognitoRestApiUserPools {
  return new SimCognitoRestApiUserPools({
    userPoolRegistry: registries.cognito,
  });
}

/**
 * Everywhere a simulated EventBridge rule can deliver.
 *
 * Rules deliver to targets in any Account and Region of the simulation, as real
 * EventBridge delivers across both.
 */
export function simAwsEventBridgeDeliveryTargets(
  simAws: SimAws,
): SimAwsEventBridgeDeliveryTargets {
  return new SimAwsEventBridgeDeliveryTargets({ simAws });
}

/**
 * How a simulated PutEvents reaches a bus its ARN puts in another Account or
 * Region.
 */
export function simAwsEventBridgeElsewhere(
  simAws: SimAws,
): SimEventBridgeElsewhere {
  return ({ accountId, regionName }) =>
    simAws
      .accountRegionScope(
        accountId as SimAwsAccountId,
        regionName as AwsRegionName,
      )
      .eventBridge().inboundEvents;
}

/**
 * Everywhere a simulated Scheduler schedule can invoke.
 *
 * A schedule assumes its execution role in that role's own Account and reaches
 * its target in the target's, which need not be the same one, so this reads the
 * whole simulation rather than one scope.
 */
export function simAwsSchedulerDeliveryTargets(
  simAws: SimAws,
): SimAwsSchedulerDeliveryTargets {
  return new SimAwsSchedulerDeliveryTargets({ simAws });
}

/**
 * Everywhere a simulated state machine's `Task` state can invoke.
 *
 * An execution assumes its state machine's role in that role's own Account and
 * reaches the function in the function's, which need not be the same one, so
 * this reads the whole simulation rather than one scope. A `Task` state naming
 * a function by name alone means one in the state machine's own scope.
 */
export function simAwsStatesTaskTargets(
  simAws: SimAws,
  scope: SimAwsAccountRegionContainer,
): SimAwsStatesTaskTargets {
  return new SimAwsStatesTaskTargets({
    simAws,
    accountRegionScope: scope.accountRegionScope,
  });
}

/**
 * The images a simulated Rekognition detection reads.
 *
 * Real Rekognition reads a Bucket another Account's policy admits it to, so
 * this reads the whole simulation's S3 rather than one scope's.
 */
export function simAwsRekognitionImages(
  simAws: SimAws,
  scope: SimAwsAccountRegionContainer,
): SimAwsRekognitionImageObjects {
  return new SimAwsRekognitionImageObjects({
    simAws,
    accountRegionScope: scope.accountRegionScope,
  });
}

/**
 * What a simulated Secrets Manager reaches outside its own scope.
 *
 * A secret can be rotated by a function in another Account, and an SDK caller
 * can name a secret another Account shares with it.
 */
export function simAwsSecretsManagerCollaborators(
  simAws: SimAws,
  accountRegionScope: SimAwsAccountRegionScope,
  defaultCaller: SimAwsDefaultCaller | undefined,
): {
  readonly rotationFunctions: SimAwsSecretsManagerRotationFunctions;
  readonly secretOwners: SimAwsSecretsManagerSecretOwners;
} {
  return {
    rotationFunctions: new SimAwsSecretsManagerRotationFunctions(simAws),
    secretOwners: new SimAwsSecretsManagerSecretOwners({
      simAws,
      accountRegionScope,
      defaultCaller,
    }),
  };
}
