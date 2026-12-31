import type { SimAws } from "../../../aws/sim-aws.js";
import { simLambdaExecutionCredentials } from "../environment/sim-lambda-execution-credentials.js";
import type { SimParametersSecretsExtension } from "./sim-parameters-secrets-extension.js";
import {
  SimParametersSecretsBadRequest,
  simParametersSecretsQuery,
  type SimParametersSecretsQuery,
} from "./sim-parameters-secrets-query.js";

const tokenHeaderName = "x-aws-parameters-secrets-token";

/**
 * Answers the requests function code sends to the AWS Parameters and Secrets
 * Lambda extension.
 *
 * A read that is not cached goes to the simulated service with no caller. It is
 * authorized as the execution Role, which the invocation is running as.
 */
export class SimParametersSecretsEndpoint {
  readonly #simAws: SimAws;
  readonly #sessionToken = new Map(simLambdaExecutionCredentials).get(
    "AWS_SESSION_TOKEN",
  );

  constructor(simAws: SimAws) {
    this.#simAws = simAws;
  }

  /**
   * Answer one request.
   *
   * AWS documents the token as required and says nothing about how a request
   * without it is refused, nor how a failed read is reported. The statuses here
   * are the simulation's own choice, and the message says what went wrong.
   */
  async answer(
    request: Request,
    extension: SimParametersSecretsExtension,
  ): Promise<Response> {
    if (request.headers.get(tokenHeaderName) !== this.#sessionToken) {
      return this.#refusal(
        401,
        "The X-Aws-Parameters-Secrets-Token header must hold the function's " +
          "AWS_SESSION_TOKEN",
      );
    }

    try {
      return this.#response(200, await this.#body(request, extension));
    } catch (error) {
      return this.#refusal(400, describeFailure(error as Error));
    }
  }

  /**
   * The body for a request, from the cache where it is held there.
   *
   * The path and query are what the extension caches under, so one parameter
   * asked for in two ways is held twice.
   */
  async #body(
    request: Request,
    extension: SimParametersSecretsExtension,
  ): Promise<string> {
    const query = simParametersSecretsQuery(request);
    const { pathname, search } = new URL(request.url);
    const key = `${pathname}${search}`;
    const { cache, settings } = extension;

    const held = cache.find(key);
    if (held !== undefined) {
      return held;
    }

    const body = await this.#read(query, extension);
    const ttlSeconds =
      query.service === "ssm"
        ? settings.parameterTtlSeconds
        : settings.secretTtlSeconds;
    cache.hold(key, body, ttlSeconds);

    return body;
  }

  async #read(
    query: SimParametersSecretsQuery,
    { scope }: SimParametersSecretsExtension,
  ): Promise<string> {
    const services = this.#simAws
      .account(scope.accountId)
      .region(scope.regionName);

    if (query.service === "ssm") {
      const { Parameter } = await services
        .ssm()
        .getParameter({ input: query.input });

      return JSON.stringify({ Parameter });
    }

    const secret = await services
      .secretsManager()
      .getSecretValue({ input: query.input });

    // JSON leaves out the members set to undefined.
    return JSON.stringify({
      ...secret,
      $metadata: undefined,
      SecretBinary:
        secret.SecretBinary &&
        Buffer.from(secret.SecretBinary).toString("base64"),
    });
  }

  #refusal(status: number, message: string): Response {
    return this.#response(status, JSON.stringify({ message }));
  }

  #response(status: number, body: string): Response {
    return new Response(body, {
      status,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        date: this.#simAws.now().toUTCString(),
      },
    });
  }
}

function describeFailure(error: Error): string {
  return error instanceof SimParametersSecretsBadRequest
    ? error.message
    : `${error.name}: ${error.message}`;
}
