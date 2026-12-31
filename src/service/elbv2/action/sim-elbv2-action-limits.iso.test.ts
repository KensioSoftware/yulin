import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsError,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type {
  SimElbV2ActionInput,
  SimElbV2RedirectActionConfig,
} from "../command/sim-elbv2-shared.command.js";
import {
  SimElbV2InvalidLoadBalancerActionException,
  SimElbV2ValidationError,
} from "../error/sim-elbv2.error.js";
import {
  createFixtureCertificate,
  createFixtureHttpsListener,
  createFixtureLambdaTargetGroup,
  createFixtureListener,
  createFixtureLoadBalancer,
  createFixtureRule,
} from "../sim-elbv2.fixture.js";
import { SimElbV2Action } from "./sim-elbv2-action.js";

describe("The limits on what a sim ELBv2 action answers with", () => {
  const downgrade: SimElbV2ActionInput = {
    Type: "redirect",
    RedirectConfig: { StatusCode: "HTTP_301", Protocol: "HTTP", Port: "80" },
  };

  function redirect(config: SimElbV2RedirectActionConfig): SimElbV2Action {
    return SimElbV2Action.read(
      {
        Type: "redirect",
        RedirectConfig: { StatusCode: "HTTP_302", Port: "8443", ...config },
      },
      "Actions",
    );
  }

  it("refuses a fixed response body longer than ELB takes", () => {
    // Given bodies at the limit and one character past it.
    const read = (length: number): SimElbV2Action =>
      SimElbV2Action.read(
        {
          Type: "fixed-response",
          FixedResponseConfig: {
            StatusCode: "200",
            MessageBody: "x".repeat(length),
          },
        },
        "Actions",
      );

    // When each is read, then only the longer one is refused.
    assertIdentical(read(1024).fixedResponse?.MessageBody?.length, 1024);

    const error = assertThrowsError(() => read(1025));
    assertInstanceOf(error, SimElbV2ValidationError);
    assertStringIncludes(error.message, "at most 1024");
  });

  it("refuses a redirect component longer than ELB takes, or an empty one", () => {
    // Given a component on each side of its limits.
    const refusals = [
      [{ Host: "" }, "Host must be from 1 to 128"],
      [{ Host: "h".repeat(129) }, "Host must be from 1 to 128"],
      [{ Path: `/${"p".repeat(128)}` }, "Path must be from 1 to 128"],
      [{ Query: "q".repeat(129) }, "Query must be from 0 to 128"],
    ] as const;

    // When each is read, then it is refused, and an empty query is not.
    for (const [config, reason] of refusals) {
      assertStringIncludes(
        assertThrowsError(() => redirect(config)).message,
        reason,
      );
    }

    assertIdentical(redirect({ Query: "" }).redirect?.Query, "");
  });

  it("refuses a keyword a redirect component cannot reuse", () => {
    // Given a host built from the path, and a path built from the query.
    // When each is read, then it is refused, naming the keyword.
    assertStringIncludes(
      assertThrowsError(() => redirect({ Host: "#{path}.example.com" }))
        .message,
      "Host cannot contain #{path}",
    );
    assertStringIncludes(
      assertThrowsError(() => redirect({ Path: "/#{query}" })).message,
      "Path cannot contain #{query}",
    );
    assertIdentical(
      redirect({ Path: "/#{host}/#{port}/#{path}" }).redirect?.Path,
      "/#{host}/#{port}/#{path}",
    );
  });

  it("refuses a redirect from HTTPS to HTTP wherever it is written", async () => {
    // Given an HTTPS listener holding a rule.
    const simAws = new SimAws();
    const elbV2 = simAws.elbV2();
    const balancerArn = await createFixtureLoadBalancer(elbV2);
    const groupArn = await createFixtureLambdaTargetGroup(elbV2);
    const certificateArn = await createFixtureCertificate(simAws);
    const listenerArn = await createFixtureHttpsListener(
      elbV2,
      balancerArn,
      groupArn,
      certificateArn,
    );
    const ruleArn = await createFixtureRule(elbV2, listenerArn, 10, groupArn);

    // When each command that writes an action is sent a redirect to HTTP.
    const attempts = [
      async () =>
        await elbV2.createListener({
          input: {
            LoadBalancerArn: balancerArn,
            Protocol: "HTTPS",
            Port: 8443,
            Certificates: [{ CertificateArn: certificateArn }],
            DefaultActions: [downgrade],
          },
        }),
      async () =>
        await elbV2.modifyListener({
          input: { ListenerArn: listenerArn, DefaultActions: [downgrade] },
        }),
      async () =>
        await elbV2.createRule({
          input: {
            ListenerArn: listenerArn,
            Priority: 99,
            Conditions: [{ Field: "path-pattern", Values: ["/old"] }],
            Actions: [downgrade],
          },
        }),
      async () =>
        await elbV2.modifyRule({
          input: { RuleArn: ruleArn, Actions: [downgrade] },
        }),
    ];

    // Then all of them refuse it.
    const errors = await Promise.all(
      attempts.map(async (attempt) => await assertThrowsErrorAsync(attempt)),
    );

    for (const error of errors) {
      assertInstanceOf(error, SimElbV2InvalidLoadBalancerActionException);
    }
  });

  it("refuses moving a listener to HTTPS while it redirects to HTTP", async () => {
    // Given an HTTP listener redirecting to HTTP on another port.
    const simAws = new SimAws();
    const elbV2 = simAws.elbV2();
    const balancerArn = await createFixtureLoadBalancer(elbV2);
    const groupArn = await createFixtureLambdaTargetGroup(elbV2);
    const listenerArn = await createFixtureListener(
      elbV2,
      balancerArn,
      groupArn,
      8080,
    );
    await elbV2.modifyListener({
      input: { ListenerArn: listenerArn, DefaultActions: [downgrade] },
    });

    // When it is moved to HTTPS and its action is left alone.
    const certificateArn = await createFixtureCertificate(simAws);
    const error = await assertThrowsErrorAsync(
      async () =>
        await elbV2.modifyListener({
          input: {
            ListenerArn: listenerArn,
            Protocol: "HTTPS",
            Certificates: [{ CertificateArn: certificateArn }],
          },
        }),
    );

    // Then the action it would be left with is what refuses it.
    assertInstanceOf(error, SimElbV2InvalidLoadBalancerActionException);
  });

  it("refuses moving a listener to HTTPS while a rule redirects to HTTP", async () => {
    // Given an HTTP listener whose rule redirects to HTTP on another port.
    const simAws = new SimAws();
    const elbV2 = simAws.elbV2();
    const listenerArn = await createFixtureListener(
      elbV2,
      await createFixtureLoadBalancer(elbV2),
      await createFixtureLambdaTargetGroup(elbV2),
      8080,
    );
    await elbV2.createRule({
      input: {
        ListenerArn: listenerArn,
        Priority: 10,
        Conditions: [{ Field: "path-pattern", Values: ["/old"] }],
        Actions: [downgrade],
      },
    });

    // When it is moved to HTTPS.
    const certificateArn = await createFixtureCertificate(simAws);
    const error = await assertThrowsErrorAsync(
      async () =>
        await elbV2.modifyListener({
          input: {
            ListenerArn: listenerArn,
            Protocol: "HTTPS",
            Certificates: [{ CertificateArn: certificateArn }],
          },
        }),
    );

    // Then the rule it would keep is what refuses it.
    assertInstanceOf(error, SimElbV2InvalidLoadBalancerActionException);
  });
});
