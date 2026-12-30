import type { SimBedrockRecordedInvocation } from "./sim-bedrock-recorded-invocation.js";

/**
 * Every invocation one simulated Bedrock scope has accepted, oldest first.
 */
export class SimBedrockInvocationRecords {
  readonly #invocations: SimBedrockRecordedInvocation[] = [];

  get invocations(): readonly SimBedrockRecordedInvocation[] {
    return [...this.#invocations];
  }

  add(invocation: SimBedrockRecordedInvocation): void {
    this.#invocations.push(invocation);
  }
}
