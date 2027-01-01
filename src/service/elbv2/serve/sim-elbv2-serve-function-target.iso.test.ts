import {
  AddPermissionCommand,
  CreateAliasCommand,
  PublishVersionCommand,
  UpdateAliasCommand,
  UpdateFunctionCodeCommand,
} from "@aws-sdk/client-lambda";
import {
  assertArrayEquals,
  assertFalse,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertObjectEquals,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../../lambda/function/code/lambda-zip-file-input.js";
import { SimElbV2AccessDeniedException } from "../error/sim-elbv2.error.js";
import { simElbV2MultiValueHeadersAttribute } from "../target-group/sim-elbv2-target-group-attributes.js";
import type {
  SimElbV2Event,
  SimElbV2MultiValueEvent,
  SimElbV2Result,
} from "./sim-elbv2-event.type.js";
import { simElbV2Fetch } from "./sim-elbv2-fetch.js";
import { simElbV2LambdaTargetFactory } from "./sim-elbv2-lambda-target.factory.js";

/**
 * The ARN of the target group the factory creates.
 */
const targetGroupArn =
  "arn:aws:elasticloadbalancing:us-east-1:888888888888:targetgroup/checkout-tg/0000000000000001";

/**
 * Turn multi-value headers on for the target group the factory creates.
 */
async function turnOnMultiValueHeaders(simAws: SimAws): Promise<void> {
  await simAws.elbV2().modifyTargetGroupAttributes({
    input: {
      TargetGroupArn: targetGroupArn,
      Attributes: [{ Key: simElbV2MultiValueHeadersAttribute, Value: "true" }],
    },
  });
}

describe("What a sim ELBv2 load balancer exchanges with a function", () => {
  it("sends every value of a repeated parameter with multi-value headers on", async () => {
    // Given a target group with multi-value headers on, and a handler
    // recording the event it gets.
    const simAws = new SimAws();
    const events: SimElbV2MultiValueEvent[] = [];
    const loadBalancer = await simElbV2LambdaTargetFactory.make(
      {
        handler: (event: SimElbV2Event): SimElbV2Result => {
          events.push(event as unknown as SimElbV2MultiValueEvent);
          return { statusCode: 200 };
        },
      },
      simAws,
    );
    await turnOnMultiValueHeaders(simAws);

    // When a request repeats a query string key.
    await simElbV2Fetch(
      simAws,
      `http://${loadBalancer.dnsName}/orders?&size=1&size=2&flag`,
      { headers: { accept: "text/html" } },
    );

    // Then the event carries arrays, in the fields named for them, and
    // neither of the single-value fields.
    const [event] = events;
    assertNonNullable(event);
    assertObjectEquals(event.multiValueQueryStringParameters, {
      size: ["1", "2"],
      flag: [""],
    });
    assertArrayEquals(event.multiValueHeaders["accept"] ?? [], ["text/html"]);
    assertArrayEquals(event.multiValueHeaders["x-forwarded-port"] ?? [], [
      "80",
    ]);
    assertFalse(Object.hasOwn(event, "headers"));
    assertFalse(Object.hasOwn(event, "queryStringParameters"));
  });

  it("reads the response headers from the field the attribute names", async () => {
    // Given a handler answering with both header fields.
    const simAws = new SimAws();
    const loadBalancer = await simElbV2LambdaTargetFactory.make(
      {
        handler: (): SimElbV2Result => ({
          statusCode: 200,
          headers: { "x-single": "yes", "set-cookie": "cart=1" },
          multiValueHeaders: {
            "x-multi": ["yes"],
            "set-cookie": ["cart=1; Path=/", "seen=1"],
            connection: ["close"],
          },
        }),
      },
      simAws,
    );
    const url = `http://${loadBalancer.dnsName}/orders`;

    // When a request is served with multi-value headers off, and then on.
    const single = await simElbV2Fetch(simAws, url);
    await turnOnMultiValueHeaders(simAws);
    const multi = await simElbV2Fetch(simAws, url);

    // Then each reads its own field and ignores the other, and a response can
    // set two cookies only with the attribute on.
    assertIdentical(single.headers.get("x-single"), "yes");
    assertIdentical(single.headers.get("x-multi"), null);
    assertArrayEquals(single.headers.getSetCookie(), ["cart=1"]);
    assertIdentical(multi.headers.get("x-single"), null);
    assertIdentical(multi.headers.get("x-multi"), "yes");
    assertIdentical(multi.headers.get("connection"), null);
    assertArrayEquals(multi.headers.getSetCookie(), [
      "cart=1; Path=/",
      "seen=1",
    ]);
  });

  it("takes the later of two headers that differ in case", async () => {
    // Given a handler naming one header twice.
    const simAws = new SimAws();
    const loadBalancer = await simElbV2LambdaTargetFactory.make(
      {
        handler: (): SimElbV2Result => ({
          statusCode: 200,
          headers: {
            "Content-Type": "text/plain",
            "content-type": "application/json",
          },
          body: "{}",
        }),
      },
      simAws,
    );

    // When a request is served.
    const response = await simElbV2Fetch(
      simAws,
      `http://${loadBalancer.dnsName}/orders`,
    );

    // Then the client gets one value.
    assertIdentical(response.headers.get("content-type"), "application/json");
  });

  it("follows an alias as it moves between versions", async () => {
    // Given a target group holding an alias on the first version of a
    // function, which grants the load balancer the invoke action.
    const simAws = new SimAws();
    const simLambda = simAws.lambda();
    const elbV2 = simAws.elbV2();
    const loadBalancer = await simElbV2LambdaTargetFactory.make(
      { handler: () => ({ statusCode: 200, body: "first" }) },
      simAws,
    );
    const functionArn =
      "arn:aws:lambda:us-east-1:888888888888:function:checkout";
    const first = await simLambda.publishVersion(
      new PublishVersionCommand({ FunctionName: "checkout" }),
    );
    await simLambda.createAlias(
      new CreateAliasCommand({
        FunctionName: "checkout",
        Name: "live",
        FunctionVersion: first.Version,
      }),
    );
    const alias = { Id: `${functionArn}:live` };
    await elbV2.deregisterTargets({
      input: { TargetGroupArn: targetGroupArn, Targets: [{ Id: functionArn }] },
    });

    // When the alias is registered on the strength of the function's own
    // grant, and then on a grant of its own.
    const registration = {
      input: { TargetGroupArn: targetGroupArn, Targets: [alias] },
    };
    const refused = await assertThrowsErrorAsync(async () => {
      await elbV2.registerTargets(registration);
    });
    await simLambda.addPermission(
      new AddPermissionCommand({
        FunctionName: "checkout",
        Qualifier: "live",
        StatementId: "elb-invoke-live",
        Action: "lambda:InvokeFunction",
        Principal: "elasticloadbalancing.amazonaws.com",
      }),
    );
    await elbV2.registerTargets(registration);

    // Then the first is refused, and the target group serves the version the
    // alias points at, before and after it moves.
    assertInstanceOf(refused, SimElbV2AccessDeniedException);
    const url = `http://${loadBalancer.dnsName}/orders`;
    const before = await simElbV2Fetch(simAws, url);
    assertIdentical(await before.text(), "first");

    await simLambda.updateFunctionCode(
      new UpdateFunctionCodeCommand({
        FunctionName: "checkout",
        ZipFile: makeLambdaZipFileInput(() => ({
          statusCode: 200,
          body: "second",
        })),
      }),
    );
    await simAws.backgroundTasksComplete();
    const stillFirst = await simElbV2Fetch(simAws, url);
    assertIdentical(await stillFirst.text(), "first");

    const second = await simLambda.publishVersion(
      new PublishVersionCommand({ FunctionName: "checkout" }),
    );
    await simLambda.updateAlias(
      new UpdateAliasCommand({
        FunctionName: "checkout",
        Name: "live",
        FunctionVersion: second.Version,
      }),
    );
    const after = await simElbV2Fetch(simAws, url);
    assertIdentical(await after.text(), "second");
  });
});
