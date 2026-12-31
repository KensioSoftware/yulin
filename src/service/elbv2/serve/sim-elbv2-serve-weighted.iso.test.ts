import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertNumberBetween,
  assertResponseStatus,
  assertStringIncludes,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimSeededRandom } from "../../../util/random/sim-random.js";
import { SimAws } from "../../aws/sim-aws.js";
import { simElbV2Fetch } from "./sim-elbv2-fetch.js";
import { simElbV2WeightedListenerFactory } from "./sim-elbv2-weighted-listener.factory.js";

describe("Sharing sim ELBv2 requests between target groups", () => {
  const sticky = { Enabled: true, DurationSeconds: 3600 };

  /**
   * The cookie pair a client would send back from a Set-Cookie header.
   */
  function cookiePair(response: Response, name: string): string {
    const header = response.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith(`${name}=`));

    assertNonNullable(header, `a ${name} cookie`);

    return header.split(";", 1)[0] ?? "";
  }

  it("sends each target group its share of the requests", async () => {
    // Given a canary taking a tenth of the requests, and a seeded simulation.
    const simAws = new SimAws({ random: new SimSeededRandom(7) });
    const { dnsName } = await simElbV2WeightedListenerFactory.make(
      { blueWeight: 90, greenWeight: 10 },
      simAws,
    );

    // When a couple of hundred requests arrive.
    const answers = await Promise.all(
      Array.from({ length: 200 }, async () => {
        const response = await simElbV2Fetch(simAws, `http://${dnsName}/`);

        return await response.text();
      }),
    );

    // Then the canary saw about its share, and nothing else answered.
    const canary = answers.filter((answer) => answer === "green").length;
    const stable = answers.filter((answer) => answer === "blue").length;

    assertIdentical(canary + stable, 200);
    assertNumberBetween(canary, 6, 39);
  });

  it("answers 503 when every target group has a weight of zero", async () => {
    // Given an action with both of its groups weighted out.
    const simAws = new SimAws();
    const { dnsName } = await simElbV2WeightedListenerFactory.make(
      { blueWeight: 0, greenWeight: 0 },
      simAws,
    );

    // When a request arrives, then there is nowhere to send it.
    const response = await simElbV2Fetch(simAws, `http://${dnsName}/`);

    assertResponseStatus(response, 503, await describeResponse(response));
  });

  it("does not fail over from an empty target group", async () => {
    // Given two equally weighted groups, one with its target taken out.
    const simAws = new SimAws({ random: new SimSeededRandom(3) });
    const { dnsName } = await simElbV2WeightedListenerFactory.make({}, simAws);
    const elbV2 = simAws.elbV2();
    const described = await elbV2.describeTargetGroups({
      input: { Names: ["blue-tg"] },
    });
    const groupArn = described.TargetGroups?.[0]?.TargetGroupArn;
    const health = await elbV2.describeTargetHealth({
      input: { TargetGroupArn: groupArn },
    });
    await elbV2.deregisterTargets({
      input: {
        TargetGroupArn: groupArn,
        Targets: [
          { Id: health.TargetHealthDescriptions?.[0]?.Target.Id ?? "" },
        ],
      },
    });

    // When requests arrive.
    const statuses = await Promise.all(
      Array.from({ length: 40 }, async () => {
        const response = await simElbV2Fetch(simAws, `http://${dnsName}/`);

        return response.status;
      }),
    );

    // Then the ones sent to the empty group are not tried on the other.
    assertArrayEquals(
      [...new Set(statuses)].toSorted((a, b) => a - b),
      [200, 503],
    );
  });

  it("keeps a client on the target group its cookie names", async () => {
    // Given a sticky listener, and a client that has been to it once.
    const simAws = new SimAws({ random: new SimSeededRandom(3) });
    const { dnsName } = await simElbV2WeightedListenerFactory.make(
      { stickiness: sticky },
      simAws,
    );
    const first = await simElbV2Fetch(simAws, `http://${dnsName}/`);
    const group = await first.text();

    // When it comes back with either cookie, over and over.
    const returns = Array.from({ length: 20 }, async (_, visit) => {
      const name = visit % 2 === 0 ? "AWSALBTG" : "AWSALBTGCORS";

      return await simElbV2Fetch(simAws, `http://${dnsName}/`, {
        headers: { cookie: `theme=dark; ${cookiePair(first, name)}` },
      });
    });

    // Then it goes to the same group each time, and is given no new cookie.
    await Promise.all(
      returns.map(async (returned) => {
        const response = await returned;

        assertIdentical(await response.text(), group);
        assertArrayEmpty(response.headers.getSetCookie());
      }),
    );
  });

  it("writes the two target group cookies the way ELB does", async () => {
    // Given a sticky listener.
    const simAws = new SimAws();
    await simAws.clock().setTo(new Date("2026-03-01T12:00:00Z"));
    const { dnsName } = await simElbV2WeightedListenerFactory.make(
      { stickiness: sticky },
      simAws,
    );

    // When a client reaches it for the first time.
    const response = await simElbV2Fetch(simAws, `http://${dnsName}/`);

    // Then both cookies expire with the stickiness, and the second can be sent
    // cross-origin.
    const cookies = response.headers.getSetCookie();
    assertArrayLength(cookies, 2);
    assertStringIncludes(cookies[0], "Expires=Sun, 01 Mar 2026 13:00:00 GMT");
    assertStringIncludes(cookies[1], "SameSite=None; Secure");
  });

  it("starts again once the stickiness has run out", async () => {
    // Given a client holding a cookie from a sticky listener.
    const simAws = new SimAws();
    const { dnsName } = await simElbV2WeightedListenerFactory.make(
      { stickiness: sticky },
      simAws,
    );
    const first = await simElbV2Fetch(simAws, `http://${dnsName}/`);
    const cookie = cookiePair(first, "AWSALBTG");

    // When it comes back after the duration has passed.
    await simAws.clock().advanceBy({ hours: 2 });
    const later = await simElbV2Fetch(simAws, `http://${dnsName}/`, {
      headers: { cookie },
    });

    // Then it is treated as a new client and given new cookies.
    assertArrayLength(later.headers.getSetCookie(), 2);
  });

  it("ignores a cookie this load balancer did not write", async () => {
    // Given a sticky listener, and cookies that are noise or name a target
    // group the action does not forward to.
    const simAws = new SimAws();
    const { dnsName } = await simElbV2WeightedListenerFactory.make(
      { stickiness: sticky },
      simAws,
    );
    const encode = (value: unknown): string =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const until = Date.parse("2999-01-01T00:00:00Z");

    const values = [
      "noise",
      encode("text"),
      encode({ group: "arn:elsewhere", until: "later" }),
      encode({ group: 1, until }),
      encode({ group: "arn:elsewhere", until }),
    ];

    // When a request carries each, then the weights decide, as for a new
    // client.
    await Promise.all(
      values.map(async (value) => {
        const response = await simElbV2Fetch(simAws, `http://${dnsName}/`, {
          headers: { cookie: `AWSALBTG=${value}` },
        });

        assertResponseStatus(response, 200, await describeResponse(response));
        assertArrayLength(response.headers.getSetCookie(), 2);
      }),
    );
  });
});
