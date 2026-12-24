/**
 * What a rotation test needs before it can rotate anything: a secret, a
 * function that follows the rotation protocol, and the permission that lets
 * Secrets Manager invoke it.
 */

import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";
import {
  CreateSecretCommand,
  DescribeSecretCommand,
  PutSecretValueCommand,
  RotateSecretCommand,
  type RotationRulesType,
  UpdateSecretVersionStageCommand,
} from "@aws-sdk/client-secrets-manager";
import { assertNonNullable } from "@kensio/smartass";
import { AsyncMappedFactory } from "@kensio/part-factory";

import { SimAws } from "../../src/service/aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../../src/service/lambda/function/code/lambda-zip-file-input.js";
import { SimFixedClock } from "../../src/util/clock/sim-clock.js";
import type {
  SimSecretsManager,
  SimSecretsManagerRotationEvent,
  SimSecretsManagerSecret,
} from "../../src/service/secretsmanager/index.js";
import { executionRoleArn } from "../lambda/execution-role.js";

export const rotationFunctionName = "secret-rotator";

type RotationHandler = (
  event: SimSecretsManagerRotationEvent,
) => Promise<void> | void;

/**
 * The part of the rotation protocol that has to happen for a secret to rotate.
 *
 * createSecret writes a value named after the token, and finishSecret makes it
 * current. The other two steps belong to whatever the secret is for.
 */
export async function followRotationProtocol(
  simAws: SimAws,
  event: SimSecretsManagerRotationEvent,
): Promise<void> {
  const secretsManager = simAws.secretsManager();

  if (event.Step === "createSecret") {
    await secretsManager.putSecretValue(
      new PutSecretValueCommand({
        SecretId: event.SecretId,
        ClientRequestToken: event.ClientRequestToken,
        SecretString: `rotated-${event.ClientRequestToken}`,
        VersionStages: ["AWSPENDING"],
        RotationToken: event.RotationToken,
      }),
    );

    return;
  }

  if (event.Step !== "finishSecret") {
    return;
  }

  const described = await secretsManager.describeSecret(
    new DescribeSecretCommand({ SecretId: event.SecretId }),
  );
  const current = Object.entries(described.VersionIdsToStages ?? {}).find(
    ([, stages]) => stages.includes("AWSCURRENT"),
  );

  await secretsManager.updateSecretVersionStage(
    new UpdateSecretVersionStageCommand({
      SecretId: event.SecretId,
      VersionStage: "AWSCURRENT",
      MoveToVersionId: event.ClientRequestToken,
      RemoveFromVersionId: current?.[0],
    }),
  );
}

interface RotatableSecretInput {
  readonly simAws: SimAws;

  /** Whether the function's policy lets Secrets Manager invoke it. */
  readonly permitted: boolean;

  /** What the function does as well as following the protocol. */
  readonly onStep: RotationHandler;

  /** What the function does in place of following the protocol. */
  readonly handler: RotationHandler | undefined;
}

/**
 * A secret and the function that rotates it, with rotation not yet turned on.
 */
export interface RotatableSecret {
  readonly simAws: SimAws;
  readonly secretsManager: SimSecretsManager;
  readonly secret: SimSecretsManagerSecret;
  readonly functionArn: string;

  /** Every event the function has been invoked with. */
  readonly events: readonly SimSecretsManagerRotationEvent[];
}

/**
 * Makes a secret with a rotation function, in its own simulated AWS unless it
 * is given one.
 */
export const rotatableSecretFactory = new AsyncMappedFactory<
  RotatableSecretInput,
  RotatableSecret
>(
  () => ({
    simAws: new SimAws(),
    permitted: true,
    onStep: (): void => {
      // Following the protocol is all most tests need.
    },
    handler: undefined,
  }),
  async ({ simAws, permitted, onStep, handler }) => {
    const secretsManager = simAws.secretsManager();
    const events: SimSecretsManagerRotationEvent[] = [];

    await secretsManager.createSecret(
      new CreateSecretCommand({ Name: "db/login", SecretString: "original" }),
    );
    const secret = secretsManager.findSecret("db/login");
    assertNonNullable(secret);

    const created = await simAws.lambda().createFunction(
      new CreateFunctionCommand({
        FunctionName: rotationFunctionName,
        Role: await executionRoleArn(simAws, {
          roleName: "SecretRotatorRole",
          action: "secretsmanager:*",
          resource: "*",
        }),
        Code: {
          ZipFile: makeLambdaZipFileInput(
            async (event: SimSecretsManagerRotationEvent) => {
              events.push(event);
              await onStep(event);
              await (handler === undefined
                ? followRotationProtocol(simAws, event)
                : handler(event));
            },
          ),
        },
      }),
    );
    assertNonNullable(created.FunctionArn);

    if (permitted) {
      await simAws.lambda().addPermission(
        new AddPermissionCommand({
          FunctionName: rotationFunctionName,
          StatementId: "AllowSecretsManager",
          Action: "lambda:InvokeFunction",
          Principal: "secretsmanager.amazonaws.com",
          SourceArn: secret.arn.value,
          SourceAccount: simAws.defaultAccountId,
        }),
      );
    }

    await simAws.backgroundTasksComplete();

    return {
      simAws,
      secretsManager,
      secret,
      functionArn: created.FunctionArn,
      events,
    };
  },
);

const scheduledFrom = new Date("2026-03-10T09:30:00Z");

/**
 * Turn rotation on without rotating, so that every value seen afterwards came
 * from a schedule.
 */
export async function scheduledRotation(
  rules: RotationRulesType,
  onStep?: () => void,
): Promise<RotatableSecret> {
  const rotatable = await rotatableSecretFactory.make({
    simAws: new SimAws({ clock: new SimFixedClock(scheduledFrom) }),
    ...(onStep !== undefined && { onStep }),
  });
  await rotatable.secretsManager.rotateSecret(
    new RotateSecretCommand({
      SecretId: "db/login",
      RotationLambdaARN: rotatable.functionArn,
      RotationRules: rules,
      RotateImmediately: false,
    }),
  );
  await rotatable.simAws.backgroundTasksComplete();

  return rotatable;
}

/**
 * When the next rotation of the secret can happen at the latest.
 */
export async function nextRotationDate(
  rotatable: RotatableSecret,
): Promise<string | undefined> {
  const described = await rotatable.secretsManager.describeSecret(
    new DescribeSecretCommand({ SecretId: "db/login" }),
  );

  return described.NextRotationDate?.toISOString();
}

/**
 * How many rotations have reached their last step.
 */
export function rotationCount(rotatable: RotatableSecret): number {
  return rotatable.events.filter((event) => event.Step === "finishSecret")
    .length;
}
