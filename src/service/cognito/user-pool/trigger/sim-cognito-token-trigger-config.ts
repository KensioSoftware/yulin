import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";
import { isRecord } from "../../../../util/type-guard/record.js";

/**
 * The event versions a `PreTokenGeneration` function can be sent.
 *
 * V1_0 customises the id token, V2_0 the access token as well, and V3_0 also
 * runs for the tokens an application gets for itself.
 */
export type SimCognitoTokenTriggerVersion = "V1_0" | "V2_0" | "V3_0";

const tokenTriggerVersions: ReadonlySet<unknown> =
  new Set<SimCognitoTokenTriggerVersion>(["V1_0", "V2_0", "V3_0"]);

/**
 * A `PreTokenGenerationConfig`, as a request writes it and a described pool
 * reports it.
 *
 * https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_PreTokenGenerationVersionConfigType.html
 */
export interface SimCognitoTokenTriggerConfigType {
  readonly LambdaArn: string;
  readonly LambdaVersion: SimCognitoTokenTriggerVersion;
}

function isVersion(value: unknown): value is SimCognitoTokenTriggerVersion {
  return tokenTriggerVersions.has(value);
}

/**
 * Read the `PreTokenGenerationConfig` a request carries, or refuse.
 */
export function readSimCognitoTokenTriggerConfig(
  value: unknown,
  operation: string,
): SimCognitoTokenTriggerConfigType {
  const config = isRecord(value) ? value : {};
  const functionArn = config["LambdaArn"];
  if (typeof functionArn !== "string" || functionArn === "") {
    throw new SimCognitoInvalidParameterException(
      `${operation} LambdaConfig PreTokenGenerationConfig LambdaArn must be ` +
        `the ARN of the function the trigger invokes`,
    );
  }

  const version = config["LambdaVersion"];

  if (!isVersion(version)) {
    throw new SimCognitoInvalidParameterException(
      `${operation} LambdaConfig PreTokenGenerationConfig LambdaVersion ` +
        `'${String(version)}' must be one of ${[...tokenTriggerVersions].join(
          ", ",
        )}`,
    );
  }

  return { LambdaArn: functionArn, LambdaVersion: version };
}
