import { assertIdentical } from "@kensio/smartass";
import { faker } from "@faker-js/faker/locale/en";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimCloudFrontCacheKey } from "../../cache-policy/sim-cf-cache-key.js";
import { SimCloudFrontCachePolicy } from "../../cache-policy/sim-cf-cache-policy.js";
import { simCfManagedOriginRequestPolicyIds } from "../../origin-request-policy/sim-cf-managed-origin-request-policies.js";
import { SimCloudFrontOriginRequestPolicy } from "../../origin-request-policy/sim-cf-origin-request-policy.js";
import { SimCfOriginRequestForwarding } from "../../origin-request-policy/sim-cf-origin-request-forwarding.js";
import {
  countingOrigin,
  distributionServing,
} from "../../../../../test/cloudfront/cache-fixture.js";
import { simCfSiteRequest } from "../../../../../test/cloudfront/site-fixture.js";

describe("A header list its policy's behavior ignores", () => {
  const deviceHeader = "CloudFront-Is-Mobile-Viewer";

  /**
   * The device header the Origin reads, where the viewer sent one of its own.
   */
  async function deviceHeaderSent(
    simAws: SimAws,
    policyIds: { CachePolicyId?: string; OriginRequestPolicyId: string },
  ): Promise<string | undefined> {
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, { count: 0 }),
      policyIds,
    );
    const response = await simCfSiteRequest(simAws, distributionId, "/page", {
      headers: { [deviceHeader]: "viewer-value" },
    });
    const { headers } = (await response.json()) as {
      headers: Record<string, string>;
    };

    return headers[deviceHeader.toLowerCase()];
  }

  it("adds no CloudFront header from a cache policy keyed on none", async () => {
    // Given a cache policy listing a device header it does not key on.
    const simAws = new SimAws();
    const cachePolicy = new SimCloudFrontCachePolicy({
      name: `ignored-list-${faker.string.uuid()}`,
      cacheKey: new SimCloudFrontCacheKey({
        headerBehavior: "none",
        headers: [deviceHeader],
      }),
    });
    simAws.cloudFront().addCachePolicy(cachePolicy);

    // When a viewer sends that header through a Behavior forwarding them all.
    const sent = await deviceHeaderSent(simAws, {
      CachePolicyId: cachePolicy.id,
      OriginRequestPolicyId: simCfManagedOriginRequestPolicyIds.allViewer,
    });

    // Then the Origin reads the viewer's own value.
    assertIdentical(sent, "viewer-value");
  });

  it("adds no CloudFront header from a policy forwarding the viewer's", async () => {
    // Given an origin request policy on allViewer that also lists one.
    const simAws = new SimAws();
    const originRequestPolicy = new SimCloudFrontOriginRequestPolicy({
      name: `ignored-list-${faker.string.uuid()}`,
      forwarding: new SimCfOriginRequestForwarding({
        headerBehavior: "allViewer",
        headers: [deviceHeader],
      }),
    });
    simAws.cloudFront().addOriginRequestPolicy(originRequestPolicy);

    // When a viewer sends that header.
    const sent = await deviceHeaderSent(simAws, {
      OriginRequestPolicyId: originRequestPolicy.id,
    });

    // Then the Origin reads the viewer's own value.
    assertIdentical(sent, "viewer-value");
  });
});
