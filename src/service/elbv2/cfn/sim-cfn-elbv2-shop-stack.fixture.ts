import type { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import { simElbV2Fetch } from "../serve/sim-elbv2-fetch.js";
import { simCfnElbV2Output } from "./sim-cfn-elbv2.fixture.js";

export type SimCfnElbV2Properties = SimCfnTemplateValueRecord;

/**
 * What a test changes about the stack: extra properties for each Resource, and
 * further Resources.
 */
export interface SimCfnElbV2ShopParts {
  readonly alb?: SimCfnElbV2Properties;
  readonly targets?: SimCfnElbV2Properties;
  readonly listener?: SimCfnElbV2Properties;
  readonly rule?: SimCfnElbV2Properties;
  readonly resources?: SimCfnElbV2Properties;
}

/**
 * A fixed response saying which part of the configuration answered.
 */
export function simCfnElbV2Answers(body: string): SimCfnElbV2Properties[] {
  return [
    {
      Type: "fixed-response",
      FixedResponseConfig: { StatusCode: "200", MessageBody: body },
    },
  ];
}

/**
 * A load balancer, a target group, a listener and a rule, with the changes a
 * test names.
 */
export function simCfnElbV2ShopTemplate(parts: SimCfnElbV2ShopParts): {
  Resources: SimCfnTemplateValueRecord;
  Outputs: SimCfnTemplateValueRecord;
} {
  return {
    Resources: {
      Alb: {
        Type: "AWS::ElasticLoadBalancingV2::LoadBalancer",
        Properties: { Name: "shop-alb", ...parts.alb },
      },
      Targets: {
        Type: "AWS::ElasticLoadBalancingV2::TargetGroup",
        Properties: {
          Name: "checkout-tg",
          TargetType: "lambda",
          ...parts.targets,
        },
      },
      Listener: {
        Type: "AWS::ElasticLoadBalancingV2::Listener",
        Properties: {
          LoadBalancerArn: { Ref: "Alb" },
          Protocol: "HTTP",
          Port: 80,
          DefaultActions: simCfnElbV2Answers("default"),
          ...parts.listener,
        },
      },
      Rule: {
        Type: "AWS::ElasticLoadBalancingV2::ListenerRule",
        Properties: {
          ListenerArn: { Ref: "Listener" },
          Priority: 10,
          Conditions: [{ Field: "path-pattern", Values: ["/orders"] }],
          Actions: simCfnElbV2Answers("rule"),
          ...parts.rule,
        },
      },
      ...parts.resources,
    },
    Outputs: {
      DnsName: { Value: { "Fn::GetAtt": ["Alb", "DNSName"] } },
      Alb: { Value: { Ref: "Alb" } },
      Targets: { Value: { Ref: "Targets" } },
      Listener: { Value: { Ref: "Listener" } },
      Rule: { Value: { Ref: "Rule" } },
    },
  };
}

/**
 * Deploy the shop stack.
 */
export async function deploySimCfnElbV2Shop(
  simAws: SimAws,
  parts: SimCfnElbV2ShopParts = {},
): Promise<SimCfnDeployedStack> {
  const stack = await simAws.cloudFormation().deployTemplate({
    stackName: "shop-stack",
    template: simCfnElbV2ShopTemplate(parts),
  });
  await stack.waitForDeployComplete();

  return stack;
}

/**
 * Update the shop stack to a template with these changes and no earlier ones.
 */
export async function updateSimCfnElbV2Shop(
  simAws: SimAws,
  parts: SimCfnElbV2ShopParts,
): Promise<void> {
  const cloudFormation = simAws.cloudFormation();
  await cloudFormation.updateStack({
    input: {
      StackName: "shop-stack",
      TemplateBody: JSON.stringify(simCfnElbV2ShopTemplate(parts)),
    },
  });
  await cloudFormation.waitForStackUpdateComplete("shop-stack");
}

/**
 * The ARNs and the DNS name a stack reports, which an update in place keeps.
 */
export function simCfnElbV2Identities(
  stack: SimCfnDeployedStack,
): readonly string[] {
  return ["DnsName", "Alb", "Targets", "Listener", "Rule"].map((name) =>
    simCfnElbV2Output(stack, name),
  );
}

/**
 * The body a load balancer answers a URL with.
 */
export async function simElbV2BodyAt(
  simAws: SimAws,
  url: string,
): Promise<string> {
  const response = await simElbV2Fetch(simAws, url);

  return await response.text();
}
