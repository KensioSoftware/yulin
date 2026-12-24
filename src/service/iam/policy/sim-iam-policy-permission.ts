import type {
  SimIamPolicyDocument,
  SimIamPolicyDocumentStatement,
} from "./sim-iam-policy.js";

/**
 * One permission as the `AddPermission` operations of SQS and SNS take it.
 */
export interface SimIamPermissionGrant {
  readonly label: string;
  readonly accountIds: readonly string[];
  readonly actions: readonly string[];
  readonly resource: string;
}

/**
 * The resource policy of one resource, as a list of labelled permissions.
 *
 * SQS and SNS both offer `AddPermission` and `RemovePermission` as shorthands
 * for writing one statement of the policy, using the label as its `Sid`.
 */
export class SimIamLabelledPermissions {
  private readonly document: SimIamPolicyDocument;

  /**
   * Read the permissions of a policy, starting an empty one under `defaultId`
   * for a resource with no policy yet.
   */
  constructor(document: SimIamPolicyDocument | undefined, defaultId: string) {
    this.document = document ?? { Version: "2012-10-17", Id: defaultId };
  }

  /**
   * Whether a statement carries a label.
   */
  has(label: string): boolean {
    return this.statements.some((statement) => statement.Sid === label);
  }

  /**
   * The policy with one more statement, allowing the root of each Account the
   * actions named.
   */
  with(grant: SimIamPermissionGrant): SimIamPolicyDocument {
    return this.documentOf([
      ...this.statements,
      {
        Sid: grant.label,
        Effect: "Allow",
        Principal: {
          AWS: oneOrMany(
            grant.accountIds.map((id) => `arn:aws:iam::${id}:root`),
          ),
        },
        Action: oneOrMany(grant.actions),
        Resource: grant.resource,
      },
    ]);
  }

  /**
   * The policy without the statements carrying a label, or nothing when that
   * leaves it empty.
   */
  without(label: string): SimIamPolicyDocument | undefined {
    const kept = this.statements.filter((statement) => statement.Sid !== label);

    return kept.length === 0 ? undefined : this.documentOf(kept);
  }

  private get statements(): readonly SimIamPolicyDocumentStatement[] {
    return [this.document.Statement ?? []].flat();
  }

  private documentOf(
    statements: readonly SimIamPolicyDocumentStatement[],
  ): SimIamPolicyDocument {
    return { ...this.document, Statement: statements };
  }
}

function oneOrMany(values: readonly string[]): string | readonly string[] {
  const [first, ...rest] = values;

  return first !== undefined && rest.length === 0 ? first : values;
}
