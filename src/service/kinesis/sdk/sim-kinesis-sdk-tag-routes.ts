import {
  simSdkCallerOptions,
  type SimSdkCommandRoute,
} from "../../../sdk/index.js";
import type * as simKinesisCommands from "../command/sim-kinesis-command.types.js";
import type { SimKinesis } from "../sim-kinesis.js";

/**
 * Routes the SDK Commands that read and change a stream's tags.
 */
export function simKinesisSdkTagRoutes(
  simKinesis: SimKinesis,
): readonly (readonly [string, SimSdkCommandRoute])[] {
  return [
    [
      "AddTagsToStreamCommand",
      async (command, context): Promise<unknown> =>
        await simKinesis.addTagsToStream(
          command as simKinesisCommands.SimAddTagsToStreamCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "RemoveTagsFromStreamCommand",
      async (command, context): Promise<unknown> =>
        await simKinesis.removeTagsFromStream(
          command as simKinesisCommands.SimRemoveTagsFromStreamCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "ListTagsForStreamCommand",
      async (command, context): Promise<unknown> =>
        await simKinesis.listTagsForStream(
          command as simKinesisCommands.SimListTagsForStreamCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "TagResourceCommand",
      async (command, context): Promise<unknown> =>
        await simKinesis.tagResource(
          command as simKinesisCommands.SimKinesisTagResourceCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "UntagResourceCommand",
      async (command, context): Promise<unknown> =>
        await simKinesis.untagResource(
          command as simKinesisCommands.SimKinesisUntagResourceCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "ListTagsForResourceCommand",
      async (command, context): Promise<unknown> =>
        await simKinesis.listTagsForResource(
          command as simKinesisCommands.SimKinesisListTagsForResourceCommand,
          simSdkCallerOptions(context),
        ),
    ],
  ];
}
