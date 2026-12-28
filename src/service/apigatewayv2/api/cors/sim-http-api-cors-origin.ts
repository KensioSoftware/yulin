/**
 * The two wildcard entries AWS documents beside `*` itself, each allowing any
 * origin of its scheme.
 */
const schemeWildcards = new Map([
  ["https://*", "https://"],
  ["http://*", "http://"],
]);

/**
 * Whether one `AllowOrigins` entry allows an origin.
 *
 * Every entry apart from the documented wildcards is compared as it stands.
 */
export function simHttpApiCorsOriginMatches(
  entry: string,
  origin: string,
): boolean {
  const scheme = schemeWildcards.get(entry);

  return scheme === undefined ? entry === origin : origin.startsWith(scheme);
}
