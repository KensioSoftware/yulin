/**
 * The failure a task running past its `TimeoutSeconds` ends with.
 */
export const simStatesTimeoutError = "States.Timeout";

/**
 * The failure a task nothing has sent a heartbeat for ends with.
 */
export const simStatesHeartbeatTimeoutError = "States.HeartbeatTimeout";

/**
 * Whether an entry naming `States.Timeout` also takes this error.
 *
 * Step Functions documents `States.Timeout` as covering a missed heartbeat
 * too, and gives the missed heartbeat a narrower name of its own.
 */
export function isSimStatesTimeoutNamed(named: string, error: string): boolean {
  return (
    named === simStatesTimeoutError && error === simStatesHeartbeatTimeoutError
  );
}
