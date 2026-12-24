/**
 * A secret asking to reach its rotation function.
 *
 * The function's resource policy can name the secret as the source ARN and
 * its Account as the source Account.
 */
export interface SimSecretsManagerRotationFunctionRequest {
  readonly functionArn: string;
  readonly secretArn: string;
  readonly accountId: string;
}

/**
 * The event Secrets Manager invokes a rotation function with.
 */
export interface SimSecretsManagerRotationEvent {
  readonly Step: SimSecretsManagerRotationStep;
  readonly SecretId: string;
  readonly ClientRequestToken: string;
  readonly RotationToken: string;
}

/**
 * The steps of a rotation. The function is invoked once for each, in order.
 */
export const simSecretsManagerRotationSteps = [
  "createSecret",
  "setSecret",
  "testSecret",
  "finishSecret",
] as const;

export type SimSecretsManagerRotationStep =
  (typeof simSecretsManagerRotationSteps)[number];

/**
 * The part of simulated Lambda that rotating a secret needs.
 */
export interface SimSecretsManagerRotationFunctions {
  /**
   * Whether the simulation holds a function with this ARN.
   */
  has(functionArn: string): boolean;

  /**
   * Whether the function's resource policy lets Secrets Manager invoke it.
   */
  allows(request: SimSecretsManagerRotationFunctionRequest): boolean;

  /**
   * Invoke the function for one step, settling when its handler does.
   */
  invoke(
    functionArn: string,
    event: SimSecretsManagerRotationEvent,
  ): Promise<void>;
}

/**
 * The rotation functions of a SimSecretsManager constructed on its own, which
 * has no simulated Lambda to reach.
 */
export class SimSecretsManagerNoRotationFunctions implements SimSecretsManagerRotationFunctions {
  /**
   * There are no functions to hold.
   */
  has(): boolean {
    return false;
  }

  /**
   * No function is there to allow anything.
   */
  allows(): boolean {
    return false;
  }

  /**
   * Refuse the invocation.
   */
  invoke(functionArn: string): Promise<void> {
    return Promise.reject(
      new Error(
        `${functionArn} cannot be reached from a SimSecretsManager built ` +
          `without simulated Lambda. Reach Secrets Manager through SimAws.`,
      ),
    );
  }
}
