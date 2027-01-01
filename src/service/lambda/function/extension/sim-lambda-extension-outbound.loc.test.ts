import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { faker } from "@faker-js/faker";
import { assertIdentical, assertObjectMatches } from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  extensionAnswer,
  parametersSecretsFunctionFactory,
} from "../../../../../test/lambda/parameters-secrets-function.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";

describe("A function's localhost beside its extension", () => {
  it("leaves every other port to the servers of the host", async () => {
    // Given a server the test runs, and a function with the extension.
    const greeting = faker.lorem.sentence();
    const server = createServer((_request, response) => {
      response.end(JSON.stringify({ greeting }));
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "localhost", resolve);
    });

    try {
      const { port } = server.address() as AddressInfo;
      const simAws = new SimAws();
      const name = await parametersSecretsFunctionFactory.make({}, { simAws });

      // When the handler asks the server's port.
      const answer = await extensionAnswer(simAws, name, { path: "/", port });

      // Then the server answered.
      assertIdentical(answer.statusCode, 200);
      assertObjectMatches(answer.body, { greeting });
    } finally {
      server.close();
    }
  });
});
