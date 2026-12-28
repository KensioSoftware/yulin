import {
  type BackgroundScheduler,
  BackgroundTasks,
} from "../../util/background/background.js";
import type { SimSdkCommandRouter } from "../../sdk/router/sim-sdk-command-router.type.js";
import type { SimAwsAccountRegionScope } from "../aws/sim-aws-account-region-scope.js";
import { simAwsAccountRegionScopeFactory } from "../aws/sim-aws-account-region-scope.factory.js";
import type { SimIamInterServiceAuthZ } from "../iam/authorize/sim-iam-inter-service-auth-z.js";
import { simIamInRegion } from "../iam/authorize/sim-iam-region-auth-z.js";
import { simKinesisTagConditionIam } from "./stream/sim-kinesis-resource-tags.js";
import type * as simKinesisCommands from "./command/sim-kinesis-command.types.js";
import { SimKinesisCommands } from "./command/sim-kinesis-commands.js";
import type { SimKinesisRequestOptions } from "./command/sim-kinesis-request-options.js";
import { SimKinesisCfnResourceFactory } from "./cfn/sim-kinesis-cfn-resource-factory.js";
import { SimKinesisSdkCommandRouter } from "./sdk/sim-kinesis-sdk-command-router.js";
import type { SimKinesisStream } from "./stream/sim-kinesis-stream.js";
import { SimKinesisStreamActivity } from "./stream/sim-kinesis-stream-activity.js";
import { SimKinesisStreamStore } from "./stream/sim-kinesis-stream-store.js";

interface SimKinesisProperties {
  readonly accountRegionScope?: SimAwsAccountRegionScope;
  readonly iam?: SimIamInterServiceAuthZ;
  readonly background?: BackgroundScheduler;
}

/**
 * Simulated Kinesis Data Streams. Handles SDK commands. Emulates AWS behaviour
 * and state.
 *
 * Streams are scoped to an account and region, as they are on real AWS. A
 * stream name is unique within one of those scopes, and the ARN a request
 * reaches a stream by names the region.
 *
 * A record goes to the open shard whose slice of the hash key space its
 * partition key hashes into. Resharding closes a shard and opens its children,
 * and a closed shard keeps its records until retention drops them.
 *
 * Enhanced fan-out is unsimulated. A consumer reads through `GetRecords`, which
 * is the shared throughput path every stream has.
 */
export class SimKinesis {
  private readonly streams = new SimKinesisStreamStore();
  private readonly activity: SimKinesisStreamActivity;
  private readonly commands: SimKinesisCommands;
  private readonly background: BackgroundScheduler;
  private readonly sdkRouter = new SimKinesisSdkCommandRouter(this);
  private readonly cfnFactory = new SimKinesisCfnResourceFactory({
    kinesis: this,
  });

  constructor(properties: SimKinesisProperties = {}) {
    const {
      accountRegionScope = simAwsAccountRegionScopeFactory.make(),
      background = new BackgroundTasks(),
    } = properties;

    const iam = simKinesisTagConditionIam(
      simIamInRegion(properties.iam, accountRegionScope.regionName),
      this.streams,
    );

    this.background = background;
    this.activity = new SimKinesisStreamActivity(background);
    this.commands = new SimKinesisCommands({
      streams: this.streams,
      activity: this.activity,
      iam,
      background,
      accountRegionScope,
    });
  }

  /**
   * Find a stream by name.
   *
   * This is the simulator's own accessor, for tests seeding or inspecting
   * stream state without going through a Command and its authorization.
   */
  findStream(name: string): SimKinesisStream | undefined {
    return this.streams.find(name);
  }

  /**
   * Get the streams of this service, for a consumer that cannot poll them
   * continuously.
   *
   * A Lambda event source mapping is what this exists for. It says when a
   * record has been put, so a poller has something to wake on.
   */
  streamActivity(): SimKinesisStreamActivity {
    return this.activity;
  }

