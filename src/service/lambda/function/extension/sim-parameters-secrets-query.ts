import type { SimGetSecretValueCommandInput } from "../../../secretsmanager/command/value/value.command.js";
import type { SimGetParameterCommandInput } from "../../../ssm/command/parameter/query.command.js";

/**
 * A request the extension answers with 400 Bad Request.
 */
export class SimParametersSecretsBadRequest extends Error {
  public override readonly name = "BadRequest";
}

/**
 * What a request to the extension asks it to read.
 */
export type SimParametersSecretsQuery =
  | {
      readonly service: "ssm";
      readonly input: SimGetParameterCommandInput;
    }
  | {
      readonly service: "secretsmanager";
      readonly input: SimGetSecretValueCommandInput;
    };

/**
 * Read what a request asks for.
 *
 * AWS writes the paths both with and without a trailing slash. Any other path
 * and any method but GET is a bad request.
 */
export function simParametersSecretsQuery(
  request: Request,
): SimParametersSecretsQuery {
  const { pathname, searchParams } = new URL(request.url);

  if (request.method !== "GET") {
    throw new SimParametersSecretsBadRequest(
      `${request.method} is not supported. Use GET.`,
    );
  }

  switch (pathname.replace(/\/$/, "")) {
    case "/systemsmanager/parameters/get": {
      return { service: "ssm", input: parameterInput(searchParams) };
    }
    case "/secretsmanager/get": {
      return { service: "secretsmanager", input: secretInput(searchParams) };
    }
    default: {
      throw new SimParametersSecretsBadRequest(
        `${pathname} is not a path of the AWS Parameters and Secrets Lambda ` +
          "extension",
      );
    }
  }
}

function parameterInput(query: URLSearchParams): SimGetParameterCommandInput {
  refuseUndocumented(query, ["name", "version", "label", "withDecryption"]);

  return {
    Name: `${required(query, "name")}${parameterSelector(query)}`,
    WithDecryption: withDecryption(query),
  };
}

/**
 * The version or label selector GetParameter takes on the end of a name.
 *
 * A request stating both is read by whichever comes first in the URL.
 */
function parameterSelector(query: URLSearchParams): string {
  const selector = [...query].find(([name]) =>
    ["version", "label"].includes(name),
  );

  if (selector === undefined) {
    return "";
  }

  const [name, value] = selector;
  if (value === "" || (name === "version" && !/^\d+$/.test(value))) {
    throw new SimParametersSecretsBadRequest(`"${value}" is not a ${name}`);
  }

  return `:${value}`;
}

function withDecryption(query: URLSearchParams): boolean {
  const value = query.get("withDecryption") ?? "false";

  if (value !== "true" && value !== "false") {
    throw new SimParametersSecretsBadRequest(
      `withDecryption is true or false, not "${value}"`,
    );
  }

  return value === "true";
}

function secretInput(query: URLSearchParams): SimGetSecretValueCommandInput {
  refuseUndocumented(query, ["secretId", "versionStage"]);

  return {
    SecretId: required(query, "secretId"),
    VersionStage: query.get("versionStage") ?? undefined,
  };
}

function required(query: URLSearchParams, name: string): string {
  const value = query.get(name);

  if (value === null || value === "") {
    throw new SimParametersSecretsBadRequest(`${name} is required`);
  }

  return value;
}

/**
 * Refuse a query parameter AWS does not document for the extension.
 *
 * Ignoring one would answer with a value other than the one asked for.
 */
function refuseUndocumented(
  query: URLSearchParams,
  documented: readonly string[],
): void {
  for (const name of query.keys()) {
    if (!documented.includes(name)) {
      throw new SimParametersSecretsBadRequest(
        `${name} is not a documented query parameter here. The documented ` +
          `ones are ${documented.join(", ")}.`,
      );
    }
  }
}
