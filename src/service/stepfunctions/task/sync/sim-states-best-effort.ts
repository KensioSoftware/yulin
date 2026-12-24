/**
 * Stop a job whose task was abandoned, whether or not it can be stopped.
 *
 * Step Functions makes one attempt at this. A role with no permission to stop
 * the job leaves it running, and the execution is over either way.
 */
export async function simStatesBestEffort(
  stop: () => Promise<unknown>,
): Promise<void> {
  try {
    await stop();
  } catch {
    // The job carries on, as it does on AWS.
  }
}
