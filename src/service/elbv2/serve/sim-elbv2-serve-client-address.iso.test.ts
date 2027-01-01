import {
  assertArrayEquals,
  assertFalse,
  assertIdentical,
  assertNonNullable,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import { simAwsSourceIpHeaderName } from "../../iam/request/sim-aws-source-ip-header.js";
import type {
  SimElbV2Event,
  SimElbV2MultiValueEvent,
} from "./sim-elbv2-event.type.js";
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

  it("reports the address to a target group using multi-value headers", async () => {
    // Given a function answering with its event, in a target group that carries
    // headers as arrays.
    const simAws = new SimAws();
    const loadBalancer = await simElbV2LambdaTargetFactory.make(
      {
        handler: (event: SimElbV2Event) => ({
          statusCode: 200,
          multiValueHeaders: { "content-type": ["application/json"] },
          body: JSON.stringify(event),
        }),
      },
      simAws,
    );
    const elbV2 = simAws.elbV2();
    const listener = elbV2.findListenerOnPort(loadBalancer.arn, 80);
    await elbV2.modifyTargetGroupAttributes({
      input: {
        TargetGroupArn: listener?.defaultActions[0]?.view().TargetGroupArn,
        Attributes: [
          { Key: "lambda.multi_value_headers.enabled", Value: "true" },
        ],
      },
    });

    // When a request states the address it comes from.
    const response = await simElbV2Fetch(
      simAws,
      `http://${loadBalancer.dnsName}/`,
      { headers: { [simAwsSourceIpHeaderName]: "198.51.100.7" } },
    );

    // Then the function is told that address.
    assertResponseStatus(response, 200, await describeResponse(response));
    const event = (await response.json()) as SimElbV2MultiValueEvent;
    assertArrayEquals(event.multiValueHeaders["x-forwarded-for"] ?? [], [
      "198.51.100.7",
    ]);
  });
});
