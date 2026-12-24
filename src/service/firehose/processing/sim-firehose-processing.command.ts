/**
 * One parameter of a processor, as a request carries it.
 */
export interface SimFirehoseProcessorParameter {
  readonly ParameterName?: string | undefined;
  readonly ParameterValue?: string | undefined;
}

/**
 * One processor of a destination, as a request carries it.
 */
export interface SimFirehoseProcessor {
  readonly Type?: string | undefined;
  readonly Parameters?: readonly SimFirehoseProcessorParameter[] | undefined;
}

/**
 * What a destination does to its records before it delivers them, as a request
 * carries it.
 */
export interface SimFirehoseProcessingConfiguration {
  readonly Enabled?: boolean | undefined;
  readonly Processors?: readonly SimFirehoseProcessor[] | undefined;
}
