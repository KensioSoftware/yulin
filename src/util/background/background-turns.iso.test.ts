import {
  assertArrayEquals,
  assertLessThan,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { BackgroundTasks } from "./background.js";

describe("Turns taken by background tasks", () => {
  /**
   * Schedule a chain where each task schedules the one after it.
   */
  function scheduleChain(
    background: BackgroundTasks,
    names: readonly string[],
    ran: string[],
  ): void {
    const [name, ...rest] = names;

    if (name === undefined) {
      return;
    }

    background.schedule(async () => {
      await Promise.resolve();
      ran.push(name);
      scheduleChain(background, rest, ran);
    });
  }

  async function zeroMillisecondTimer(): Promise<void> {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  }

  it("runs a chain one step per timer while nothing is settling", async () => {
    // Given a chain of two tasks.
    const background = new BackgroundTasks();
    const ran: string[] = [];

    scheduleChain(background, ["first", "second"], ran);

    // When a test waits on the same timer the tasks do.
    await zeroMillisecondTimer();

    // Then it sees the state between the two.
    assertArrayEquals(ran, ["first"]);
    await background.complete();
    assertArrayEquals(ran, ["first", "second"]);
  });

  it("goes back to one step per timer after settling", async () => {
    // Given a simulation that has settled once, with a task that failed.
    const background = new BackgroundTasks();
    const ran: string[] = [];

    background.schedule(() => Promise.reject(new Error("Broken")));
    await assertThrowsErrorAsync(async () => background.complete());

    // When a chain is stepped through.
    scheduleChain(background, ["first", "second"], ran);
    await zeroMillisecondTimer();

    // Then the state between the two can still be seen.
    assertArrayEquals(ran, ["first"]);
    await background.complete();
  });

  it("keeps scheduling order across the start of settling", async () => {
    // Given tasks scheduled before anything waits for them.
    const background = new BackgroundTasks();
    const ran: string[] = [];

    scheduleChain(background, ["first", "after first"], ran);
    scheduleChain(background, ["second", "after second"], ran);

    // When another is scheduled once the simulation is settling.
    const settling = background.complete();

    scheduleChain(background, ["third"], ran);
    await settling;

    // Then they ran in the order they were scheduled.
    assertArrayEquals(ran, [
      "first",
      "second",
      "third",
      "after first",
      "after second",
    ]);
  });

  it("waits for a zero millisecond timer nothing holds", async () => {
    // Given a timer set by a test, which schedules a task when it fires.
    const background = new BackgroundTasks();
    const ran: string[] = [];

    setTimeout(() => {
      ran.push("timer");
      scheduleChain(background, ["task from timer"], ran);
    }, 0);
    scheduleChain(background, ["first", "second"], ran);

    // When the simulation settles.
    await background.complete();

    // Then the timer has fired, and so has what it scheduled.
    assertArrayEquals(
      ran.toSorted((a, b) => a.localeCompare(b)),
      ["first", "second", "task from timer", "timer"],
    );
  });

  it("takes no timer for each step while settling", async () => {
    // Given a chain that would take a millisecond a step on a timer.
    const background = new BackgroundTasks();
    const steps = Array.from({ length: 500 }, (_, index) => String(index));
    const ran: string[] = [];

    scheduleChain(background, steps, ran);

    // When it settles.
    const startedAt = performance.now();

    await background.complete();

    // Then it took less time than that many timers would.
    assertArrayEquals(ran, steps);
    assertLessThan(performance.now() - startedAt, steps.length);
  });
});
