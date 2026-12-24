import type { SimQueryOperations } from "../../../serve/http/api/query/sim-query-operation.js";

/**
 * The topic permission operations simulated SNS serves over the Query
 * protocol.
 */
export function simSnsQueryPermissionOperations(): SimQueryOperations {
  return new Map([
    [
      "AddPermission",
      {
        input: (fields): Record<string, unknown> => ({
          TopicArn: fields.text("TopicArn"),
          Label: fields.text("Label"),
          AWSAccountId: fields.texts("AWSAccountId"),
          ActionName: fields.texts("ActionName"),
        }),
        result: (): string => "",
      },
    ],
    [
      "RemovePermission",
      {
        input: (fields): Record<string, unknown> => ({
          TopicArn: fields.text("TopicArn"),
          Label: fields.text("Label"),
        }),
        result: (): string => "",
      },
    ],
  ]);
}
