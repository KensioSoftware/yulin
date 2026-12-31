import {
  assertFalse,
  assertIdentical,
  assertNonNullable,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import { simAwsSourceIpHeaderName } from "../../iam/request/sim-aws-source-ip-header.js";
import type { SimElbV2Event } from "./sim-elbv2-event.type.js";
import { simElbV2Fetch } from "./sim-elbv2-fetch.js";
import { simElbV2LambdaTargetFactory } from "./sim-elbv2-lambda-target.factory.js";

describe("The client address a sim ELBv2 load balancer sees", () => {
  it("claims a request with a source IP rule and reports the address", async () => {
    // Given a function answering with its event, and a rule blocking a range.
    const simAws = new SimAws();
    const loadBalancer = await simElbV2LambdaTargetFactory.make(
      {
        handler: (event: SimElbV2Event) => ({
          statusCode: 200,
          body: JSON.stringify(event.headers),
        }),
      },
      simAws,
    );
    const elbV2 = simAws.elbV2();
    const listener = elbV2.findListenerOnPort(loadBalancer.arn, 80);
    assertNonNullable(listener, "the listener on port 80");
    await elbV2.createRule({
      input: {
        ListenerArn: listener.arn,
        Priority: 1,
        Conditions: [
          { Field: "source-ip", SourceIpConfig: { Values: ["192.0.2.0/24"] } },
        ],
        Actions: [
          {
            Type: "fixed-response",
            FixedResponseConfig: { StatusCode: "403" },
          },
        ],
      },
    });

    // When requests arrive from inside that range and outside it.
    const from = async (address: string): Promise<Response> =>
      await simElbV2Fetch(simAws, `http://${loadBalancer.dnsName}/`, {
        headers: { [simAwsSourceIpHeaderName]: address },
      });
    const blocked = await from("192.0.2.44");
    const allowed = await from("198.51.100.7");

    // Then the rule claims the first. The second reaches the function, which
    // is told the address and never sees the header that stated it.
    assertResponseStatus(blocked, 403, await describeResponse(blocked));
    assertResponseStatus(allowed, 200, await describeResponse(allowed));

    const headers = new Headers(
      (await allowed.json()) as Record<string, string>,
    );
    assertIdentical(headers.get("x-forwarded-for"), "198.51.100.7");
    assertFalse(headers.has(simAwsSourceIpHeaderName));
  });
});
