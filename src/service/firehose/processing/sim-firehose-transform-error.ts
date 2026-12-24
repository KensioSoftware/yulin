/**
 * Why a record could not be processed, in the code and the words Firehose
 * documents for it.
 */
export interface SimFirehoseProcessingError {
  readonly errorCode: string;
  readonly errorMessage: string;
}

/** The function answered with something that is not a list of records. */
export const simFirehoseJsonProcessingError: SimFirehoseProcessingError = {
  errorCode: "Lambda.JsonProcessingException",
  errorMessage:
    "There was an error parsing returned records from the Lambda function. " +
    "Ensure that the returned records follow the status model required by " +
    "Amazon Data Firehose.",
};

/** The function answered twice for one record. */
export const simFirehoseDuplicatedRecordId: SimFirehoseProcessingError = {
  errorCode: "Lambda.DuplicatedRecordId",
  errorMessage:
    "Multiple records were returned with the same record ID. Ensure that the " +
    "Lambda function returns unique record IDs for each record.",
};

/** The function did not answer for a record. */
export const simFirehoseMissingRecordId: SimFirehoseProcessingError = {
  errorCode: "Lambda.MissingRecordId",
  errorMessage:
    "One or more record IDs were not returned. Ensure that the Lambda " +
    "function returns all received record IDs.",
};

/** The function said it could not process a record. */
export const simFirehoseProcessingFailedStatus: SimFirehoseProcessingError = {
  errorCode: "Lambda.ProcessingFailedStatus",
  errorMessage: "ProcessingFailed status set for record",
};

/** The handler threw. */
export const simFirehoseFunctionError: SimFirehoseProcessingError = {
  errorCode: "Lambda.FunctionError",
  errorMessage:
    "The Lambda function was successfully invoked but it returned an error " +
    "result.",
};

/** A record has no value for a partition key its prefix takes. */
export const simFirehoseMissingPartitionKey: SimFirehoseProcessingError = {
  errorCode: "DynamicPartitioning.MetadataExtractionFailed",
  errorMessage: "partitionKeys values must not be null or empty",
};
