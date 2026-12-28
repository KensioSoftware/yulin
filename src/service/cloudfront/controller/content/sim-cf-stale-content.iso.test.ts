import {
  assertArrayLength,
  assertIdentical,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimCloudFrontCachePolicy } from "../../cache-policy/sim-cf-cache-policy.js";
import { distributionServing } from "../../../../../test/cloudfront/cache-fixture.js";
import {
  originPageFactory,
  pageOrigin,
} from "../../../../../test/cloudfront/page-origin-fixture.js";
import { simCfSiteRequest } from "../../../../../test/cloudfront/site-fixture.js";

describe("Serving a stale sim CloudFront object", () => {
  it("serves it while a fresh one is fetched in the background", async () => {
    // Given an expired page inside its stale-while-revalidate window, with a
    // new version at the Origin.
    const simAws = new SimAws();
    const stalePage = originPageFactory.make();
    const page = originPageFactory.make({
      headers: { "cache-control": "max-age=60, stale-while-revalidate=600" },
      body: stalePage.body,
    });
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    const fresh = originPageFactory.make();
    page.body = fresh.body;
    page.headers = { ...page.headers, etag: String(fresh.headers["etag"]) };
    await simAws.clock().advanceBy({ seconds: 61 });

    // When two viewers ask for it before the fetch has run.
    const first = await simCfSiteRequest(simAws, distributionId, "/page");
    const second = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then both are served the stale page.
    assertIdentical(await first.text(), stalePage.body);
    assertIdentical(await second.text(), stalePage.body);

    // And one fetch brings the new one in for the next viewer.
    await simAws.backgroundTasksComplete();
    const next = await simCfSiteRequest(simAws, distributionId, "/page");
    assertIdentical(await next.text(), fresh.body);
    assertIdentical(next.headers.get("x-cache"), "Hit from cloudfront");
    assertArrayLength(page.requests, 2);
  });

  it("leaves the viewer's own conditions off the background fetch", async () => {
    // Given a stale page with no ETag, and a viewer holding the new version.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    page.headers = {
      "cache-control": "max-age=60, stale-while-revalidate=600",
    };
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    const fresh = originPageFactory.make();
    page.body = fresh.body;
    page.headers = fresh.headers;
    await simAws.clock().advanceBy({ seconds: 61 });

    // When that viewer asks for it.
    await simCfSiteRequest(simAws, distributionId, "/page", {
      headers: { "if-none-match": String(fresh.headers["etag"]) },
    });
    await simAws.backgroundTasksComplete();

    // Then the fetch brought the new version in for everyone else.
    const next = await simCfSiteRequest(simAws, distributionId, "/page");
    assertIdentical(await next.text(), fresh.body);
  });

  it("waits for the Origin once the window has passed", async () => {
    // Given a page past both its max-age and its stale-while-revalidate.
    const simAws = new SimAws();
    const page = originPageFactory.make({
      headers: { "cache-control": "max-age=60, stale-while-revalidate=30" },
    });
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    await simAws.clock().advanceBy({ seconds: 91 });

    // When it is asked for.
    const served = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the answer waited for the revalidation.
    assertIdentical(
      served.headers.get("x-cache"),
      "RefreshHit from cloudfront",
    );
  });

  it("serves it in place of a 5xx, and leaves the Origin be for a while", async () => {
    // Given an expired page whose Origin has gone down.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const { body } = page;
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
      {},
      {
        CustomErrorResponses: {
          Quantity: 1,
          Items: [{ ErrorCode: 503, ErrorCachingMinTTL: 30 }],
        },
      },
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    page.statusCode = 503;
    await simAws.clock().advanceBy({ seconds: 61 });

    // When it is asked for twice within the error's ErrorCachingMinTTL.
    const first = await simCfSiteRequest(simAws, distributionId, "/page");
    await simAws.clock().advanceBy({ seconds: 29 });
    const second = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then both viewers got the page, from one failed read.
    assertResponseStatus(first, 200, await describeResponse(first));
    assertIdentical(await second.text(), body);
    assertArrayLength(page.requests, 2);

    // And the Origin is asked again after that.
    page.statusCode = 200;
    await simAws.clock().advanceBy({ seconds: 2 });
    const recovered = await simCfSiteRequest(simAws, distributionId, "/page");
    assertIdentical(
      recovered.headers.get("x-cache"),
      "RefreshHit from cloudfront",
    );
  });

  it("passes the 5xx on once stale-if-error has passed", async () => {
    // Given an Origin allowing half a minute of stale content, which is down.
    const simAws = new SimAws();
    const page = originPageFactory.make({
      headers: { "cache-control": "max-age=60, stale-if-error=30" },
    });
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    page.statusCode = 500;
    await simAws.clock().advanceBy({ seconds: 80 });

    // When the page is asked for inside the window and then past it.
    const inside = await simCfSiteRequest(simAws, distributionId, "/page");
    await simAws.clock().advanceBy({ seconds: 11 });
    const past = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the second viewer sees the failure.
    assertResponseStatus(inside, 200, await describeResponse(inside));
    assertResponseStatus(past, 500, await describeResponse(past));
    assertIdentical(past.headers.get("x-cache"), "Error from cloudfront");
  });

  it("serves nothing stale past the policy's MaxTTL", async () => {
    // Given a policy whose MaxTTL is below what the Origin's directives ask
    // for, and an Origin that is down.
    const simAws = new SimAws();
    const policy = new SimCloudFrontCachePolicy({
      name: "MinutePolicy",
      defaultTtlSec: 60,
      maxTtlSec: 60,
    });
    simAws.cloudFront().addCachePolicy(policy);
    const page = originPageFactory.make({
      headers: {
        "cache-control":
          "max-age=60, stale-if-error=600, stale-while-revalidate=600",
      },
    });
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
      { CachePolicyId: policy.id },
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    page.statusCode = 500;

    // When the page is asked for past that MaxTTL.
    await simAws.clock().advanceBy({ seconds: 61 });
    const served = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the failure reaches the viewer.
    assertResponseStatus(served, 500, await describeResponse(served));
  });

  it("passes on a 4xx the Origin answers a refresh with", async () => {
    // Given an expired page that has been deleted at the Origin.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    page.statusCode = 401;
    await simAws.clock().advanceBy({ seconds: 61 });

    // When it is asked for, before and after the Origin has it back.
    const refused = await simCfSiteRequest(simAws, distributionId, "/page");
    page.statusCode = 200;
    const restored = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the 4xx took the page's place, and the page is fetched afresh.
    assertResponseStatus(refused, 401, await describeResponse(refused));
    assertIdentical(restored.headers.get("x-cache"), "Miss from cloudfront");
  });
});
