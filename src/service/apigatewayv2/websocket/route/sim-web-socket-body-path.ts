import {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Unsimulated,
} from "../../error/sim-api-gateway-v2.error.js";

const bodyVariable = /^request\.body(?![\w-])/u;
const step =
  /\.(?<member>[\w-]+)|\[(?<index>\d+)\]|\['(?<single>[^']*)'\]|\["(?<double>[^"]*)"\]/uy;

/**
 * Turn a selected value into the text a route key is compared with.
 *
 * AWS documents an array as `[item1, item2]`. It does not say how it writes
 * an object, and JSON is what this writes. A `null` is written as a path that
 * selects nothing is.
 */
function text(value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => text(item)).join(", ")}]`;
  }

  return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * One `request.body` variable in a route selection expression.
 *
 * AWS takes any JSON path after `request.body`. The steps read here are a
 * member (`.action`, `['action']`) and an array index (`[0]`). A path using
 * another step, such as a wildcard or a filter, is refused as unsimulated.
 */
export class SimWebSocketBodyPath {
  readonly #steps: readonly string[];

  private constructor(steps: readonly string[]) {
    this.#steps = steps;
  }

  /**
   * Read a variable as it is written between its braces.
   */
  static parse(variable: string): SimWebSocketBodyPath {
    const prefix = bodyVariable.exec(variable)?.[0];

    if (prefix === undefined) {
      throw new SimApiGatewayV2BadRequest(
        `RouteSelectionExpression variable '${variable}' does not read ` +
          `request.body, and a WebSocket API routes on the message body`,
      );
    }

    const steps: string[] = [];
    let position = prefix.length;

    while (position < variable.length) {
      step.lastIndex = position;
      const groups: Record<string, string | undefined> =
        step.exec(variable)?.groups ?? {};
      const name = Object.values(groups).find((value) => value !== undefined);

      if (name === undefined) {
        throw new SimApiGatewayV2Unsimulated(
          `RouteSelectionExpression path '${variable}' is not simulated: a ` +
            `path is simulated for members and array indexes only`,
        );
      }

      steps.push(name);
      position = step.lastIndex;
    }

    return new SimWebSocketBodyPath(steps);
  }

  /**
   * Read this path out of a parsed message, as text. A path that selects
   * nothing is the empty string.
   */
  read(body: unknown): string {
    let value = body;

    for (const name of this.#steps) {
      if (typeof value !== "object" || value === null) {
        return "";
      }

      value = new Map<string, unknown>(Object.entries(value)).get(name);
    }

    return text(value);
  }
}