  /** Handle a CreateStream Command from the SDK. */
  async createStream(
    command: simKinesisCommands.SimCreateStreamCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimCreateStreamCommandOutput> {
    await this.background.sequence();
    return this.commands.streamCreation.handle(command, options);
  }

  /** Handle a DeleteStream Command from the SDK. */
  async deleteStream(
    command: simKinesisCommands.SimDeleteStreamCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimDeleteStreamCommandOutput> {
    await this.background.sequence();
    return this.commands.streams.deleteStream(command, options);
  }

  /** Handle a ListStreams Command from the SDK. */
  async listStreams(
    command: simKinesisCommands.SimListStreamsCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimListStreamsCommandOutput> {
    await this.background.sequence();
    return this.commands.streams.listStreams(command, options);
  }

  /** Handle a DescribeStream Command from the SDK. */
  async describeStream(
    command: simKinesisCommands.SimDescribeStreamCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimDescribeStreamCommandOutput> {
    await this.background.sequence();
    return this.commands.streams.describeStream(command, options);
  }

  /** Handle a DescribeStreamSummary Command from the SDK. */
  async describeStreamSummary(
    command: simKinesisCommands.SimDescribeStreamSummaryCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimDescribeStreamSummaryCommandOutput> {
    await this.background.sequence();
    return this.commands.streams.describeStreamSummary(command, options);
  }

  /** Handle an IncreaseStreamRetentionPeriod Command from the SDK. */
  async increaseStreamRetentionPeriod(
    command: simKinesisCommands.SimIncreaseStreamRetentionPeriodCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimStreamRetentionPeriodCommandOutput> {
    await this.background.sequence();
    return this.commands.retention.increase(command, options);
  }

  /** Handle a DecreaseStreamRetentionPeriod Command from the SDK. */
  async decreaseStreamRetentionPeriod(
    command: simKinesisCommands.SimDecreaseStreamRetentionPeriodCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimStreamRetentionPeriodCommandOutput> {
    await this.background.sequence();
    return this.commands.retention.decrease(command, options);
  }

  /** Handle a PutRecord Command from the SDK. */
  async putRecord(
    command: simKinesisCommands.SimPutRecordCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimPutRecordCommandOutput> {
    await this.background.sequence();
    return this.commands.puts.putRecord(command, options);
  }

  /** Handle a PutRecords Command from the SDK. */
  async putRecords(
    command: simKinesisCommands.SimPutRecordsCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimPutRecordsCommandOutput> {
    await this.background.sequence();
    return this.commands.puts.putRecords(command, options);
  }

  /** Handle a GetShardIterator Command from the SDK. */
  async getShardIterator(
    command: simKinesisCommands.SimGetShardIteratorCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimGetShardIteratorCommandOutput> {
    await this.background.sequence();
    return this.commands.reads.getShardIterator(command, options);
  }

  /** Handle a GetRecords Command from the SDK. */
  async getRecords(
    command: simKinesisCommands.SimGetRecordsCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimGetRecordsCommandOutput> {
    await this.background.sequence();
    return this.commands.reads.getRecords(command, options);
  }

  /** Handle a SplitShard Command from the SDK. */
  async splitShard(
    command: simKinesisCommands.SimSplitShardCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimSplitShardCommandOutput> {
    await this.background.sequence();
    return this.commands.resharding.splitShard(command, options);
  }

  /** Handle a MergeShards Command from the SDK. */
  async mergeShards(
    command: simKinesisCommands.SimMergeShardsCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimMergeShardsCommandOutput> {
    await this.background.sequence();
    return this.commands.resharding.mergeShards(command, options);
  }

  /** Handle an UpdateShardCount Command from the SDK. */
  async updateShardCount(
    command: simKinesisCommands.SimUpdateShardCountCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimUpdateShardCountCommandOutput> {
    await this.background.sequence();
    return this.commands.resharding.updateShardCount(command, options);
  }

  /** Handle a ListShards Command from the SDK. */
  async listShards(
    command: simKinesisCommands.SimListShardsCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimListShardsCommandOutput> {
    await this.background.sequence();
    return this.commands.shardListing.handle(command, options);
  }

  /** Handle an AddTagsToStream Command from the SDK. */
  async addTagsToStream(
    command: simKinesisCommands.SimAddTagsToStreamCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimKinesisTagChangeOutput> {
    await this.background.sequence();
    return this.commands.tags.addTagsToStream(command, options);
  }

  /** Handle a RemoveTagsFromStream Command from the SDK. */
  async removeTagsFromStream(
    command: simKinesisCommands.SimRemoveTagsFromStreamCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimKinesisTagChangeOutput> {
    await this.background.sequence();
    return this.commands.tags.removeTagsFromStream(command, options);
  }

  /** Handle a ListTagsForStream Command from the SDK. */
  async listTagsForStream(
    command: simKinesisCommands.SimListTagsForStreamCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimListTagsForStreamCommandOutput> {
    await this.background.sequence();
    return this.commands.tags.listTagsForStream(command, options);
  }

  /** Handle a TagResource Command from the SDK. */
  async tagResource(
    command: simKinesisCommands.SimKinesisTagResourceCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimKinesisTagChangeOutput> {
    await this.background.sequence();
    return this.commands.tags.tagResource(command, options);
  }

  /** Handle an UntagResource Command from the SDK. */
  async untagResource(
    command: simKinesisCommands.SimKinesisUntagResourceCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimKinesisTagChangeOutput> {
    await this.background.sequence();
    return this.commands.tags.untagResource(command, options);
  }

  /** Handle a ListTagsForResource Command from the SDK. */
  async listTagsForResource(
    command: simKinesisCommands.SimKinesisListTagsForResourceCommand,
    options?: SimKinesisRequestOptions,
  ): Promise<simKinesisCommands.SimKinesisListTagsForResourceCommandOutput> {
    await this.background.sequence();
    return this.commands.tags.listTagsForResource(command, options);
  }

  /**
   * Get this service's SDK Command router for SDK client interception.
   */
  sdkCommandRouter(): SimSdkCommandRouter {
    return this.sdkRouter;
  }

  /**
   * Get this service's CloudFormation Resource factory.
   */
  cfnResourceFactory(): SimKinesisCfnResourceFactory {
    return this.cfnFactory;
  }
}
