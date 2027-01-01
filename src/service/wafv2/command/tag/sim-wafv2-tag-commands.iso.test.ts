import {
  ListTagsForResourceCommand,
  TagResourceCommand,
  UntagResourceCommand,
  WAFV2Client,
} from "@aws-sdk/client-wafv2";
import {
  assertInstanceOf,
  assertObjectEquals,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimSdk } from "../../../../sdk/index.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import {
  SimWafInvalidParameterException,
  SimWafNonexistentItemException,
} from "../../error/sim-wafv2.error.js";
import { createSimWafWebAcl } from "../../sim-wafv2.fixture.js";
import { simWafCreateWebAclFactory } from "../web-acl/sim-waf-create-web-acl.factory.js";

describe("SimWafV2 tag commands", () => {
  it("tags, untags and lists through the SDK", async () => {
    // Given a tagged web ACL and an intercepted SDK client.
    const simAws = new SimAws();
    const { ARN: ResourceARN } = await createSimWafWebAcl(
      simAws.wafV2(),
      simWafCreateWebAclFactory.make({
        Tags: [{ Key: "Team", Value: "payments" }],
      }),
    );
    using simSdk = new SimSdk({ simAws });
    simSdk.intercept(WAFV2Client);
    const client = new WAFV2Client({ region: simAws.defaultRegionName });

    // When a tag is replaced, one added and one taken away.
    await client.send(
      new TagResourceCommand({
        ResourceARN,
        Tags: [
          { Key: "Team", Value: "orders" },
          { Key: "Stage", Value: "test" },
          { Key: "Old", Value: "" },
        ],
      }),
    );
    await client.send(
      new UntagResourceCommand({ ResourceARN, TagKeys: ["Old", "Absent"] }),
    );
    const listed = await client.send(
      new ListTagsForResourceCommand({ ResourceARN }),
    );

    // Then the list has what is left.
    assertObjectEquals(listed.TagInfoForResource ?? {}, {
      ResourceARN,
      TagList: [
        { Key: "Team", Value: "orders" },
        { Key: "Stage", Value: "test" },
      ],
    });
  });

  it("gives a policy the tags a request adds", async () => {
    // Given a role allowed to tag with one key only.
    const simAws = new SimAws();
    const waf = simAws.wafV2();
    const { ARN: ResourceARN } = await createSimWafWebAcl(
      waf,
      simWafCreateWebAclFactory.make(),
    );
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: ["wafv2:TagResource"],
        condition: { StringEquals: { "aws:RequestTag/Team": "orders" } },
      },
      simAws,
    );
    const caller = { kind: "arn", arn: role.Arn } as const;
    const tag = async (Value: string): Promise<object> =>
      waf.tagResource(
        { input: { ResourceARN, Tags: [{ Key: "Team", Value }] } },
        { caller },
      );

    // Then the value decides.
    await tag("orders");
    const denied = await assertThrowsErrorAsync(async () => tag("billing"));

    assertInstanceOf(denied, SimIamAccessDenied);
  });

  it("refuses a resource that is not there and a request naming none", async () => {
    // When tags are listed for each.
    const waf = new SimAws().wafV2();
    const missing = await assertThrowsErrorAsync(async () =>
      waf.listTagsForResource({
        input: {
          ResourceARN:
            "arn:aws:wafv2:us-east-1:888888888888:regional/ipset/a/b",
        },
      }),
    );
    const unnamed = await assertThrowsErrorAsync(async () =>
      waf.listTagsForResource({ input: {} }),
    );

    // Then each is refused.
    assertInstanceOf(missing, SimWafNonexistentItemException);
    assertInstanceOf(unnamed, SimWafInvalidParameterException);
  });
});
