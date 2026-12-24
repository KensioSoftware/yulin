import {
  simSdkCallerOptions,
  type SimSdkCommandRoute,
} from "../../../sdk/index.js";
import type * as simKinesisCommands from "../command/sim-kinesis-command.types.js";
import type { SimKinesis } from "../sim-kinesis.js";

/**
 * Routes the SDK Commands that list and reshard a stream's shards.
 */
export function simKinesisSdkShardRoutes(
  simKinesis: SimKinesis,
): readonly (readonly [string, SimSdkCommandRoute])[] {
  return [
    [
      "SplitShardCommand",
      async (command, context): Promise<unknown> =>
        await simKinesis.splitShard(
          command as simKinesisCommands.SimSplitShardCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "MergeShardsCommand",
      async (command, context): Promise<unknown> =>
        await simKinesis.mergeShards(
          command as simKinesisCommands.SimMergeShardsCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "UpdateShardCountCommand",
      async (command, context): Promise<unknown> =>
        await simKinesis.updateShardCount(
          command as simKinesisCommands.SimUpdateShardCountCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "ListShardsCommand",
      async (command, context): Promise<unknown> =>
        await simKinesis.listShards(
          command as simKinesisCommands.SimListShardsCommand,
          simSdkCallerOptions(context),
        ),
    ],
  ];
}
