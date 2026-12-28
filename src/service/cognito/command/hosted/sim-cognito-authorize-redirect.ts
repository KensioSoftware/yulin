function setAll(
  parameters: URLSearchParams,
  values: Iterable<readonly [string, string | undefined]>,
): void {
  for (const [name, value] of values) {
    if (value !== undefined) {
      parameters.set(name, value);
    }
  }
}

/**
 * The callback URL with an authorization code and the state in its query.
 */
export function simCognitoCodeRedirect(
  redirectUri: string,
  code: string,
  state: string | undefined,
): string {
  const location = new URL(redirectUri);

  setAll(location.searchParams, [
    ["code", code],
    ["state", state],
  ]);

  return location.href;
}

/**
 * The callback URL with the tokens and the state after its `#`, where only
 * script on the application's own page can read them.
 */
export function simCognitoTokenRedirect(
  redirectUri: string,
  tokens: ReadonlyMap<string, string>,
  state: string | undefined,
): string {
  const location = new URL(redirectUri);
  const parameters = new URLSearchParams();

  setAll(parameters, [...tokens, ["state", state]]);
  location.hash = parameters.toString();

  return location.href;
}
