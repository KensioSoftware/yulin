import { isRecord } from "../../../../util/type-guard/record.js";
import { SimCognitoOAuthError } from "../../error/sim-cognito-oauth.error.js";

function parsed(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function isStringRecord(
  value: unknown,
): value is Readonly<Record<string, string>> {
  return (
    isRecord(value) &&
    Object.values(value).every((entry) => typeof entry === "string")
  );
}

/**
 * The `aws_client_metadata` a token request carries, which is a JSON object of
 * strings that reaches a `V3_0` token trigger.
 */
export function readSimCognitoClientMetadata(
  value = "",
): Readonly<Record<string, string>> | undefined {
  if (value === "") {
    return undefined;
  }

  const metadata = parsed(value);

  if (!isStringRecord(metadata)) {
    throw new SimCognitoOAuthError({
      code: "invalid_request",
      description: "aws_client_metadata must be a JSON object of strings",
      redirectable: false,
    });
  }

  return metadata;
}
