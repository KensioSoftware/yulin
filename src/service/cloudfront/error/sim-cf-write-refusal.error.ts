import { SimCloudFrontError } from "./sim-cloudfront.error.js";

/**
 * Simulated CloudFront InvalidIfMatchVersion error.
 *
 * What CloudFront answers when a write to a versioned resource carries no
 * `IfMatch` ETag.
 */
export class SimCloudFrontInvalidIfMatchVersion extends SimCloudFrontError {
  public override readonly name = "InvalidIfMatchVersion";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated CloudFront FunctionAlreadyExists error.
 *
 * A Function name is unique within an account.
 */
export class SimCloudFrontFunctionAlreadyExists extends SimCloudFrontError {
  public override readonly name = "FunctionAlreadyExists";

  constructor(message: string) {
    super(message, { httpStatusCode: 409 });
  }
}

/**
 * Simulated CloudFront FunctionInUse error.
 *
 * CloudFront will not delete a Function a cache Behavior is associated with.
 */
export class SimCloudFrontFunctionInUse extends SimCloudFrontError {
  public override readonly name = "FunctionInUse";

  constructor(message: string) {
    super(message, { httpStatusCode: 409 });
  }
}
