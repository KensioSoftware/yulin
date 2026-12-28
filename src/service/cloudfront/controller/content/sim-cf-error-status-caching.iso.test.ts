import {
  assertArrayLength,
  assertIdentical,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

/* oxlint-disable typescript/no-deprecated -- the legacy cache settings are the
   shortest way for a Behavior here to name a MaxTTL. */

import { SimAws } from "../../../aws/sim-aws.js";
import { distributionServing } from "../../../../../test/cloudfront/cache-fixture.js";
import {
  originPageFactory,
  pageOrigin,
} from "../../../../../test/cloudfront/page-origin-fixture.js";
import { simCfSiteRequest } from "../../../../../test/cloudfront/site-fixture.js";

describe("Which errors a sim CloudFront Distribution holds", () => {
  it.each([404, 414, 500, 501, 502, 503, 504])(
    "holds a %i whatever the Origin's headers say",
    async (statusCode) => {
      // Given an Origin failing with no cache header.
      const simAws = new SimAws();
      const page = originPageFactory.make({ statusCode });
      page.headers = {};
      const distributionId = await distributionServing(
        simAws,
        await pageOrigin(simAws, page),
      );

      // When the path is asked for twice.
      await simCfSiteRequest(simAws, distributionId, "/page");
      const held = await simCfSiteRequest(simAws, distributionId, "/page");

      // Then the second answer is the error the cache held.
      assertResponseStatus(held, statusCode, await describeResponse(held));
      assertIdentical(held.headers.get("x-cache"), "Error from cloudfront");
      assertArrayLength(page.requests, 1);
    },
  );

  it.each([400, 403, 405, 412, 415])(
    "holds a %i only where the Origin gave it a max-age",
    async (statusCode) => {
      // Given an Origin refusing with no cache header.
      const simAws = new SimAws();
      const page = originPageFactory.make({ statusCode });
      page.headers = {};
      const distributionId = await distributionServing(
        simAws,
        await pageOrigin(simAws, page),
      );

      // When the path is asked for twice.
      await simCfSiteRequest(simAws, distributionId, "/page");
      await simCfSiteRequest(simAws, distributionId, "/page");

      // Then both requests reached the Origin.
      assertArrayLength(page.requests, 2);

      // And once the Origin sends a max-age, the error is held for it, past
      // the ten seconds an ErrorCachingMinTTL defaults to.
      page.headers = { "cache-control": "max-age=60" };
      await simCfSiteRequest(simAws, distributionId, "/page");
      await simAws.clock().advanceBy({ seconds: 59 });
      await simCfSiteRequest(simAws, distributionId, "/page");
      assertArrayLength(page.requests, 3);
    },
  );

  it("holds an error no longer than MaxTTL on the Origin's word", async () => {
    // Given an Origin asking for a day, under a MaxTTL of a minute.
    const simAws = new SimAws();
    const page = originPageFactory.make({
      statusCode: 404,
      headers: { "cache-control": "max-age=86400" },
    });
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
      {
        CachePolicyId: undefined,
        ForwardedValues: { QueryString: false, Cookies: { Forward: "none" } },
        MaxTTL: 60,
      },
    );
    await simCfSiteRequest(simAws, distributionId, "/page");

    // When the path is asked for inside the minute and then past it.
    await simAws.clock().advanceBy({ seconds: 59 });
    await simCfSiteRequest(simAws, distributionId, "/page");
    assertArrayLength(page.requests, 1);
    await simAws.clock().advanceBy({ seconds: 2 });
    await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the second reached the Origin.
    assertArrayLength(page.requests, 2);
  });

  it.each([
    { statusCode: 404, reads: 2 },
    { statusCode: 414, reads: 2 },
    { statusCode: 501, reads: 2 },
    { statusCode: 500, reads: 1 },
  ])(
    "reads the Origin $reads times for a $statusCode sent with no-store",
    async ({ statusCode, reads }) => {
      // Given an Origin asking for its error to be kept out of the cache.
      const simAws = new SimAws();
      const page = originPageFactory.make({
        statusCode,
        headers: { "cache-control": "no-store" },
      });
      const distributionId = await distributionServing(
        simAws,
        await pageOrigin(simAws, page),
      );

      // When the path is asked for twice.
      await simCfSiteRequest(simAws, distributionId, "/page");
      await simCfSiteRequest(simAws, distributionId, "/page");

      // Then CloudFront did as it was asked for the statuses it does so for.
      assertArrayLength(page.requests, reads);
    },
  );

  it.each([401, 409, 422, 429])("never holds a %i", async (statusCode) => {
    // Given an Origin refusing under a max-age.
    const simAws = new SimAws();
    const page = originPageFactory.make({ statusCode });
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );

    // When the path is asked for twice.
    await simCfSiteRequest(simAws, distributionId, "/page");
    await simCfSiteRequest(simAws, distributionId, "/page");

    // Then both requests reached the Origin.
    assertArrayLength(page.requests, 2);
  });
});
