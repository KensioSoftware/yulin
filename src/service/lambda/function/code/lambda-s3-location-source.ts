import { assertDefined } from "../../../../util/type-guard/defined.js";
import type {
  SimLambdaCodeInput,
  SimLambdaCodeInputNaming,
  SimLambdaS3LocationSource,
} from "./lambda-code-source.js";

/** Whether function code input names any part of an S3 object location. */
export function namesLambdaS3Location(code: SimLambdaCodeInput): boolean {
  return code.S3Bucket !== undefined || code.S3Key !== undefined;
}

/** The S3 object a function's code is read from, at the version named. */
export function lambdaS3LocationSource(
  code: SimLambdaCodeInput,
  naming: SimLambdaCodeInputNaming,
): SimLambdaS3LocationSource {
  const { S3Bucket, S3Key, S3ObjectVersion } = code;
  assertDefined(S3Bucket, `${naming.path}.S3Bucket required with S3Key`);
  assertDefined(S3Key, `${naming.path}.S3Key required with S3Bucket`);
  return {
    kind: "s3-location",
    bucketName: S3Bucket,
    objectKey: S3Key,
    objectVersion: S3ObjectVersion,
  };
}
