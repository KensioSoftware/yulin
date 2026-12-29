import {
  assertArrayLength,
  assertIdentical,
  assertResponseStatus,
  assertUndefined,
  describeResponse,
} from "@kensio/smartass";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { faker } from "@faker-js/faker/locale/en";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimCloudFrontCachePolicy } from "../../cache-policy/sim-cf-cache-policy.js";
import { simCfManagedCachePolicyIds } from "../../cache-policy/sim-cf-managed-cache-policies.js";
import { simCfManagedOriginRequestPolicyIds } from "../../origin-request-policy/sim-cf-managed-origin-request-policies.js";
import { distributionServing } from "../../../../../test/cloudfront/cache-fixture.js";
import {
  originPageFactory,
  pageOrigin,
} from "../../../../../test/cloudfront/page-origin-fixture.js";
import {
  simCfSiteBucket,
  simCfSiteDistributionConfig,
  simCfSiteDistributionId,
  simCfSiteRequest,
} from "../../../../../test/cloudfront/site-fixture.js";

describe("Revalidating an expired sim CloudFront object", () => {
  it("puts the entry back in service on a 304", async () => {
    // Given a page that expired in the cache and has not changed at the Origin.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    await simAws.clock().advanceBy({ seconds: 61 });

    // When it is asked for again.
    const refreshed = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the Origin was asked about the ETag, and the held body was served.
    assertIdentical(page.requests[1]?.["if-none-match"], page.headers["etag"]);
    assertResponseStatus(refreshed, 200, await describeResponse(refreshed));
    assertIdentical(await refreshed.text(), page.body);
    assertIdentical(
      refreshed.headers.get("x-cache"),
      "RefreshHit from cloudfront",
    );

    // And the entry is good for another minute.
    await simAws.clock().advanceBy({ seconds: 59 });
    const held = await simCfSiteRequest(simAws, distributionId, "/page");
    assertIdentical(held.headers.get("x-cache"), "Hit from cloudfront");
    assertArrayLength(page.requests, 2);
  });

  it("takes the headers a 304 carries", async () => {
    // Given an expired page whose Origin now asks for it to be held longer.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    page.headers = { ...page.headers, "cache-control": "max-age=600" };
    await simAws.clock().advanceBy({ seconds: 61 });

    // When it is revalidated, and asked for again five minutes later.
    await simCfSiteRequest(simAws, distributionId, "/page");
    await simAws.clock().advanceBy({ minutes: 5 });
    const held = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then it is still held, under the header the 304 carried.
    assertIdentical(held.headers.get("x-cache"), "Hit from cloudfront");
    assertIdentical(held.headers.get("cache-control"), "max-age=600");
  });

  it("replaces the entry where the object has changed", async () => {
    // Given an expired page that has a new version at the Origin.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    Object.assign(page, originPageFactory.make({ requests: page.requests }));
    await simAws.clock().advanceBy({ seconds: 61 });

    // When it is asked for again.
    const served = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the new version is served and held.
    assertIdentical(await served.text(), page.body);
    assertIdentical(served.headers.get("x-cache"), "Miss from cloudfront");
  });

  it("revalidates an answer held for no time at all", async () => {
    // Given an Origin asking for its page to be checked on every request.
    const simAws = new SimAws();
    const policy = new SimCloudFrontCachePolicy({
      name: "OriginDecides",
      minTtlSec: 0,
    });
    simAws.cloudFront().addCachePolicy(policy);
    const page = originPageFactory.make({
      headers: { "cache-control": "max-age=0" },
    });
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
      { CachePolicyId: policy.id },
    );

    // When the page is asked for twice, with no time passing between.
    await simCfSiteRequest(simAws, distributionId, "/page");
    const second = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the second request reached the Origin as a revalidation.
    assertIdentical(page.requests[1]?.["if-none-match"], page.headers["etag"]);
    assertIdentical(
      second.headers.get("x-cache"),
      "RefreshHit from cloudfront",
    );
    assertIdentical(await second.text(), page.body);
  });

  it("revalidates an Object against its S3 Origin", async () => {
    // Given an expired Object that has not changed in its Bucket.
    const simAws = new SimAws();
    const bucketName = `site-${faker.string.uuid()}`;
    await simCfSiteBucket(simAws, bucketName, {});
    const body = faker.lorem.sentence();
    const putObject = async (content: string): Promise<void> => {
      await simAws.s3().putObject(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: "page.html",
          CacheControl: "max-age=60",
          Body: content,
        }),
      );
    };
    await putObject(body);
    const distributionId = await simCfSiteDistributionId(
      simAws,
      simCfSiteDistributionConfig(bucketName, {
        DefaultCacheBehavior: {
          TargetOriginId: "site-origin",
          ViewerProtocolPolicy: "allow-all",
          CachePolicyId: simCfManagedCachePolicyIds.cachingOptimized,
        },
      }),
    );
    await simCfSiteRequest(simAws, distributionId, "/page.html");
    await simAws.clock().advanceBy({ seconds: 61 });

    // When it is asked for again.
    const refreshed = await simCfSiteRequest(
      simAws,
      distributionId,
      "/page.html",
    );

    // Then S3 answered that the Object is the one held.
    assertIdentical(
      refreshed.headers.get("x-cache"),
      "RefreshHit from cloudfront",
    );
    assertIdentical(await refreshed.text(), body);

    // And an Object written since is fetched whole.
    const rewritten = faker.lorem.paragraph();
    await putObject(rewritten);
    await simAws.clock().advanceBy({ seconds: 61 });
    const changed = await simCfSiteRequest(
      simAws,
      distributionId,
      "/page.html",
    );
    assertIdentical(changed.headers.get("x-cache"), "Miss from cloudfront");
    assertIdentical(await changed.text(), rewritten);
  });

  it("answers 304 to a viewer holding the cached object", async () => {
    // Given a cached page.
    const simAws = new SimAws();
    const page = originPageFactory.make({
      headers: { "last-modified": "Mon, 31 Aug 2026 12:00:00 GMT" },
    });
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );
    await simCfSiteRequest(simAws, distributionId, "/page");

    // When viewers ask for it naming a copy of their own.
    const answered = async (
      headers: Record<string, string>,
    ): Promise<number> => {
      const response = await simCfSiteRequest(simAws, distributionId, "/page", {
        headers,
      });

      return response.status;
    };

    // Then a current copy gets a 304, and any other gets the page.
    const etag = String(page.headers["etag"]);
    assertIdentical(await answered({ "if-none-match": etag }), 304);
    assertIdentical(await answered({ "if-none-match": `W/${etag}` }), 304);
    assertIdentical(await answered({ "if-none-match": `"a", ${etag}` }), 304);
    assertIdentical(await answered({ "if-none-match": "*" }), 304);
    assertIdentical(await answered({ "if-none-match": '"other"' }), 200);
    assertIdentical(
      await answered({ "if-modified-since": "Mon, 31 Aug 2026 12:00:00 GMT" }),
      304,
    );
    assertIdentical(
      await answered({ "if-modified-since": "Sun, 30 Aug 2026 12:00:00 GMT" }),
      200,
    );
    assertArrayLength(page.requests, 1);
  });

  it("reads a comma inside an ETag's quotes as part of the ETag", async () => {
    // Given a cached page whose ETag has a comma in it.
    const simAws = new SimAws();
    const etag = `"${faker.string.alphanumeric(8)},${faker.string.alphanumeric(8)}"`;
    const page = originPageFactory.make({ headers: { etag } });
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );
    await simCfSiteRequest(simAws, distributionId, "/page");

    // When a viewer holding it asks again.
    const response = await simCfSiteRequest(simAws, distributionId, "/page", {
      headers: { "if-none-match": etag },
    });

    // Then the whole ETag matched.
    assertResponseStatus(response, 304, await describeResponse(response));
  });

  it("answers 304 to a viewer holding the version a refresh brings in", async () => {
    // Given an expired page, and a viewer that has the Origin's new version.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    Object.assign(page, originPageFactory.make({ requests: page.requests }));
    await simAws.clock().advanceBy({ seconds: 61 });

    // When that viewer asks for it.
    const response = await simCfSiteRequest(simAws, distributionId, "/page", {
      headers: { "if-none-match": String(page.headers["etag"]) },
    });

    // Then the new version is compared with the viewer's.
    assertResponseStatus(response, 304, await describeResponse(response));
    assertIdentical(response.headers.get("x-cache"), "Miss from cloudfront");
  });

  it("leaves an If-Match for the Origin to judge", async () => {
    // Given an expired page behind a Behavior forwarding If-Match.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
      {
        OriginRequestPolicyId:
          simCfManagedOriginRequestPolicyIds.allViewerExceptHostHeader,
      },
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    await simAws.clock().advanceBy({ seconds: 61 });

    // When a viewer asks for it on condition that it is another version.
    const ifMatch = `"${faker.string.uuid()}"`;
    await simCfSiteRequest(simAws, distributionId, "/page", {
      headers: { "if-match": ifMatch },
    });

    // Then the Origin reads the condition.
    assertIdentical(page.requests[1]?.["if-match"], ifMatch);
  });

  it("keeps out of the cache an answer invalidated as it was fetched", async () => {
    // Given an expired page, and an Origin that is invalidated part way
    // through answering for it.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    await simAws.clock().advanceBy({ seconds: 61 });
    page.onRequest = (): void => {
      simAws
        .cloudFront()
        .getSimDistributionById(distributionId)
        ?.cache.clearPaths(["/page"]);
    };

    // When a viewer asks for it, and another one does afterwards.
    const during = await simCfSiteRequest(simAws, distributionId, "/page");
    delete page.onRequest;
    const after = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the first is answered in full and the second reaches the Origin.
    assertIdentical(await during.text(), page.body);
    assertIdentical(after.headers.get("x-cache"), "Miss from cloudfront");
    assertArrayLength(page.requests, 3);
  });

  it("keeps a viewer's own 304 out of the cache", async () => {
    // Given an empty cache, and a viewer holding the current page.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
    );

    // When that viewer asks for the page, and then one holding nothing does.
    const holding = await simCfSiteRequest(simAws, distributionId, "/page", {
      headers: { "if-none-match": String(page.headers["etag"]) },
    });
    const empty = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the Origin's 304 reached the first viewer alone.
    assertResponseStatus(holding, 304, await describeResponse(holding));
    assertResponseStatus(empty, 200, await describeResponse(empty));
    assertIdentical(await empty.text(), page.body);
  });

  it("asks for the whole object where the Behavior forwards cookies", async () => {
    // Given a Behavior forwarding every cookie, and a page that has expired.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
      {
        OriginRequestPolicyId: simCfManagedOriginRequestPolicyIds.allViewer,
      },
    );
    await simCfSiteRequest(simAws, distributionId, "/page");
    await simAws.clock().advanceBy({ seconds: 61 });

    // When it is asked for again.
    const served = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the Origin was sent no condition.
    assertUndefined(page.requests[1]?.["if-none-match"]);
    assertIdentical(served.headers.get("x-cache"), "Miss from cloudfront");
  });
});
