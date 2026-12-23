import { assertIdentical, assertLessThan, assertTrue } from "@kensio/smartass";
import { describe, it } from "vitest";

import { BackgroundTasks } from "../../../../util/background/background.js";
import { SimClockControl } from "../../../../util/clock/sim-clock-control.js";
import { SimFixedClock } from "../../../../util/clock/sim-clock.js";
import { SimControllableClock } from "../../../../util/clock/sim-controllable-clock.js";
import { SimStatesTaskHold } from "../hold/sim-states-task-hold.js";
import { pollSimStatesJob } from "./sim-states-job-poll.js";

describe("Waiting for a job Step Functions started", () => {
  const startedAt = new Date("2026-07-26T09:00:00.000Z");

  function anAttempt(background: BackgroundTasks): SimStatesTaskHold {
    return new SimStatesTaskHold({
      stateName: "Work",
      background,
      limits: { timeoutSeconds: undefined, heartbeatSeconds: undefined },
    });
  }

  it("follows a job that runs for hours of simulated time", async () => {
    // Given a job that ends three hours from now.
    const clock = new SimControllableClock({
      base: new SimFixedClock(startedAt),
    });
    const background = new BackgroundTasks({ clock });
    const hold = anAttempt(background);
    const endsAt = startedAt.getTime() + 3 * 60 * 60 * 1000;
    let looks = 0;

    pollSimStatesJob(hold, () => {
      looks += 1;

      return Promise.resolve(
        background.now().getTime() < endsAt
          ? undefined
          : { kind: "answered", result: "done" },
      );
    });

    // When background work settles, and the clock passes the end of it.
    await background.complete();
    assertTrue(hold.isOpen);
    await new SimClockControl({ clock, background }).advanceBy({ hours: 4 });

    // Then the attempt was answered, without a look for every second.
    assertIdentical(hold.answer?.kind, "answered");
    assertLessThan(looks, 1000);
  });

  it("fails the attempt where the job cannot be looked at", async () => {
    // Given a job that is not there any more.
    const background = new BackgroundTasks();
    const hold = anAttempt(background);

    pollSimStatesJob(hold, () => Promise.reject(new Error("No such job")));

    // When background work settles.
    await background.complete();

    // Then the attempt failed.
    assertIdentical(hold.answer?.kind, "failed");
  });

  it("stops a job that was asked for as its attempt was abandoned", async () => {
    // Given an attempt that was abandoned before its job was known.
    const background = new BackgroundTasks();
    const hold = anAttempt(background);
    let isStopped = false;

    hold.abandon();

    // When the job turns up.
    hold.jobs.add(() => {
      isStopped = true;

      return Promise.resolve();
    });
    await background.complete();

    // Then it is stopped.
    assertTrue(isStopped);
  });
});
