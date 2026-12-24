/**
 * Deploying a secret with a resource policy from a CloudFormation template.
 */

import { GetResourcePolicyCommand } from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "shared-secret-stack",
  template: {
    Resources: {
      ApiKey: {
        Type: "AWS::SecretsManager::Secret",
        Properties: { Name: "api-key", GenerateSecretString: {} },
      },
      ApiKeyPolicy: {
        Type: "AWS::SecretsManager::ResourcePolicy",
        Properties: {
          SecretId: { Ref: "ApiKey" },
          BlockPublicPolicy: true,
          ResourcePolicy: {
            Version: "2012-10-17",
            Statement: [
              {
                Effect: "Allow",
                Principal: { AWS: "arn:aws:iam::222222222222:root" },
                Action: "secretsmanager:GetSecretValue",
                Resource: "*",
              },
            ],
          },
        },
      },
    },
  },
});

await stack.waitForDeployComplete();

const attached = await simAws
  .secretsManager()
  .getResourcePolicy(new GetResourcePolicyCommand({ SecretId: "api-key" }));

console.log(attached.ResourcePolicy?.includes("222222222222")); // true
