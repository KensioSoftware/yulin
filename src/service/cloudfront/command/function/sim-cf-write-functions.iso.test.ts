import {
  CreateFunctionCommand,
  DeleteFunctionCommand,
  DescribeFunctionCommand,
  type FunctionConfig,
  GetFunctionCommand,
  ListFunctionsCommand,
  PublishFunctionCommand,
  UpdateFunctionCommand,
} from "@aws-sdk/client-cloudfront";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertNotEqual,
  assertResponseStatus,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { functionETag } from "../../../../../test/cloudfront/etag.js";
import {
  simCfSiteBucket,
  simCfSiteDistributionConfig,
  simCfSiteDistributionId,
  simCfSiteRequest,
} from "../../../../../test/cloudfront/site-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import {
  SimCloudFrontFunctionAlreadyExists,
  SimCloudFrontFunctionInUse,
} from "../../error/sim-cf-write-refusal.error.js";

describe("Changing a sim CloudFront Function", () => {
  const config: FunctionConfig = {
    Comment: "Answers at the edge",
    Runtime: "cloudfront-js-2.0",
  };

  /**
   * A Function answering every request with a status of its own.
   */
  function answering(statusCode: number): Buffer {
    return Buffer.from(
      `function handler(event) { return { statusCode: ${statusCode} }; }`,
    );
  }

  /**
   * A Function answering 201 on a Distribution's viewer requests.
   */
  async function givenAssociatedFunction(simAws: SimAws): Promise<{
    readonly name: string;
    readonly distributionId: string;
  }> {
    const name = `cff-${faker.string.uuid()}`;
    const bucketName = `site-${faker.string.uuid()}`;
    await simCfSiteBucket(simAws, bucketName, {});
    const created = await simAws.cloudFront().createFunction(
      new CreateFunctionCommand({
        Name: name,
        FunctionConfig: config,
        FunctionCode: answering(201),
      }),
    );
    await simAws.backgroundTasksComplete();
    const distributionId = await simCfSiteDistributionId(
      simAws,
      simCfSiteDistributionConfig(bucketName, {
        DefaultCacheBehavior: {
          TargetOriginId: "site-origin",
          ViewerProtocolPolicy: "allow-all",
          FunctionAssociations: {
            Quantity: 1,
            Items: [
              {
                EventType: "viewer-request",
                FunctionARN: created.FunctionMetadata.FunctionARN,
              },
            ],
          },
        },
      }),
    );
    await simAws.backgroundTasksComplete();

    return { name, distributionId };
  }

  it("runs an update once it has been published", async () => {
    // Given a Function a Distribution runs.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    const { name, distributionId } = await givenAssociatedFunction(simAws);

    // When its code is updated.
    const updated = await simCloudFront.updateFunction(
      new UpdateFunctionCommand({
        Name: name,
        FunctionConfig: { ...config, Comment: "Answers differently" },
        FunctionCode: answering(202),
        IfMatch: functionETag(simCloudFront, name),
      }),
    );
    const before = await simCfSiteRequest(simAws, distributionId, "/");

    // Then the Distribution runs the version published before it.
    assertIdentical(updated.FunctionSummary.Status, "UNPUBLISHED");
    assertResponseStatus(before, 201, await describeResponse(before));

    // And publishing it with the ETag of the update puts it in service.
    const published = await simCloudFront.publishFunction(
      new PublishFunctionCommand({ Name: name, IfMatch: updated.ETag }),
    );
    const after = await simCfSiteRequest(simAws, distributionId, "/");
    assertIdentical(
      published.FunctionSummary.FunctionConfig.Comment,
      "Answers differently",
    );
    assertResponseStatus(after, 202, await describeResponse(after));
  });

  it("runs the created version while its publication is pending", async () => {
    // Given a Function created and then updated, before either is published.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    const name = `cff-${faker.string.uuid()}`;
    const created = await simCloudFront.createFunction(
      new CreateFunctionCommand({
        Name: name,
        FunctionConfig: config,
        FunctionCode: answering(201),
      }),
    );
    await simCloudFront.updateFunction(
      new UpdateFunctionCommand({
        Name: name,
        FunctionConfig: { ...config, Comment: "Waiting" },
        FunctionCode: answering(202),
        IfMatch: created.ETag,
      }),
    );

    // When the version a Distribution would run is read.
    const versions = simCloudFront.getCloudFrontFunctionByName(name)?.versions;
    assertNonNullable(versions);
    assertUndefined(versions.live);

    // Then it is the created one, and stays so once that reaches LIVE.
    assertIdentical(versions.running.config.etag, created.ETag);
    await simAws.backgroundTasksComplete();
    assertIdentical(versions.running.config.etag, created.ETag);
  });

  it("reads each stage's own version", async () => {
    // Given a published Function with an update waiting.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    const { name } = await givenAssociatedFunction(simAws);
    await simCloudFront.updateFunction(
      new UpdateFunctionCommand({
        Name: name,
        FunctionConfig: { ...config, Comment: "Waiting" },
        FunctionCode: answering(202),
        IfMatch: functionETag(simCloudFront, name),
      }),
    );

    // When both stages are read.
    const live = await simCloudFront.describeFunction(
      new DescribeFunctionCommand({ Name: name, Stage: "LIVE" }),
    );
    const development = await simCloudFront.describeFunction(
      new DescribeFunctionCommand({ Name: name }),
    );
    const liveCode = await simCloudFront.getFunction(
      new GetFunctionCommand({ Name: name, Stage: "LIVE" }),
    );

    // Then LIVE is still the first version, under its own ETag.
    assertIdentical(
      live.FunctionSummary.FunctionConfig.Comment,
      config.Comment,
    );
    assertIdentical(
      development.FunctionSummary.FunctionConfig.Comment,
      "Waiting",
    );
    assertStringIncludes(
      Buffer.from(liveCode.FunctionCode).toString("utf8"),
      "201",
    );
    assertNotEqual(live.ETag, development.ETag);
  });

  it("refuses a second Function of the same name", async () => {
    // Given a Function.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    const creation = new CreateFunctionCommand({
      Name: `cff-${faker.string.uuid()}`,
      FunctionConfig: config,
      FunctionCode: answering(201),
    });
    await simCloudFront.createFunction(creation);

    // When it is created again.
    const error = await assertThrowsErrorAsync(
      async () => await simCloudFront.createFunction(creation),
    );

    // Then the name is taken.
    assertInstanceOf(error, SimCloudFrontFunctionAlreadyExists);
    assertIdentical(error.$metadata.httpStatusCode, 409);
  });

  it("refuses to delete a Function a Distribution runs", async () => {
    // Given a Function a Distribution runs.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    const { name, distributionId } = await givenAssociatedFunction(simAws);

    // When it is deleted.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simCloudFront.deleteFunction(
          new DeleteFunctionCommand({
            Name: name,
            IfMatch: functionETag(simCloudFront, name),
          }),
        ),
    );

    // Then the refusal names the Distribution, and the Function is still there.
    assertInstanceOf(error, SimCloudFrontFunctionInUse);
    assertStringIncludes(error.message, distributionId);
    assertNonNullable(simCloudFront.getCloudFrontFunctionByName(name));
  });

  it("pages through the Functions", async () => {
    // Given more Functions than a page holds.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    await Promise.all(
      Array.from(
        { length: 3 },
        async () =>
          await simCloudFront.createFunction(
            new CreateFunctionCommand({
              Name: `cff-${faker.string.uuid()}`,
              FunctionConfig: config,
              FunctionCode: answering(201),
            }),
          ),
      ),
    );

    // When they are listed two at a time.
    const first = await simCloudFront.listFunctions(
      new ListFunctionsCommand({ MaxItems: 2 }),
    );
    const second = await simCloudFront.listFunctions(
      new ListFunctionsCommand({
        MaxItems: 2,
        Marker: first.FunctionList.NextMarker,
      }),
    );

    // Then the second page holds the last of them.
    assertArrayLength(first.FunctionList.Items, 2);
    assertArrayLength(second.FunctionList.Items, 1);
    assertUndefined(second.FunctionList.NextMarker);
  });

  it("denies a caller without permission to change one", async () => {
    // Given a Function, and a caller granted nothing.
    const simAws = new SimAws();
    const simCloudFront = simAws.cloudFront();
    const { name } = await givenAssociatedFunction(simAws);
    const options = { caller: { kind: "anonymous" } } as const;
    const ifMatch = functionETag(simCloudFront, name);

    // When the caller updates and publishes it.
    const update = await assertThrowsErrorAsync(
      async () =>
        await simCloudFront.updateFunction(
          new UpdateFunctionCommand({
            Name: name,
            FunctionConfig: config,
            FunctionCode: answering(202),
            IfMatch: ifMatch,
          }),
          options,
        ),
    );
    const publication = await assertThrowsErrorAsync(
      async () =>
        await simCloudFront.publishFunction(
          new PublishFunctionCommand({ Name: name, IfMatch: ifMatch }),
          options,
        ),
    );

    // Then IAM denies each action by name.
    assertInstanceOf(update, SimIamAccessDenied);
    assertIdentical(update.action, "cloudfront:UpdateFunction");
    assertInstanceOf(publication, SimIamAccessDenied);
    assertIdentical(publication.action, "cloudfront:PublishFunction");
  });
});
