import { isRecord } from "../../../../util/type-guard/record.js";
import { SimCognitoOAuthError } from "../../error/sim-cognito-oauth.error.js";

function parsed(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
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

  if (!isRecord(metadata)) {
    throw new SimCognitoOAuthError({
      code: "invalid_request",
      description: "aws_client_metadata must be a JSON object",
      redirectable: false,
    });
  }

  return Object.fromEntries(
    Object.entries(metadata).map(([name, entry]) => [name, String(entry)]),
  );
}
