import { makeSimCloudFrontETag } from "../sim-cf-etag.js";

/**
 * The JavaScript runtime a CloudFront Function is written against.
 */
export type SimCloudFrontFunctionRuntime =
  | "cloudfront-js-1.0"
  | "cloudfront-js-2.0";

export interface SimCffConfigurationProperties {
  /** The `FunctionConfig` comment, which CloudFront requires and reports. */
  readonly comment?: string | undefined;
  /** The `FunctionConfig` runtime this Function is written against. */
  readonly runtime?: SimCloudFrontFunctionRuntime | undefined;
  /** The source this Function was created with, which GetFunction reports. */
  readonly functionCode?: Uint8Array | undefined;
  /** When this Function was created, off the simulation's clock. */
  readonly createdTime?: Date | undefined;
  /** When this version was written, or the created time for the first one. */
  readonly lastModifiedTime?: Date | undefined;
}

/**
 * What one version of a CloudFront Function was written with, which every read
 * of that version reports.
 *
 * This is the `FunctionConfig` and `FunctionMetadata` pair the API answers
 * with, held together because they are written once and read together
 * afterwards. The Function itself is what runs; this is what it says
 * about itself.
 */
export class SimCffConfiguration {
  public readonly comment: string;
  public readonly runtime: SimCloudFrontFunctionRuntime;
  public readonly functionCode: Uint8Array;

  /**
   * When this Function was created, and when this version of it was written.
   */
  public readonly createdTime: Date;
  public readonly lastModifiedTime: Date;

  /**
   * The version of this Function a write has to carry to be accepted.
   */
  public readonly etag: string = makeSimCloudFrontETag();

  constructor(properties: SimCffConfigurationProperties = {}) {
    this.comment = properties.comment ?? "";
    this.runtime = properties.runtime ?? "cloudfront-js-2.0";
    this.functionCode = properties.functionCode ?? new Uint8Array();
    this.createdTime = properties.createdTime ?? new Date();
    this.lastModifiedTime = properties.lastModifiedTime ?? this.createdTime;
  }
}
