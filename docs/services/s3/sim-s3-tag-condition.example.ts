/**
 * Letting a Role read only the Objects a scan has tagged as clean.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateBucketCommand,
  GetObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const simS3 = simAws.s3();
const simIam = simAws.iam();

await simS3.createBucket(new CreateBucketCommand({ Bucket: "uploads" }));
await simS3.putObject(
  new PutObjectCommand({ Bucket: "uploads", Key: "waiting.pdf", Body: "..." }),
);

const { Role } = await simIam.createRole(
  new CreateRoleCommand({
    RoleName: "Reader",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { Service: "lambda.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);
await simIam.putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "Reader",
    PolicyName: "ReadCleanUploads",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "s3:GetObject",
        Resource: "arn:aws:s3:::uploads/*",
        Condition: { StringEquals: { "s3:ExistingObjectTag/scan": "clean" } },
      },
    }),
  }),
);

try {
  await simS3.getObject(
    new GetObjectCommand({ Bucket: "uploads", Key: "waiting.pdf" }),
    { caller: { kind: "arn", arn: Role.Arn } },
  );
} catch (error) {
  console.log((error as Error).name); // AccessDenied
}
