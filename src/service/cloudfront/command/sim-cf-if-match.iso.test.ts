import {
  CreateFunctionCommand,
  DeleteDistributionCommand,
  DeleteFunctionCommand,
  GetDistributionConfigCommand,
  PublishFunctionCommand,
  UpdateDistributionCommand,
  UpdateFunctionCommand,
} from "@aws-sdk/client-cloudfront";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simCfSiteBucket,
  simCfSiteDistributionConfig,
  simCfSiteDistributionId,
} from "../../../../test/cloudfront/site-fixture.js";
import { SimAws } from "../../aws/sim-aws.js";
import { SimCloudFrontDistributionNotDisabled } from "../error/sim-cloudfront.error.js";

describe("IfMatch on sim CloudFront writes", () => {
  const functionCode = Buffer.from(
    "function handler(event) { return event.request; }",
  );

  function functionInput(name: string): {
    readonly Name: string;
    readonly FunctionCode: Buffer;
    readonly FunctionConfig: {
      readonly Comment: string;
      readonly Runtime: "cloudfront-js-2.0";
    };
  } {
    return {
      Name: name,
      FunctionCode: functionCode,
      FunctionConfig: { Comment: "Passes on", Runtime: "cloudfront-js-2.0" },
    };
  }

  it.each([
    { ifMatch: undefined, refusal: "InvalidIfMatchVersion" },
    { ifMatch: "ESTALEVERSION0", refusal: "PreconditionFailed" },
  ])(
    "refuses to update or delete a Distribution with $ifMatch",
    async ({ ifMatch, refusal }) => {
      // Given a Distribution.
      const simAws = new SimAws();
      const simCloudFront = simAws.cloudFront();
      const bucketName = `site-${faker.string.uuid()}`;
      await simCfSiteBucket(simAws, bucketName, {});
      const config = simCfSiteDistributionConfig(bucketName);
      const id = await simCfSiteDistributionId(simAws, config);

      // When it is written to with no ETag, or with one it does not have.
      const update = await assertThrowsErrorAsync(
        async () =>
          await simCloudFront.updateDistribution(
            new UpdateDistributionCommand({
              Id: id,
              IfMatch: ifMatch,
              DistributionConfig: { ...config, Comment: "Changed" },
            }),
          ),
      );
      const deletion = await assertThrowsErrorAsync(
        async () =>
          await simCloudFront.deleteDistribution(
            new DeleteDistributionCommand({ Id: id, IfMatch: ifMatch }),
          ),
      );

      // Then both are refused, and the Distribution is as it was.
      assertIdentical(update.name, refusal);
      assertIdentical(deletion.name, refusal);
      const held = await simCloudFront.getDistributionConfig(
        new GetDistributionConfigCommand({ Id: id }),
      );
      assertIdentical(held.DistributionConfig?.Comment, config.Comment);
    },
  );

  it.each([
    { ifMatch: undefined, refusal: "InvalidIfMatchVersion" },
    { ifMatch: "ESTALEVERSION0", refusal: "PreconditionFailed" },
  ])(
    "refuses to change a Function with $ifMatch",
    async ({ ifMatch, refusal }) => {
      // Given a Function.
      const simAws = new SimAws();
      const simCloudFront = simAws.cloudFront();
      const name = `cff-${faker.string.uuid()}`;
      await simCloudFront.createFunction(
        new CreateFunctionCommand(functionInput(name)),
      );

      // When each of the writes is sent with no ETag, or with a stale one.
      const errors = await Promise.all([
        assertThrowsErrorAsync(
          async () =>
            await simCloudFront.updateFunction(
              new UpdateFunctionCommand({
                ...functionInput(name),
                IfMatch: ifMatch,
              }),
            ),
        ),
        assertThrowsErrorAsync(
          async () =>
            await simCloudFront.publishFunction(
              new PublishFunctionCommand({ Name: name, IfMatch: ifMatch }),
            ),
        ),
        assertThrowsErrorAsync(
          async () =>
            await simCloudFront.deleteFunction(
              new DeleteFunctionCommand({ Name: name, IfMatch: ifMatch }),
            ),
        ),
      ]);

      // Then every one of them is refused.
      for (const error of errors) {
        assertIdentical(error.name, refusal);
      }
      assertNonNullable(simCloudFront.getCloudFrontFunctionByName(name));
    },
  );

  it("refuses to delete a disabled Distribution that is still deploying", async () => {
    // Given a Distribution disabled a moment ago.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    const bucketName = `site-${faker.string.uuid()}`;
    await simCfSiteBucket(simAws, bucketName, {});
    const config = simCfSiteDistributionConfig(bucketName);
    const id = await simCfSiteDistributionId(simAws, config);
    await simAws.backgroundTasksComplete();
    const read = await simCloudFront.getDistributionConfig(
      new GetDistributionConfigCommand({ Id: id }),
    );
    const disabled = await simCloudFront.updateDistribution(
      new UpdateDistributionCommand({
        Id: id,
        IfMatch: read.ETag,
        DistributionConfig: { ...config, Enabled: false },
      }),
    );
    const deletion = new DeleteDistributionCommand({
      Id: id,
      IfMatch: disabled.ETag,
    });

    // When it is deleted before the update has deployed.
    const error = await assertThrowsErrorAsync(
      async () => await simCloudFront.deleteDistribution(deletion),
    );

    // Then the deletion is refused until it has.
    assertInstanceOf(error, SimCloudFrontDistributionNotDisabled);
    assertStringIncludes(error.message, "still deploying");
    await simAws.backgroundTasksComplete();
    const deleted = await simCloudFront.deleteDistribution(deletion);
    assertIdentical(deleted.$metadata.httpStatusCode, 204);
  });
});
