import {
  CreateInvalidationCommand,
  ListInvalidationsCommand,
} from "@aws-sdk/client-cloudfront";
import {
  assertArrayEquals,
  assertFalse,
  assertNonNullable,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  countingOrigin,
  distributionServing,
} from "../../../../../test/cloudfront/cache-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";

/**
 * Ask a Distribution to clear a batch of paths.
 */
async function invalidatePaths(
  simAws: SimAws,
  distributionId: string,
  paths: readonly string[],
  callerReference: string,
): Promise<string> {
  const invalidation = await simAws.cloudFront().createInvalidation(
    new CreateInvalidationCommand({
      DistributionId: distributionId,
      InvalidationBatch: {
        CallerReference: callerReference,
        Paths: { Quantity: paths.length, Items: [...paths] },
      },
    }),
  );

  assertNonNullable(invalidation.Invalidation?.Id);

  return invalidation.Invalidation.Id;
}

describe("Listing invalidations a page at a time", () => {
  it("pages through a Distribution's invalidations", async () => {
    // Given three invalidations of one Distribution.
    const simAws = new SimAws();
    const distributionId = await distributionServing(
      simAws,
      await countingOrigin(simAws, { count: 0 }),
    );
    const oldest = await invalidatePaths(
      simAws,
      distributionId,
      ["/a"],
      "batch-a",
    );
    await invalidatePaths(simAws, distributionId, ["/b"], "batch-b");
    await invalidatePaths(simAws, distributionId, ["/c"], "batch-c");

    // When they are listed two at a time.
    const first = await simAws.cloudFront().listInvalidations(
      new ListInvalidationsCommand({
        DistributionId: distributionId,
        MaxItems: 2,
      }),
    );
    const second = await simAws.cloudFront().listInvalidations(
      new ListInvalidationsCommand({
        DistributionId: distributionId,
        MaxItems: 2,
        Marker: first.InvalidationList?.NextMarker,
      }),
    );

    // Then the first page says there is more, and the second is the last.
    assertTrue(first.InvalidationList?.IsTruncated);
    assertNonNullable(second.InvalidationList);
    assertFalse(second.InvalidationList.IsTruncated);
    assertArrayEquals(
      second.InvalidationList.Items.map(({ Id: id }) => id),
      [oldest],
    );
  });
});
