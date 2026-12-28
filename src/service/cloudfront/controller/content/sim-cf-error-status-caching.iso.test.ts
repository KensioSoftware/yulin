import {
  assertArrayLength,
  assertIdentical,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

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
