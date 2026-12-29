import { SimApiGatewayV2BadRequest } from "../../error/sim-api-gateway-v2.error.js";
import { SimWebSocketBodyPath } from "./sim-web-socket-body-path.js";

/**
 * The parts of an expression, in the order they are tried: an escaped dollar,
 * a variable in braces, a variable without them, and static text.
 *
 * A variable without braces runs to the first character a path cannot hold.
 */
const part =
  /(?<escaped>\\\$)|\$\{(?<braced>[^}]*)\}|\$(?<bare>request[\w.\-[\]'"]*)|(?<fixed>[^$\\]+|\\)/uy;

/**
 * Parse a message, or undefined for one that is not JSON.
 */
function parsed(message: string): { readonly body: unknown } | undefined {
  try {
    return { body: JSON.parse(message) as unknown };
  } catch {
    return undefined;
  }
}

/**
 * A WebSocket API's `RouteSelectionExpression`, which turns a message into
 * the key of the route that handles it.
 *
 * https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-websocket-api-selection-expressions.html
 */
export class SimWebSocketRouteSelectionExpression {
  public readonly text: string;
  readonly #parts: readonly (string | SimWebSocketBodyPath)[];

  private constructor(
    text: string,
    parts: readonly (string | SimWebSocketBodyPath)[],
  ) {
    this.text = text;
    this.#parts = parts;
  }

  /**
   * Read an expression as CreateApi or UpdateApi was given it.
   */
  static parse(text: string): SimWebSocketRouteSelectionExpression {
    const parts: (string | SimWebSocketBodyPath)[] = [];
    let position = 0;

    while (position < text.length) {
      part.lastIndex = position;
      const groups = part.exec(text)?.groups;

      if (groups === undefined) {
        throw new SimApiGatewayV2BadRequest(
          String.raw`RouteSelectionExpression '${text}' has a $ at position ${String(position)} that starts no variable. A literal dollar is written \$.`,
        );
      }

      const variable = groups["braced"] ?? groups["bare"];
      parts.push(
        variable === undefined
          ? (groups["fixed"] ?? "$")
          : SimWebSocketBodyPath.parse(variable),
      );
      position = part.lastIndex;
    }

    return new SimWebSocketRouteSelectionExpression(text, parts);
  }

  /**
   * Evaluate this expression against one message.
   *
   * The result is used as it is. Text that came out of the message is never
   * read as another expression. A message that is not JSON has no route key,
   * and AWS sends it to `$default`.
   */
  evaluate(message: string): string | undefined {
    const json = parsed(message);

    if (json === undefined) {
      return undefined;
    }

    return this.#parts
      .map((one) => (typeof one === "string" ? one : one.read(json.body)))
      .join("");
  }
}
