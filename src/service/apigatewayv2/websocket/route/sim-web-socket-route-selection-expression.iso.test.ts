import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsError,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Unsimulated,
} from "../../error/sim-api-gateway-v2.error.js";
import { SimWebSocketRouteSelectionExpression } from "./sim-web-socket-route-selection-expression.js";

describe("Evaluating a WebSocket route selection expression", () => {
  function evaluate(expression: string, message: unknown): string | undefined {
    return SimWebSocketRouteSelectionExpression.parse(expression).evaluate(
      JSON.stringify(message),
    );
  }

  /** A variable in braces, spelt so that it does not read as a template. */
  function braced(path: string): string {
    return ["$", "{", path, "}"].join("");
  }

  it.each([
    ["$request.body.action", "join"],
    [braced("request.body.action"), "join"],
    [
      `${braced("request.body.service")}/${braced("request.body.action")}`,
      "chat/join",
    ],
    [
      `${braced("request.body.action")}-${braced("request.body.invalidPath")}`,
      "join-",
    ],
    ["action", "action"],
    [String.raw`\$default`, "$default"],
  ])("evaluates %s as AWS documents", (expression, routeKey) => {
    // Given the message AWS evaluates its table of expressions against
    const message = {
      service: "chat",
      action: "join",
      data: { room: "room1234" },
    };

    // When the expression is evaluated
    const evaluated = evaluate(expression, message);

    // Then it produces the route key in the table
    assertIdentical(evaluated, routeKey);
  });

  it.each([
    ["$request.body.data.room", "room1234"],
    ["$request.body['data'][\"room\"]", "room1234"],
    ["$request.body.items[1].id", "b"],
    ["$request.body.message-type", "typed"],
    ["$request.body.items[7].id", ""],
    ["$request.body.count.value", ""],
    ["$request.body.empty", ""],
    ["$request.body.count", "3"],
    ["$request.body.pair", "[item1, item2]"],
    ["$request.body.data", '{"room":"room1234"}'],
    ["$request.body.action/$request.body.count", "$request.body.count/3"],
    [String.raw`a\b`, String.raw`a\b`],
  ])("reads the path in %s", (expression, routeKey) => {
    // Given a message with nested values, one of which looks like a variable
    const message = {
      action: "$request.body.count",
      count: 3,
      data: { room: "room1234" },
      empty: null,
      items: [{ id: "a" }, { id: "b" }],
      "message-type": "typed",
      pair: ["item1", "item2"],
    };

    // When the expression is evaluated
    const evaluated = evaluate(expression, message);

    // Then the value it selects is written as text, and is evaluated once
    assertIdentical(evaluated, routeKey);
  });

  it("produces no route key for a message that is not JSON", () => {
    // Given an expression reading the message body
    const expression = SimWebSocketRouteSelectionExpression.parse(
      "$request.body.action",
    );

    // When it is evaluated against plain text
    const evaluated = expression.evaluate("hello");

    // Then there is no key to look a route up by
    assertUndefined(evaluated);
  });

  it.each([
    ["$default", "starts no variable"],
    ["$request.header.action", "does not read request.body"],
    ["$request.bodyguard", "does not read request.body"],
  ])("refuses %s", (expression, message) => {
    // Given an expression that reads no message body
    // When it is parsed
    const error = assertThrowsError(() =>
      SimWebSocketRouteSelectionExpression.parse(expression),
    );

    // Then the refusal says what is wrong with it
    assertInstanceOf(error, SimApiGatewayV2BadRequest);
    assertStringIncludes(error.message, message);
  });

  it("refuses a JSON path step that is not simulated", () => {
    // Given an expression with a wildcard, which AWS accepts
    // When it is parsed
    const error = assertThrowsError(() =>
      SimWebSocketRouteSelectionExpression.parse("$request.body.items[*].id"),
    );

    // Then it is refused by name
    assertInstanceOf(error, SimApiGatewayV2Unsimulated);
  });
});
