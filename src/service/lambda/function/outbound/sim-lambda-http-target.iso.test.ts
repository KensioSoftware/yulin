import {
  assertIdentical,
  assertNonNullable,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { readSimLambdaHttpTarget } from "./sim-lambda-http-target.js";

describe("sim Lambda HTTP request target", () => {
  it("reads a request made with an options object", () => {
    // Given the options an SDK's HTTP handler passes.
    // When the target is read.
    const target = readSimLambdaHttpTarget([
      {
        host: "dynamodb.eu-west-2.amazonaws.com",
        method: "POST",
        path: "/",
        headers: { "X-Amz-Target": "DynamoDB_20120810.GetItem" },
      },
      (): void => undefined,
    ]);

    // Then it names where the request is addressed, with header names in one
    // case whatever case they were given in.
    assertNonNullable(target);
    assertIdentical(target.hostname, "dynamodb.eu-west-2.amazonaws.com");
    assertIdentical(target.method, "POST");
    assertIdentical(target.path, "/");
    assertIdentical(
      target.headers["x-amz-target"],
      "DynamoDB_20120810.GetItem",
    );
  });

  it("reads a request made with a URL and options", () => {
    // Given a request made the other way `http.request` accepts.
    // When the target is read.
    const target = readSimLambdaHttpTarget([
      "https://sqs.eu-west-2.amazonaws.com/queue?limit=1",
      { method: "PUT", headers: { Accept: ["a", "b"], "x-count": 2 } },
    ]);

    // Then the URL supplies what the options do not, query string included.
    assertNonNullable(target);
    assertIdentical(target.hostname, "sqs.eu-west-2.amazonaws.com");
    assertIdentical(target.path, "/queue?limit=1");
    assertIdentical(target.method, "PUT");
    assertIdentical(target.headers["accept"], "a,b");
    assertIdentical(target.headers["x-count"], "2");
  });

  it("drops the port a host option carries", () => {
    // Given options naming a host with a port, as `host` may.
    // When the target is read.
    const target = readSimLambdaHttpTarget([
      { host: "localhost:4566", headers: undefined },
    ]);

    // Then the hostname is left without it, and the defaults stand in for
    // what was not said.
    assertNonNullable(target);
    assertIdentical(target.hostname, "localhost");
    assertIdentical(target.method, "GET");
    assertIdentical(target.path, "/");
  });

  it("reads a request made with a URL object", () => {
    // Given a request addressed with a URL instance.
    // When the target is read.
    const target = readSimLambdaHttpTarget([
      new URL("https://kms.eu-west-2.amazonaws.com/keys"),
    ]);

    // Then it is read from the URL alone.
    assertNonNullable(target);
    assertIdentical(target.hostname, "kms.eu-west-2.amazonaws.com");
    assertIdentical(target.path, "/keys");
  });

  it.each([
    ["options naming no host", [{ port: 2773 }], "localhost", "2773"],
    ["an empty host", [{ host: "", port: "2773" }], "localhost", "2773"],
    ["a host in capitals", [{ hostname: "LOCALHOST" }], "localhost", ""],
    [
      "a port in place of the URL's",
      ["http://localhost:2773/", { port: 2774 }],
      "localhost",
      "2774",
    ],
    [
      "an empty port in place of the URL's",
      ["http://localhost:2773/", { port: "" }],
      "localhost",
      "",
    ],
    [
      "a port of zero",
      ["http://localhost:2773/", { port: 0 }],
      "localhost",
      "",
    ],
    [
      "a host beside the URL's hostname",
      ["http://localhost:2773/", { host: "example.test" }],
      "localhost",
      "2773",
    ],
  ])("addresses %s as Node.js does", (_case, callArguments, hostname, port) => {
    // Given arguments Node.js fills in or overrides before it connects.
    // When the target is read.
    const target = readSimLambdaHttpTarget(callArguments);

    // Then it is the address Node.js would have connected to.
    assertNonNullable(target);
    assertIdentical(target.hostname, hostname);
    assertIdentical(target.port, port);
  });

  it("reads nothing from arguments that address no host", () => {
    // Given arguments that are no address, and a socket on the filesystem.
    // When the target is read.
    // Then there is nothing to route, and the host module has the request.
    assertUndefined(readSimLambdaHttpTarget(["not a url"]));
    assertUndefined(readSimLambdaHttpTarget([]));
    assertUndefined(
      readSimLambdaHttpTarget([{ socketPath: "/var/run/app.sock" }]),
    );
  });
});
