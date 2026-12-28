/**
 * A Distribution deployed from a template, for tests about the shapes
 * CloudFormation writes a cache Behavior in.
 *
 * This lives under `test/` for the same reasons as the rest of
 * `test/cloudfront/`.
 */

import { assertTypeString } from "@kensio/smartass";

import type { SimAws } from "../../src/service/aws/sim-aws.js";
import type { SimCfnTemplateValue } from "../../src/service/cloudformation/template/value/sim-cfn-template-value.js";

/**
 * Deploy a Distribution whose default Behavior carries these properties in
 * front of one custom Origin, answering with its ID.
 */
export async function cfnDistributionId(
  simAws: SimAws,
  originHostname: string,
  cacheBehavior: Record<string, SimCfnTemplateValue>,
): Promise<string> {
  const stack = await simAws.cloudFormation().deployTemplate({
    stackName: "behavior-template",
    template: {
      Resources: {
        Distribution: {
          Type: "AWS::CloudFront::Distribution",
          Properties: {
            DistributionConfig: {
              Enabled: true,
              Origins: [
                {
                  Id: "api",
                  DomainName: originHostname,
                  CustomOriginConfig: { OriginProtocolPolicy: "https-only" },
                },
              ],
              DefaultCacheBehavior: {
                TargetOriginId: "api",
                ViewerProtocolPolicy: "allow-all",
                ...cacheBehavior,
              },
            },
          },
        },
      },
      Outputs: { DistributionId: { Value: { Ref: "Distribution" } } },
    },
  });
  const distributionId = stack.outputs.get("DistributionId")?.value;

  assertTypeString(distributionId);

  return distributionId;
}
