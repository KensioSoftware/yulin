import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsError,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import type { SimElbV2ActionInput } from "../command/sim-elbv2-shared.command.js";
import { SimElbV2ValidationError } from "../error/sim-elbv2.error.js";
import { SimElbV2Forward } from "./sim-elbv2-forward.js";

describe("Where a sim ELBv2 forward action sends requests", () => {
  const blue = "arn:blue";
  const green = "arn:green";

  function forward(input: SimElbV2ActionInput): SimElbV2Forward {
    return new SimElbV2Forward({ Type: "forward", ...input }, "Actions");
  }

  function refusalOf(input: SimElbV2ActionInput): string {
    const error = assertThrowsError(() => forward(input));

    assertInstanceOf(error, SimElbV2ValidationError);

    return error.message;
  }

  it("shares requests between target groups by weight", () => {
    // Given a forward sending a quarter of requests to one group.
    const shared = forward({
      ForwardConfig: {
        TargetGroups: [
          { TargetGroupArn: blue, Weight: 1 },
          { TargetGroupArn: green, Weight: 3 },
        ],
      },
    });

    // When draws from across the range are made.
    // Then the first quarter of the range is the first group's.
    assertIdentical(shared.choose(0), blue);
    assertIdentical(shared.choose(0.249), blue);
    assertIdentical(shared.choose(0.25), green);
    assertIdentical(shared.choose(0.999), green);
  });

  it("never sends a request to a target group with a weight of zero", () => {
    // Given a group taken out of service by its weight, and an action with
    // every group out of service.
    const drained = forward({
      ForwardConfig: {
        TargetGroups: [
          { TargetGroupArn: blue, Weight: 0 },
          { TargetGroupArn: green, Weight: 1 },
        ],
      },
    });
    const stopped = forward({
      ForwardConfig: { TargetGroups: [{ TargetGroupArn: blue, Weight: 0 }] },
    });

    // When the lowest draw is made, which would be the first group's.
    // Then the first goes to the other group and the second goes nowhere.
    assertIdentical(drained.choose(0), green);
    assertUndefined(stopped.choose(0));
  });

  it("takes both forms at once where they name the same target group", () => {
    // Given an action as DescribeListeners reports one, with both members.
    const both = forward({
      TargetGroupArn: blue,
      ForwardConfig: { TargetGroups: [{ TargetGroupArn: blue }] },
    });

    // When a request is forwarded.
    // Then it is one target group rather than two.
    assertArrayLength(both.targetGroups, 1);
    assertIdentical(both.choose(0.5), blue);
  });

  it("refuses target groups ELB would not take", () => {
    // Given forwards that contradict themselves or leave something out.
    const two = [
      { TargetGroupArn: blue, Weight: 1 },
      { TargetGroupArn: green, Weight: 1 },
    ];
    const refusals: readonly (readonly [SimElbV2ActionInput, string])[] = [
      [{}, "requires a TargetGroupArn"],
      [
        { TargetGroupArn: blue, ForwardConfig: { TargetGroups: two } },
        "name that one target group",
      ],
      [
        {
          TargetGroupArn: green,
          ForwardConfig: { TargetGroups: [{ TargetGroupArn: blue }] },
        },
        "name that one target group",
      ],
      [
        { ForwardConfig: { TargetGroups: [{ Weight: 1 }] } },
        "no TargetGroupArn",
      ],
      [
        {
          ForwardConfig: {
            TargetGroups: [{ TargetGroupArn: blue }, { TargetGroupArn: green }],
          },
        },
        "requires a Weight",
      ],
      [
        {
          ForwardConfig: {
            TargetGroups: [{ TargetGroupArn: blue, Weight: 1000 }],
          },
        },
        "0 to 999",
      ],
      [
        { ForwardConfig: { TargetGroups: [...two, ...two, ...two] } },
        "at most 5",
      ],
    ];

    // When each is read, then it is refused, saying why.
    for (const [input, reason] of refusals) {
      assertStringIncludes(refusalOf(input), reason);
    }
  });

  it("reads how long a client is kept on a target group", () => {
    // Given stickiness that is on, off, and on with no usable duration.
    const seconds = (Enabled: boolean, DurationSeconds?: number): unknown =>
      forward({
        TargetGroupArn: blue,
        ForwardConfig: {
          TargetGroupStickinessConfig: { Enabled, DurationSeconds },
        },
      }).stickySeconds;

    // When each is read.
    // Then the duration counts only while stickiness is enabled.
    assertIdentical(seconds(true, 3600), 3600);
    assertUndefined(seconds(false, 3600));

    for (const duration of [undefined, 0, 604_801]) {
      assertStringIncludes(
        assertThrowsError(() => seconds(true, duration)).message,
        "DurationSeconds from 1 to 604800",
      );
    }
  });
});
