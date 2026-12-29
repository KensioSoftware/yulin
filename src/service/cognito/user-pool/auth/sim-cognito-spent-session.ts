import type { SimCognitoAuthSession } from "./sim-cognito-auth-session.js";
import type { SimCognitoPoolAuth } from "./sim-cognito-pool-auth.js";

/**
 * Judge an answer, spending the session it came with.
 *
 * The session goes before the judging starts, and a second answer sent in the
 * meantime is refused. It comes back only where the judging failed, because
 * that answer was never judged.
 */
export async function spendSimCognitoAuthSession<Verdict>(
  auth: SimCognitoPoolAuth,
  session: SimCognitoAuthSession,
  judge: () => Promise<Verdict>,
): Promise<Verdict> {
  auth.removeSession(session);

  try {
    return await judge();
  } catch (error) {
    auth.addSession(session);
    throw error;
  }
}
