/**
 * What made a simulated user pool send a message.
 *
 * A user signing itself up, that user asking for another code, an
 * administrator creating a user, a sign-in being challenged for a code sent by
 * text message, a password being reset, an email address or phone number being
 * changed, and a signed-in user asking to verify one.
 *
 * `ForgotPassword` covers the reset an administrator starts as well as the one
 * the user asks for, because real Cognito sends both under the one
 * `CustomMessage_ForgotPassword` trigger source.
 *
 * `SimCognitoTriggerOccasion.customMessage` turns one of these into the
 * occasion the `CustomMessage` trigger fires for.
 */
export type SimCognitoMessageOccasion =
  | "SignUp"
  | "ResendCode"
  | "AdminCreateUser"
  | "Authentication"
  | "ForgotPassword"
  | "UpdateUserAttribute"
  | "VerifyUserAttribute";
