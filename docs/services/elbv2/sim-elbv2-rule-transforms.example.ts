/**
 * A rule taking a path prefix off before a target sees the request.
 */

import {
  CreateListenerCommand,
  CreateLoadBalancerCommand,
  CreateRuleCommand,
  CreateTargetGroupCommand,
  DescribeRulesCommand,
} from "@aws-sdk/client-elastic-load-balancing-v2";

import { SimAws } from "@kensio/yulin";

const elbV2 = new SimAws().elbV2();

const loadBalancer = await elbV2.createLoadBalancer(
  new CreateLoadBalancerCommand({ Name: "shop-alb" }),
);
const targetGroup = await elbV2.createTargetGroup(
  new CreateTargetGroupCommand({ Name: "orders-tg", TargetType: "lambda" }),
);
const forward = {
  Type: "forward",
  TargetGroupArn: targetGroup.TargetGroups?.[0]?.TargetGroupArn,
} as const;

const listener = await elbV2.createListener(
  new CreateListenerCommand({
    LoadBalancerArn: loadBalancer.LoadBalancers?.[0]?.LoadBalancerArn,
    Protocol: "HTTP",
    Port: 80,
    DefaultActions: [forward],
  }),
);
const listenerArn = listener.Listeners?.[0]?.ListenerArn;

await elbV2.createRule(
  new CreateRuleCommand({
    ListenerArn: listenerArn,
    Priority: 10,
    Conditions: [{ Field: "path-pattern", Values: ["/orders/*"] }],
    Actions: [forward],
    Transforms: [
      {
        Type: "url-rewrite",
        // A request for /orders/42?full=1 reaches the target as /42?full=1.
        UrlRewriteConfig: {
          Rewrites: [{ Regex: "^/orders/(.*)$", Replace: "/$1" }],
        },
      },
    ],
  }),
);

const rules = await elbV2.describeRules(
  new DescribeRulesCommand({ ListenerArn: listenerArn }),
);
console.log(rules.Rules?.[0]?.Transforms[0]?.Type); // "url-rewrite"
