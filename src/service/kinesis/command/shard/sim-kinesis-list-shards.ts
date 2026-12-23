import type { BackgroundScheduler } from "../../../../util/background/background.js";
import { SimKinesisPage } from "../sim-kinesis-page.js";
import type { SimKinesisRequestOptions } from "../sim-kinesis-request-options.js";
import type { SimKinesisStreamAccess } from "../sim-kinesis-stream-access.js";
import type {
  SimListShardsCommand,
  SimListShardsCommandOutput,
} from "./shard.command.js";
import { simKinesisShardTest } from "./sim-kinesis-shard-filter.js";
import { simKinesisShardOutput } from "./sim-kinesis-shard-output.js";
import {
  assertSimKinesisCreatedAt,
  simKinesisShardListing,
  simKinesisShardPageSize,
} from "./sim-kinesis-shard-listing.js";
import { simKinesisShardPageToken } from "./sim-kinesis-shard-page-token.js";

interface SimKinesisListShardsProperties {
  readonly access: SimKinesisStreamAccess;
  readonly background: BackgroundScheduler;
}

/**
 * The command that lists a stream's shards.
 */
export class SimKinesisListShards {
  readonly #properties: SimKinesisListShardsProperties;

  constructor(properties: SimKinesisListShardsProperties) {
    this.#properties = properties;
  }

  /**
   * List a page of a stream's shards.
   *
   * A token carries the stream and the filter it was written for, so a request
   * for the next page is authorized against that stream.
   */
  handle(
    command: SimListShardsCommand,
    options?: SimKinesisRequestOptions,
  ): SimListShardsCommandOutput {
    const { access, background } = this.#properties;
    const { input } = command;
    const now = background.now();
    const listing = simKinesisShardListing(input, now);
    const stream = access.require("kinesis:ListShards", listing, options);

    assertSimKinesisCreatedAt(stream, input.StreamCreationTimestamp);
    stream.applyRetention(now);

    const isListed = simKinesisShardTest(listing.filter, stream, now);
    const page = new SimKinesisPage(
      stream.shards.filter((shard) => isListed(shard)),
      (shard) => shard.shardId,
      listing.after,
      simKinesisShardPageSize(input.MaxResults),
    );
    const after = page.hasMore ? page.items.at(-1)?.shardId : undefined;

    return {
      $metadata: {},
      Shards: page.items.map((shard) => simKinesisShardOutput(shard)),
      ...(after !== undefined && {
        NextToken: simKinesisShardPageToken(
          { ...listing, streamArn: stream.arn, after },
          now,
        ),
      }),
    };
  }
}
