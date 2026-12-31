/** Something in an address header that may hold a comma of its own. */
type SimSesMimeEnclosure = "quotes" | "brackets" | "comment";

/**
 * The addresses of a header such as `To`, each with any display name it has.
 *
 * A comma inside quotes, angle brackets or a comment belongs to the address.
 *
 * https://www.rfc-editor.org/rfc/rfc5322#section-3.4
 */
export function simSesMimeAddresses(header = ""): readonly string[] {
  const addresses = [""];
  const open: SimSesMimeEnclosure[] = [];

  // An escaped character is taken together with its backslash.
  const characters = header.matchAll(/\\.|[^\\]|\\$/gsu);

  for (const [character] of characters) {
    if (character === "," && open.length === 0) {
      addresses.push("");
    } else {
      enclose(character, open);
      addresses.push((addresses.pop() ?? "") + character);
    }
  }

  return addresses
    .map((address) => address.trim())
    .filter((address) => address !== "");
}

/**
 * Follow one character into or out of whatever encloses it. Comments nest.
 */
function enclose(character: string, open: SimSesMimeEnclosure[]): void {
  const inside = open.at(-1);

  if (closing(inside) === character) {
    open.pop();
  } else if (character === "(" && inside !== "quotes") {
    open.push("comment");
  } else if (character === '"' && inside === undefined) {
    open.push("quotes");
  } else if (character === "<" && inside === undefined) {
    open.push("brackets");
  }
}

function closing(
  enclosure: SimSesMimeEnclosure | undefined,
): string | undefined {
  switch (enclosure) {
    case "quotes": {
      return '"';
    }
    case "brackets": {
      return ">";
    }
    case "comment": {
      return ")";
    }
    case undefined: {
      return undefined;
    }
  }
}
