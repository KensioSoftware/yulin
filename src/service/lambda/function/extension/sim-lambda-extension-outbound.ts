import type { SimAws } from "../../../aws/sim-aws.js";
import {
  simLambdaHttpPort,
  type SimLambdaOutboundHttp,
} from "../outbound/sim-lambda-outbound-http.js";
import { runningSimParametersSecretsExtension } from "./sim-lambda-function-extension.js";
import type { SimParametersSecretsExtension } from "./sim-parameters-secrets-extension.js";
import { SimParametersSecretsEndpoint } from "./sim-parameters-secrets-endpoint.js";

interface SimLambdaExtensionOutboundProperties {
  readonly simAws: SimAws;

  /** What answers every request not addressed to the extension. */
  readonly outbound: SimLambdaOutboundHttp;
}

/**
 * Answers what function code sends to an extension on its own `localhost`,
 * and passes on everything else.
 *
 * Any other port of `localhost` is left to the network, where a test may be
 * running a server of its own.
 */
export class SimLambdaExtensionOutbound implements SimLambdaOutboundHttp {
  readonly #outbound: SimLambdaOutboundHttp;
  readonly #endpoint: SimParametersSecretsEndpoint;

  constructor(properties: SimLambdaExtensionOutboundProperties) {
    this.#outbound = properties.outbound;
    this.#endpoint = new SimParametersSecretsEndpoint(properties.simAws);
  }

  serves(hostname: string, httpPort?: number): boolean {
    return (
      extensionAt(hostname, httpPort) !== undefined ||
      this.#outbound.serves(hostname, httpPort)
    );
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const extension = extensionAt(url.hostname, simLambdaHttpPort(url));

    return extension === undefined
      ? await this.#outbound.fetch(request)
      : await this.#endpoint.answer(request, extension);
  }
}

function extensionAt(
  hostname: string,
  httpPort: number | undefined,
): SimParametersSecretsExtension | undefined {
  const extension = runningSimParametersSecretsExtension();

  return extension?.listensOn(hostname, httpPort) === true
    ? extension
    : undefined;
}
