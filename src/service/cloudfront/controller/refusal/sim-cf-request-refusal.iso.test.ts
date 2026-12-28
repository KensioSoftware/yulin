import {
  assertIdentical,
  assertResponseStatus,
  assertStringIncludes,
  describeResponse,
} from "@kensio/smartass";
import { faker } from "@faker-js/faker";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import {
  distributionServing,
  countingOrigin,
} from "../../../../../test/cloudfront/cache-fixture.js";
import {
  simCfSiteBucket,
  simCfSiteDistributionConfig,
  simCfSiteDistributionId,
  simCfSiteRequest,
} from "../../../../../test/cloudfront/site-fixture.js";
import { cfnDistributionId } from "../../../../../test/cloudfront/behavior-template-fixture.js";

describe("Requests a simulated CloudFront Distribution refuses", () => {
  it("answers a method the Behavior does not allow with a 403", async () => {
    // Given a Behavior naming no AllowedMethods, which allows GET and HEAD.
    const simAws = new SimAws();
    const reads = { count: 0 };
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, reads),
    );

    // When a browser preflights a request to it.
    const response = await simCfSiteRequest(simAws, distributionId, "/orders", {
      method: "OPTIONS",
    });

    // Then CloudFront refuses it and the Origin is never read.
    assertResponseStatus(response, 403, await describeResponse(response));
    assertStringIncludes(
      await response.text(),
      "not configured to allow the HTTP request method",
    );
    assertIdentical(response.headers.get("x-cache"), "Error from cloudfront");
    assertIdentical(reads.count, 0);
  });

  it("reads the plain arrays a template writes its methods in", async () => {
    // Given a template allowing every method.
    const simAws = new SimAws();
    const reads = { count: 0 };
    const distributionId = await cfnDistributionId(
      simAws,
      await countingOrigin(simAws, reads),
      {
        AllowedMethods: [
          "GET",
          "HEAD",
          "OPTIONS",
          "PUT",
          "PATCH",
          "POST",
          "DELETE",
        ],
        CachedMethods: ["GET", "HEAD", "OPTIONS"],
      },
    );

    // When a viewer posts to it.
    const response = await simCfSiteRequest(simAws, distributionId, "/orders", {
      method: "POST",
      body: faker.lorem.sentence(),
    });

    // Then the Origin answers.
    assertResponseStatus(response, 200, await describeResponse(response));
    assertIdentical(reads.count, 1);
  });

  it("refuses a method a template leaves out", async () => {
    // Given a template allowing the reading methods.
    const simAws = new SimAws();
    const reads = { count: 0 };
    const distributionId = await cfnDistributionId(
      simAws,
      await countingOrigin(simAws, reads),
      { AllowedMethods: ["GET", "HEAD", "OPTIONS"] },
    );

    // When a viewer deletes through it.
    const response = await simCfSiteRequest(simAws, distributionId, "/orders", {
      method: "DELETE",
    });

    // Then CloudFront refuses it.
    assertResponseStatus(response, 403, await describeResponse(response));
    assertIdentical(reads.count, 0);
  });

  it("replaces the refusal with the Distribution's custom error page", async () => {
    // Given a single-page app answering every 403 with its index page.
    const simAws = new SimAws();
    const bucketName = `spa-${faker.string.uuid()}`;
    const page = `<h1>${faker.company.name()}</h1>`;
    await simCfSiteBucket(simAws, bucketName, { "index.html": page });
    const distributionId = await simCfSiteDistributionId(
      simAws,
      simCfSiteDistributionConfig(bucketName, {
        CustomErrorResponses: {
          Quantity: 1,
          Items: [
            {
              ErrorCode: 403,
              ResponsePagePath: "/index.html",
              ResponseCode: "200",
            },
          ],
        },
      }),
    );

    // When a viewer sends a method the Behavior refuses.
    const response = await simCfSiteRequest(simAws, distributionId, "/orders", {
      method: "POST",
    });

    // Then the page answers in place of the 403.
    assertResponseStatus(response, 200, await describeResponse(response));
    assertIdentical(await response.text(), page);
  });

  it("answers every request to a disabled Distribution with a 403", async () => {
    // Given a Distribution created disabled.
    const simAws = new SimAws();
    const bucketName = `disabled-${faker.string.uuid()}`;
    await simCfSiteBucket(simAws, bucketName, { "index.html": "page" });
    const distributionId = await simCfSiteDistributionId(
      simAws,
      simCfSiteDistributionConfig(bucketName, { Enabled: false }),
    );

    // When a viewer asks for a page its Bucket holds.
    const response = await simCfSiteRequest(
      simAws,
      distributionId,
      "/index.html",
    );

    // Then CloudFront refuses the request.
    assertResponseStatus(response, 403, await describeResponse(response));
    assertStringIncludes(await response.text(), "distribution is disabled");
  });
});
