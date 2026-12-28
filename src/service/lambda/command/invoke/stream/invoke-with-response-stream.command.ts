import type { SimResponseMetadata } from "../../../../aws/metadata/response-metadata.type.js";
import type { SimSdkEventStream } from "../../../../../sdk/index.js";
import type { SimInvokeCommandInput } from "../invoke.command.js";

/**
 * Minimal structural sim Lambda InvokeWithResponseStream command.
 */
export interface SimInvokeWithResponseStreamCommand {
  readonly input: SimInvokeWithResponseStreamCommandInput;
}

/**
 * Minimal structural sim Lambda InvokeWithResponseStream input.
 *
 * It takes what Invoke takes, except the `Event` invocation type.
 */
export interface SimInvokeWithResponseStreamCommandInput extends Omit<
  SimInvokeCommandInput,
  "InvocationType"
> {
  readonly InvocationType?: "RequestResponse" | "DryRun" | undefined;
}

/**
 * One event of a streamed response, with exactly one member set.
 */
export interface SimInvokeWithResponseStreamEvent {
  /** Some of the response, as the handler wrote it. */
  readonly PayloadChunk?: { readonly Payload: Uint8Array };

  /** The end of the response. */
  readonly InvokeComplete?: SimInvokeWithResponseStreamComplete;
}

/**
 * What closes a streamed response, naming the handler's error if it failed.
 */
export interface SimInvokeWithResponseStreamComplete {
  readonly ErrorCode?: string;
  readonly ErrorDetails?: string;
  readonly LogResult?: string;
}

/**
 * Minimal structural sim Lambda InvokeWithResponseStream output.
 */
export interface SimInvokeWithResponseStreamCommandOutput {
  readonly $metadata: SimResponseMetadata;
  readonly StatusCode: number;
  readonly ExecutedVersion?: string;
  readonly ResponseStreamContentType?: string;
  readonly EventStream?: SimSdkEventStream<SimInvokeWithResponseStreamEvent>;
}
