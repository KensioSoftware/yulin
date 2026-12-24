/**
 * What one record a caller is putting carries.
 */
export interface SimKinesisPut {
  readonly partitionKey: string;
  readonly explicitHashKey: bigint | undefined;
  readonly data: Uint8Array;
  readonly at: Date;
}

/**
 * Where a put record landed.
 */
export interface SimKinesisPutPlacement {
  readonly shardId: string;
  readonly sequenceNumber: string;
}
