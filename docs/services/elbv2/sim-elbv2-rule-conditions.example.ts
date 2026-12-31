/**
 * Rules on the client address and on a header, matched by a regular expression.
 */

import {
  CreateListenerCommand,
  CreateLoadBalancerCommand,
  CreateRuleCommand,
} from "@aws-sdk/client-elastic-load-balancing-v2";

import { SimAws } from "@kensio/yulin";
import { simElbV2Fetch } from "@kensio/yulin/elbv2";

const simAws = new SimAws();
const elbV2 = simAws.elbV2();

const loadBalancer = await elbV2.createLoadBalancer(
  new CreateLoadBalancerCommand({ Name: "shop-alb" }),
);
const listener = await elbV2.createListener(
  new CreateListenerCommand({
    LoadBalancerArn: loadBalancer.LoadBalancers?.[0]?.LoadBalancerArn,
    Protocol: "HTTP",
    Port: 80,
    DefaultActions: [
      {
        Type: "fixed-response",
        FixedResponseConfig: { StatusCode: "200", MessageBody: "web" },
      },
    ],
  }),
);
const listenerArn = listener.Listeners?.[0]?.ListenerArn;

await elbV2.createRule(
  new CreateRuleCommand({
    ListenerArn: listenerArn,
    Priority: 10,
    Conditions: [
      { Field: "source-ip", SourceIpConfig: { Values: ["192.0.2.0/24"] } },
    ],
    Actions: [
      { Type: "fixed-response", FixedResponseConfig: { StatusCode: "403" } },
    ],
  }),
);
await elbV2.createRule(
  new CreateRuleCommand({
    ListenerArn: listenerArn,
    Priority: 20,
    Conditions: [
      {
        Field: "http-header",
        HttpHeaderConfig: {
          HttpHeaderName: "User-Agent",
          RegexValues: ["^curl/[0-9]+"],
        },
      },
    ],
    Actions: [
      {
        Type: "fixed-response",
        FixedResponseConfig: { StatusCode: "200", MessageBody: "for curl" },
      },
    ],
  }),
);

const url = `http://${loadBalancer.LoadBalancers?.[0]?.DNSName ?? ""}/`;

const blocked = await simElbV2Fetch(simAws, url, {
  headers: { "x-sim-aws-source-ip": "192.0.2.44" },
});
console.log(blocked.status); // 403

const curl = await simElbV2Fetch(simAws, url, {
  headers: { "user-agent": "curl/8.10.1" },
});
console.log(await curl.text()); // "for curl"
