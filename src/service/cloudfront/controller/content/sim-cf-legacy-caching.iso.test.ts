import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertUndefined,
} from "@kensio/smartass";
import type { ForwardedValues } from "@aws-sdk/client-cloudfront";
import { describe, it } from "vitest";

/* oxlint-disable typescript/no-deprecated -- this suite is about the legacy
   cache settings the SDK marks as deprecated. */

import { SimAws } from "../../../aws/sim-aws.js";
import {
  countingOrigin,
  distributionServing,
  type OriginReads,
  readNumber,
} from "../../../../../test/cloudfront/cache-fixture.js";
import {
  originPageFactory,
  type OriginPage,
  pageOrigin,
} from "../../../../../test/cloudfront/page-origin-fixture.js";
import { simCfSiteRequest } from "../../../../../test/cloudfront/site-fixture.js";

describe("Caching on the legacy sim CloudFront cache settings", () => {
  async function legacyDistribution(
    simAws: SimAws,
    page: OriginPage,
    forwardedValues: ForwardedValues,
  ): Promise<string> {
    return await distributionServing(simAws, await pageOrigin(simAws, page), {
      CachePolicyId: undefined,
      ForwardedValues: forwardedValues,
    });
  }

  it("holds an answer for a day where nothing names a TTL", async () => {
    // Given a Behavior with ForwardedValues and no TTLs, in front of an Origin
    // that asks for nothing.
    const simAws = new SimAws();
    const reads: OriginReads = { count: 0 };
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, reads),
      {
        CachePolicyId: undefined,
        ForwardedValues: { QueryString: false, Cookies: { Forward: "none" } },
      },
    );
    await simCfSiteRequest(simAws, distributionId, "/page");

    // When it is asked for within the day and then past it.
    await simAws.clock().advanceBy({ hours: 23 });
    const held = await simCfSiteRequest(simAws, distributionId, "/page");
    await simAws.clock().advanceBy({ hours: 2 });
    const expired = await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the cache answered until the day was up.
    assertIdentical(await readNumber(held), 1);
    assertIdentical(await readNumber(expired), 2);
  });

  it("holds an answer between the Behavior's own TTLs", async () => {
    // Given a Behavior whose MaxTTL is below what the Origin asks for.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
      {
        CachePolicyId: undefined,
        ForwardedValues: { QueryString: false, Cookies: { Forward: "none" } },
        MinTTL: 0,
        DefaultTTL: 10,
        MaxTTL: 10,
      },
    );
    await simCfSiteRequest(simAws, distributionId, "/page");

    // When it is asked for past that MaxTTL.
    await simAws.clock().advanceBy({ seconds: 11 });
    await simCfSiteRequest(simAws, distributionId, "/page");

    // Then the request reached the Origin.
    assertArrayLength(page.requests, 2);
  });

  it("keys on a device header CloudFront writes where it is named", async () => {
    // Given a Behavior keying on whether the viewer is a phone.
    const simAws = new SimAws();
    const distributionId = await legacyDistribution(
      simAws,
      originPageFactory.make(),
      {
        QueryString: false,
        Cookies: { Forward: "none" },
        Headers: { Quantity: 1, Items: ["CloudFront-Is-Mobile-Viewer"] },
      },
    );
    const visit = async (userAgent: string): Promise<string | null> => {
      const response = await simCfSiteRequest(simAws, distributionId, "/page", {
        headers: { "user-agent": userAgent },
      });

      return response.headers.get("x-cache");
    };
    const desktop = "Mozilla/5.0 (X11; Linux x86_64)";
    const phone = "Mozilla/5.0 (Linux; Android 15) Mobile";

    // When a desktop and then a phone ask for the same page.
    const first = [await visit(desktop), await visit(phone)];

    // Then the phone misses the entry the desktop had cached.
    const miss = "Miss from cloudfront";
    assertArrayEquals(first, [miss, miss]);

    // And each is answered from an entry of its own after that.
    const hit = "Hit from cloudfront";
    assertArrayEquals([await visit(desktop), await visit(phone)], [hit, hit]);
  });

  it("keys on the query strings, cookies and headers named", async () => {
    // Given a Behavior keying on one of each.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await legacyDistribution(simAws, page, {
      QueryString: true,
      QueryStringCacheKeys: { Quantity: 1, Items: ["page"] },
      Cookies: {
        Forward: "whitelist",
        WhitelistedNames: { Quantity: 1, Items: ["session"] },
      },
      Headers: { Quantity: 1, Items: ["Accept-Language"] },
    });
    const visit = async (
      path: string,
      headers: Record<string, string> = {},
    ): Promise<string | null> => {
      const response = await simCfSiteRequest(simAws, distributionId, path, {
        headers,
      });

      return response.headers.get("x-cache");
    };
    await visit("/list?page=1");

    // Then a request differing in something unnamed is a hit.
    const hit = "Hit from cloudfront";
    assertIdentical(await visit("/list?page=1&campaign=spring"), hit);
    assertIdentical(await visit("/list?page=1", { cookie: "theme=dark" }), hit);
    assertIdentical(await visit("/list?page=1", { accept: "text/html" }), hit);

    // And one differing in something named is a miss.
    const miss = "Miss from cloudfront";
    assertIdentical(await visit("/list?page=2"), miss);
    assertIdentical(await visit("/list?page=1", { cookie: "session=a" }), miss);
    assertIdentical(
      await visit("/list?page=1", { "accept-language": "cy" }),
      miss,
    );
  });

  it("forwards the viewer's headers less the ones CloudFront removes", async () => {
    // Given a Behavior naming no header.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await distributionServing(
      simAws,
      await pageOrigin(simAws, page),
      {
        CachePolicyId: undefined,
        ForwardedValues: { QueryString: false, Cookies: { Forward: "none" } },
        AllowedMethods: {
          Quantity: 3,
          Items: ["GET", "HEAD", "POST"],
          CachedMethods: { Quantity: 2, Items: ["GET", "HEAD"] },
        },
      },
    );
    const headers = {
      accept: "text/html",
      authorization: "Bearer token",
      cookie: "session=a",
      referer: "https://www.example.com/",
      "x-edge-hint": "near",
      "x-request-source": "newsletter",
    };

    // When a GET and a POST carry them.
    await simCfSiteRequest(simAws, distributionId, "/page", { headers });
    await simCfSiteRequest(simAws, distributionId, "/page", {
      method: "POST",
      headers,
      body: "{}",
    });

    // Then a header of the viewer's own travels, and only the POST keeps its
    // Authorization.
    const [get, post] = page.requests;
    assertNonNullable(get);
    assertNonNullable(post);
    assertIdentical(get["x-request-source"], "newsletter");
    assertUndefined(get["x-edge-hint"]);
    assertUndefined(get["cookie"]);
    assertUndefined(get["referer"]);
    assertIdentical(get["user-agent"], "Amazon CloudFront");
    assertUndefined(get["authorization"]);
    assertIdentical(post["authorization"], "Bearer token");
  });

  it("caches nothing where every header is forwarded", async () => {
    // Given a Behavior forwarding every header.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await legacyDistribution(simAws, page, {
      QueryString: true,
      Cookies: { Forward: "all" },
      Headers: { Quantity: 1, Items: ["*"] },
    });
    const request = {
      headers: { accept: "text/html", cookie: "session=a" },
    };

    // When a path is asked for twice.
    await simCfSiteRequest(simAws, distributionId, "/page", request);
    await simCfSiteRequest(simAws, distributionId, "/page", request);

    // Then both requests reached the Origin, whole.
    assertArrayLength(page.requests, 2);
    assertIdentical(page.requests[0]["accept"], "text/html");
  });

  it("filters the cookies where every header is forwarded", async () => {
    // Given a Behavior forwarding every header and no cookie.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await legacyDistribution(simAws, page, {
      QueryString: true,
      Cookies: { Forward: "none" },
      Headers: { Quantity: 1, Items: ["*"] },
    });

    // When a viewer sends both.
    await simCfSiteRequest(simAws, distributionId, "/page", {
      headers: { accept: "text/html", cookie: "session=a" },
    });

    // Then the Origin reads the header alone.
    assertIdentical(page.requests[0]?.["accept"], "text/html");
    assertUndefined(page.requests[0]["cookie"]);
  });

  it("reads wildcards in the cookie names", async () => {
    // Given a Behavior keying on every cookie of a family.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const distributionId = await legacyDistribution(simAws, page, {
      QueryString: false,
      Cookies: {
        Forward: "whitelist",
        WhitelistedNames: { Quantity: 2, Items: ["user.id_*", "lang?"] },
      },
    });

    // When requests differ in cookies the names match, and in ones they do not.
    const visit = async (cookie: string): Promise<void> => {
      await simCfSiteRequest(simAws, distributionId, "/page", {
        headers: { cookie },
      });
    };
    await visit("user.id_1=a");
    await visit("user.id_2=b");
    await visit("lang1=cy");
    await visit("lang=cy");
    await visit("userXid_1=a");

    // Then each match was keyed on and forwarded, and the last two shared an
    // entry that no cookie went into.
    assertArrayEquals(
      page.requests.map((request) => request["cookie"]),
      ["user.id_1=a", "user.id_2=b", "lang1=cy", undefined],
    );
  });

  it("reads the settings off a template", async () => {
    // Given a template's Distribution, whose lists are plain arrays.
    const simAws = new SimAws();
    const page = originPageFactory.make();
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "legacy-stack",
      template: {
        Resources: {
          Site: {
            Type: "AWS::CloudFront::Distribution",
            Properties: {
              DistributionConfig: {
                Enabled: true,
                Origins: [
                  {
                    Id: "api",
                    DomainName: await pageOrigin(simAws, page),
                    CustomOriginConfig: { OriginProtocolPolicy: "https-only" },
                  },
                ],
                DefaultCacheBehavior: {
                  TargetOriginId: "api",
                  ViewerProtocolPolicy: "allow-all",
                  ForwardedValues: {
                    QueryString: true,
                    QueryStringCacheKeys: ["page"],
                    Cookies: {
                      Forward: "whitelist",
                      WhitelistedNames: ["session"],
                    },
                    Headers: ["Accept-Language"],
                  },
                },
              },
            },
          },
        },
        Outputs: { SiteId: { Value: { Ref: "Site" } } },
      },
    });
    const distributionId = stack.output("SiteId");

    // When requests differ in a query string outside the key.
    await simCfSiteRequest(simAws, distributionId, "/list?page=1&seen=a");
    const held = await simCfSiteRequest(
      simAws,
      distributionId,
      "/list?page=1&seen=b",
    );

    // Then they share an entry.
    assertIdentical(held.headers.get("x-cache"), "Hit from cloudfront");
  });
});
