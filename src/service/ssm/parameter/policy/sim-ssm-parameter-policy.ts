/**
 * The policy types Parameter Store has.
 */
export type SimSsmPolicyType =
  | "Expiration"
  | "ExpirationNotification"
  | "NoChangeNotification";

/**
 * Whether a policy has taken its action yet.
 */
export type SimSsmPolicyStatus = "Pending" | "Finished";

interface SimSsmParameterPolicyProperties {
  readonly type: SimSsmPolicyType;
  readonly text: string;

  /**
   * The instant an `Expiration` policy names, in milliseconds since the
   * epoch, or the length of time a notification policy names.
   */
  readonly milliseconds: number;
}

/**
 * One policy attached to one version of a parameter.
 */
export class SimSsmParameterPolicy {
  public readonly type: SimSsmPolicyType;

  /**
   * The policy as the request wrote it, on its own.
   */
  public readonly text: string;
  public status: SimSsmPolicyStatus = "Pending";

  private readonly milliseconds: number;

  constructor(properties: SimSsmParameterPolicyProperties) {
    this.type = properties.type;
    this.text = properties.text;
    this.milliseconds = properties.milliseconds;
  }

  /**
   * The same policy with its action still to take, for a later version.
   */
  renewed(): SimSsmParameterPolicy {
    return new SimSsmParameterPolicy({
      type: this.type,
      text: this.text,
      milliseconds: this.milliseconds,
    });
  }

  /**
   * When this policy acts.
   *
   * An `ExpirationNotification` counts back from the expiration, and never
   * acts on a parameter that has none.
   */
  dueAt(
    lastModifiedDate: Date,
    expiration: SimSsmParameterPolicy | undefined,
  ): Date | undefined {
    switch (this.type) {
      case "Expiration": {
        return new Date(this.milliseconds);
      }
      case "NoChangeNotification": {
        return new Date(lastModifiedDate.getTime() + this.milliseconds);
      }
      case "ExpirationNotification": {
        return expiration === undefined
          ? undefined
          : new Date(expiration.milliseconds - this.milliseconds);
      }
    }
  }
}
