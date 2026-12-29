import { simHttpApiIdentityValue } from "../../api/authorizer/identity/sim-http-api-identity-source.js";
import { SimApiGatewayV2Unsimulated } from "../../error/sim-api-gateway-v2.error.js";

/**
 * What an identity source reads its value out of.
 */
export interface SimWebSocketIdentityInput {
  /** The upgrade request. */
  readonly request: Request;
  readonly stageVariables: Readonly<Record<string, string>>;
}

type SimWebSocketIdentityReader = (
  input: SimWebSocketIdentityInput,
  name: string,
) => string | null | undefined;

/**
 * The places an identity source can name, with the names each one takes. A
 * header is named by an RFC 9110 token.
 */
const places: readonly (readonly [RegExp, SimWebSocketIdentityReader])[] = [
  [
    /^route\.request\.header\.([!#$%&'*+.^_`|~\w-]+)$/u,
    ({ request }, name): string | null => request.headers.get(name),
  ],
  [
    /^route\.request\.querystring\.([^\s,]+)$/u,
    ({ request }, name): string | undefined =>
      new URL(request.url).searchParams.getAll(name).at(-1),
  ],
  [
    /^stageVariables\.(\w+)$/u,
    ({ stageVariables }, name): string | undefined =>
      new Map(Object.entries(stageVariables)).get(name),
  ],
];

/**
 * Something a WebSocket API authorizer needs a client to have before it
 * invokes its function.
 *
 * https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-websocket-api-lambda-auth.html
 */
export class SimWebSocketIdentitySource {
  readonly #name: string;
  readonly #read: SimWebSocketIdentityReader;

  /**
   * Read an expression, refusing one that names a place not simulated. AWS
   * also takes `context` variables.
   */
  constructor(public readonly expression: string) {
    for (const [pattern, read] of places) {
      const name = pattern.exec(expression)?.[1];

      if (name !== undefined) {
        this.#name = name;
        this.#read = read;

        return;
      }
    }

    throw new SimApiGatewayV2Unsimulated(
      `IdentitySource '${expression}' is not simulated on a WebSocket API: an ` +
        `identity source is 'route.request.header.<name>', ` +
        `'route.request.querystring.<name>' or 'stageVariables.<name>'`,
    );
  }

  /**
   * Whether there is a value here. An empty value counts as missing.
   */
  isPresent(input: SimWebSocketIdentityInput): boolean {
    return simHttpApiIdentityValue(this.#read(input, this.#name)) !== undefined;
  }
}
