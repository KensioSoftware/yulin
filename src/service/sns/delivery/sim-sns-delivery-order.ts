type SimSnsDeliveryTurn = () => Promise<void>;

/**
 * Keeps the deliveries of a FIFO topic to each subscription in the order they
 * were published.
 */
export class SimSnsDeliveryOrder {
  private readonly last = new Map<string, Promise<unknown>>();

  /**
   * One delivery to a subscription, held back until the one before it is done.
   */
  next(
    subscriptionArn: string,
    deliver: SimSnsDeliveryTurn,
  ): SimSnsDeliveryTurn {
    const previous = this.last.get(subscriptionArn);
    const { promise, resolve } = Promise.withResolvers<null>();

    this.last.set(subscriptionArn, promise);

    return async () => {
      await previous;

      try {
        await deliver();
      } finally {
        resolve(null);
      }
    };
  }
}
