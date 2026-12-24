import type { CommandHandler } from "../../../../command/command-handler.js";
import {
  type BackgroundScheduler,
  BackgroundTasks,
} from "../../../../util/background/background.js";
import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimS3RequestOptions } from "../sim-s3-request-options.js";
import {
  SimIamAllowAllAuth,
  type SimIamInterServiceAuthZ,
} from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import type {
  SimS3Bucket,
  SimS3BucketName,
} from "../../bucket/sim-s3-bucket.js";
import type { SimS3ObjectNotifier } from "../../notification/sim-s3-object-notifier.js";
import { requireSimS3Bucket } from "../require-sim-s3-bucket.js";
import { DeleteObjectRemoval } from "./delete-object-removal.js";
import type {
  SimDeleteObjectCommand,
  SimDeleteObjectCommandOutput,
} from "./delete-object.command.js";

interface DeleteObjectCommandHandlerProperties {
  readonly buckets: Map<SimS3BucketName, SimS3Bucket>;
  readonly iam?: SimIamInterServiceAuthZ;
  readonly background?: BackgroundScheduler;
  readonly notifications: SimS3ObjectNotifier;
}

/**
 * Simulated S3 DeleteObjectCommand handler.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/s3/command/DeleteObjectCommand/
 */
export class DeleteObjectCommandHandler implements CommandHandler<
  SimDeleteObjectCommand,
  SimDeleteObjectCommandOutput
> {
  private readonly buckets: Map<SimS3BucketName, SimS3Bucket>;
  private readonly background: BackgroundScheduler;
  private readonly removal: DeleteObjectRemoval;

  constructor(properties: DeleteObjectCommandHandlerProperties) {
    const {
      buckets,
      iam = new SimIamAllowAllAuth(),
      background = new BackgroundTasks(),
    } = properties;

    this.buckets = buckets;
    this.background = background;
    this.removal = new DeleteObjectRemoval({
      notifications: properties.notifications,
      iam,
    });
  }

  /**
   * Authorize and remove an Object from a Bucket.
   *
   * A missing Bucket is reported, but a missing key is not. Real S3 answers a
   * deletion the same way whether or not the Object was there, so code that
   * deletes something twice sees the same success both times.
   */
  async handle(
    command: SimDeleteObjectCommand,
    options?: SimS3RequestOptions,
  ): Promise<SimDeleteObjectCommandOutput> {
    const { Bucket, Key, VersionId, IfMatch, BypassGovernanceRetention } =
      command.input;
    assertDefined(Bucket, "DeleteObjectCommand.input.Bucket");
    assertDefined(Key, "DeleteObjectCommand.input.Key");

    const bucket = requireSimS3Bucket(this.buckets, Bucket as SimS3BucketName);

    await this.background.sequence();

    return await this.removal.remove({
      bucket,
      key: Key,
      versionId: VersionId,
      ifMatch: IfMatch,
      bypassGovernance: BypassGovernanceRetention,
      options,
    });
  }
}
