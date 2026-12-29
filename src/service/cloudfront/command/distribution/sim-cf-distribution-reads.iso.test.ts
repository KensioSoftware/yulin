import {
  DeleteDistributionCommand,
  GetDistributionConfigCommand,
  ListDistributionsCommand,
  UpdateDistributionCommand,
} from "@aws-sdk/client-cloudfront";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertArrayLength,
  assertFalse,
  assertIdentical,
  assertInstanceOf,
  assertNotEqual,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { distributionETag } from "../../../../../test/cloudfront/etag.js";
import {
  simCfSiteBucket,
  simCfSiteDistributionConfig,
  simCfSiteDistributionId,
} from "../../../../../test/cloudfront/site-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import {
  SimCloudFrontInvalidArgument,
  SimCloudFrontNoSuchDistribution,
} from "../../error/sim-cloudfront.error.js";

describe("Reading sim CloudFront Distributions", () => {
  /**
   * Create disabled Distributions, which a test can go on to delete.
   */
  async function givenDistributions(
    simAws: SimAws,
    count: number,
  ): Promise<string[]> {
    const bucketName = `site-${faker.string.uuid()}`;
    await simCfSiteBucket(simAws, bucketName, {});
    const ids = await Promise.all(
      Array.from(
        { length: count },
        async () =>
          await simCfSiteDistributionId(
            simAws,
            simCfSiteDistributionConfig(bucketName, {
              CallerReference: faker.string.uuid(),
              Enabled: false,
            }),
          ),
      ),
    );
    await simAws.backgroundTasksComplete();

    return ids;
  }

  it("reads a config back in the shape an update takes", async () => {
    // Given a Distribution.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    const [id] = await givenDistributions(simAws, 1);

    // When its config is read, changed and sent back.
    const read = await simCloudFront.getDistributionConfig(
      new GetDistributionConfigCommand({ Id: id }),
    );
    const comment = faker.lorem.sentence();
    await simCloudFront.updateDistribution({
      input: {
        Id: id,
        IfMatch: read.ETag,
        DistributionConfig: { ...read.DistributionConfig, Comment: comment },
      },
    });

    // Then the change is held under a new ETag, with the rest as it was.
    const changed = await simCloudFront.getDistributionConfig(
      new GetDistributionConfigCommand({ Id: id }),
    );
    assertIdentical(changed.DistributionConfig?.Comment, comment);
    assertIdentical(
      changed.DistributionConfig.CallerReference,
      read.DistributionConfig?.CallerReference,
    );
    assertNotEqual(changed.ETag, read.ETag);
  });

  it("lists a Distribution with its config beside its status", async () => {
    // Given one Distribution, with an alternate domain name.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    const bucketName = `site-${faker.string.uuid()}`;
    await simCfSiteBucket(simAws, bucketName, {});
    const id = await simCfSiteDistributionId(
      simAws,
      simCfSiteDistributionConfig(bucketName, {
        Aliases: { Quantity: 1, Items: ["www.example.com"] },
      }),
    );

    // When the Account's Distributions are listed.
    const { DistributionList: list } = await simCloudFront.listDistributions(
      new ListDistributionsCommand({}),
    );

    // Then the summary says what it is and that it is still deploying.
    assertIdentical(list.Quantity, 1);
    assertIdentical(list.MaxItems, 100);
    assertFalse(list.IsTruncated);
    const [summary] = list.Items;
    assertIdentical(summary?.Id, id);
    assertIdentical(summary.Status, "InProgress");
    assertIdentical(summary.ETag, distributionETag(simCloudFront, id));
    assertTrue(summary.Enabled);
    assertArrayEquals([...(summary.Aliases?.Items ?? [])], ["www.example.com"]);
  });

  it("lists empty containers for the lists a config left out", async () => {
    // Given a Distribution whose config names no cache behaviors, custom error
    // responses or aliases.
    const simAws = new SimAws();
    await givenDistributions(simAws, 1);

    // When the Account's Distributions are listed.
    const { DistributionList: list } = await simAws
      .cloudFront()
      .listDistributions(new ListDistributionsCommand({}));

    // Then each list is there, and says it is empty.
    const [summary] = list.Items;
    assertIdentical(summary?.CacheBehaviors?.Quantity, 0);
    assertIdentical(summary.CustomErrorResponses?.Quantity, 0);
    assertIdentical(summary.Aliases?.Quantity, 0);
  });

  it("lists the custom error responses a config names", async () => {
    // Given a Distribution with one custom error response.
    const simAws = new SimAws();
    const bucketName = `site-${faker.string.uuid()}`;
    await simCfSiteBucket(simAws, bucketName, {});
    await simCfSiteDistributionId(
      simAws,
      simCfSiteDistributionConfig(bucketName, {
        CustomErrorResponses: { Quantity: 1, Items: [{ ErrorCode: 404 }] },
      }),
    );

    // When the Account's Distributions are listed.
    const { DistributionList: list } = await simAws
      .cloudFront()
      .listDistributions(new ListDistributionsCommand({}));

    // Then the summary carries it.
    const responses = list.Items[0]?.CustomErrorResponses;
    assertIdentical(responses?.Quantity, 1);
    assertIdentical(responses.Items?.[0]?.ErrorCode, 404);
  });

  it.each([
    { scope: "every resource", resource: "*", allowed: true },
    {
      scope: "the Distribution wildcard",
      resource: "arn:aws:cloudfront::*:distribution/*",
      allowed: false,
    },
  ])(
    "answers a listing granted on $scope with allowed: $allowed",
    async ({ resource, allowed }) => {
      // Given a Role granted ListDistributions on one resource.
      const simAws = new SimAws();
      await givenDistributions(simAws, 1);
      const roleName = `lister-${faker.string.uuid()}`;
      const { Role: role } = await simAws.iam().createRole(
        new CreateRoleCommand({
          RoleName: roleName,
          AssumeRolePolicyDocument: JSON.stringify({
            Version: "2012-10-17",
            Statement: [],
          }),
        }),
      );
      await simAws.iam().putRolePolicy(
        new PutRolePolicyCommand({
          RoleName: roleName,
          PolicyName: "ListDistributions",
          PolicyDocument: JSON.stringify({
            Version: "2012-10-17",
            Statement: {
              Effect: "Allow",
              Action: "cloudfront:ListDistributions",
              Resource: resource,
            },
          }),
        }),
      );
      const caller = { kind: "arn", arn: role.Arn } as const;

      // When the Role lists the Account's Distributions.
      const listing = simAws
        .cloudFront()
        .listDistributions(new ListDistributionsCommand({}), { caller });

      // Then only the grant on every resource allows it, since the action has
      // no resource-level permissions.
      if (allowed) {
        const { DistributionList: list } = await listing;
        assertIdentical(list.Quantity, 1);
      } else {
        const error = await assertThrowsErrorAsync(async () => await listing);
        assertInstanceOf(error, SimIamAccessDenied);
      }
    },
  );

  it("pages through the Distributions", async () => {
    // Given more Distributions than a page holds.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    const ids = await givenDistributions(simAws, 3);

    // When they are listed two at a time.
    const first = await simCloudFront.listDistributions(
      new ListDistributionsCommand({ MaxItems: 2 }),
    );
    const second = await simCloudFront.listDistributions(
      new ListDistributionsCommand({
        MaxItems: 2,
        Marker: first.DistributionList.NextMarker,
      }),
    );

    // Then two pages hold them all between them.
    assertTrue(first.DistributionList.IsTruncated);
    assertArrayLength(first.DistributionList.Items, 2);
    assertFalse(second.DistributionList.IsTruncated);
    assertUndefined(second.DistributionList.NextMarker);
    assertArrayEquals(
      [...first.DistributionList.Items, ...second.DistributionList.Items].map(
        (summary) => summary.Id,
      ),
      ids,
    );
  });

  it("lists what is left where the marker has been deleted", async () => {
    // Given a page whose Distributions a cleanup loop has deleted.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    const [firstId, , lastId] = await givenDistributions(simAws, 3);
    const page = await simCloudFront.listDistributions(
      new ListDistributionsCommand({ MaxItems: 2 }),
    );
    await Promise.all(
      page.DistributionList.Items.map(
        async ({ Id: id, ETag: etag }) =>
          await simCloudFront.deleteDistribution(
            new DeleteDistributionCommand({ Id: id, IfMatch: etag }),
          ),
      ),
    );
    assertIdentical(page.DistributionList.Items[0]?.Id, firstId);

    // When it asks for the next page.
    const next = await simCloudFront.listDistributions(
      new ListDistributionsCommand({
        MaxItems: 2,
        Marker: page.DistributionList.NextMarker,
      }),
    );

    // Then it gets the one that is left.
    assertArrayEquals(
      next.DistributionList.Items.map((summary) => summary.Id),
      [lastId],
    );
  });

  it.each([0, -1, 1.5])("refuses a page of %d items", async (maxItems) => {
    // Given a simulated CloudFront.
    const simCloudFront = new SimAws().cloudFront();

    // When a page of a size there is no such thing as is asked for.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simCloudFront.listDistributions(
          new ListDistributionsCommand({ MaxItems: maxItems }),
        ),
    );

    // Then it is refused.
    assertInstanceOf(error, SimCloudFrontInvalidArgument);
  });

  it("answers NoSuchDistribution for a config it does not hold", async () => {
    // Given a simulated CloudFront holding no Distribution.
    const simCloudFront = new SimAws().cloudFront();

    // When a config is read, and when one is written.
    const read = await assertThrowsErrorAsync(
      async () =>
        await simCloudFront.getDistributionConfig(
          new GetDistributionConfigCommand({ Id: "EMISSINGDISTRIB" }),
        ),
    );
    const write = await assertThrowsErrorAsync(
      async () =>
        await simCloudFront.updateDistribution(
          new UpdateDistributionCommand({
            Id: "EMISSINGDISTRIB",
            IfMatch: "ESTALEVERSION0",
            DistributionConfig: simCfSiteDistributionConfig("missing"),
          }),
        ),
    );

    // Then neither one is there.
    assertInstanceOf(read, SimCloudFrontNoSuchDistribution);
    assertInstanceOf(write, SimCloudFrontNoSuchDistribution);
  });

  it("denies a caller without permission to read them", async () => {
    // Given a Distribution, and a caller granted nothing.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    const [id] = await givenDistributions(simAws, 1);
    const options = { caller: { kind: "anonymous" } } as const;

    // When the caller reads its config, and lists the Account's.
    const read = await assertThrowsErrorAsync(
      async () =>
        await simCloudFront.getDistributionConfig(
          new GetDistributionConfigCommand({ Id: id }),
          options,
        ),
    );
    const listing = await assertThrowsErrorAsync(
      async () =>
        await simCloudFront.listDistributions(
          new ListDistributionsCommand({}),
          options,
        ),
    );

    // Then IAM denies each action by name.
    assertInstanceOf(read, SimIamAccessDenied);
    assertIdentical(read.action, "cloudfront:GetDistributionConfig");
    assertInstanceOf(listing, SimIamAccessDenied);
    assertIdentical(listing.action, "cloudfront:ListDistributions");
  });
});
