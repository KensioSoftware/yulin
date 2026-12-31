/**
 * A function reading a repeated query string key and setting two cookies.
 */

import {
  CreateListenerCommand,
  CreateLoadBalancerCommand,
  CreateTargetGroupCommand,
  ModifyTargetGroupAttributesCommand,
  RegisterTargetsCommand,
} from "@aws-sdk/client-elastic-load-balancing-v2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type {
  SimElbV2MultiValueEvent,
  SimElbV2Result,
} from "@kensio/yulin/elbv2";
import { simElbV2Fetch } from "@kensio/yulin/elbv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const simLambda = simAws.lambda();
const elbV2 = simAws.elbV2();

const handler = (event: SimElbV2MultiValueEvent): SimElbV2Result => ({
  statusCode: 200,
  multiValueHeaders: { "set-cookie": ["cart=1", "seen=1"] },
  body: JSON.stringify(event.multiValueQueryStringParameters["size"]),
});

const search = await simLambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "search",
    Role: "arn:aws:iam::888888888888:role/SearchRole",
    Code: { ZipFile: makeLambdaZipFileInput(handler) },
  }),
);

await simLambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "search",
    StatementId: "elb-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "elasticloadbalancing.amazonaws.com",
  }),
);

const loadBalancer = await elbV2.createLoadBalancer(
  new CreateLoadBalancerCommand({ Name: "shop-alb" }),
);
const targetGroup = await elbV2.createTargetGroup(
  new CreateTargetGroupCommand({ Name: "search-tg", TargetType: "lambda" }),
);
const targetGroupArn = targetGroup.TargetGroups?.[0]?.TargetGroupArn;

await elbV2.modifyTargetGroupAttributes(
  new ModifyTargetGroupAttributesCommand({
    TargetGroupArn: targetGroupArn,
    Attributes: [{ Key: "lambda.multi_value_headers.enabled", Value: "true" }],
  }),
);
await elbV2.registerTargets(
  new RegisterTargetsCommand({
    TargetGroupArn: targetGroupArn,
    Targets: [{ Id: search.FunctionArn }],
  }),
);
await elbV2.createListener(
  new CreateListenerCommand({
    LoadBalancerArn: loadBalancer.LoadBalancers?.[0]?.LoadBalancerArn,
    Protocol: "HTTP",
    Port: 80,
    DefaultActions: [{ Type: "forward", TargetGroupArn: targetGroupArn }],
  }),
);

const dnsName = loadBalancer.LoadBalancers?.[0]?.DNSName;
const response = await simElbV2Fetch(
  simAws,
  `http://${dnsName}/search?size=8&size=9`,
);

console.log(await response.text()); // ["8","9"]
console.log(response.headers.getSetCookie()); // [ "cart=1", "seen=1" ]
