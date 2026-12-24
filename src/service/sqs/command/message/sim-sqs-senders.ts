import type { SimAwsResolvedCaller } from "../../../aws/caller/sim-aws-caller-resolver.js";
import type { SimAwsAccountId } from "../../../aws/sim-aws-account.js";
import type { SimIamAccountResolver } from "../../../iam/registry/sim-iam-account-resolver.js";
import { simStsCallerUserId } from "../../../sts/command/get-caller-identity/sim-sts-caller-user-id.js";

/**
 * Finds the unique id a message reports its sender as in `SenderId`.
 *
 * It is the id STS answers the same caller with: the User's id, the Role's id
 * joined to the session name, or the Account id for the Account root. A caller
 * with no simulated record behind it, such as a service principal, has none.
 */
export class SimSqsSenders {
  private readonly iam: SimIamAccountResolver | undefined;

  constructor(iam: SimIamAccountResolver | undefined) {
    this.iam = iam;
  }

  /**
   * The unique id of a caller, where it has one.
   */
  idOf(caller: SimAwsResolvedCaller): string | undefined {
    if (this.iam === undefined || caller.accountId === undefined) {
      return undefined;
    }

    return simStsCallerUserId(
      caller.arn,
      caller.accountId as SimAwsAccountId,
      this.iam,
    ).UserId;
  }
}
