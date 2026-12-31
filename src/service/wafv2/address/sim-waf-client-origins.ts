import { SimWafDeclarationError } from "../error/sim-wafv2.error.js";
import { SimWafDeclaredAddressRange } from "./sim-waf-address-range.js";

/**
 * Where a test says the requests from some addresses come from.
 */
export interface SimWafClientOriginDeclaration {
  /** The two-letter ISO 3166-1 code of the country, such as `GB`. */
  readonly country?: string | undefined;

  /**
   * The ISO 3166-2 region within the country, without the country's own code.
   * Texas is `TX` in the country `US`.
   */
  readonly region?: string | undefined;

  /** The number of the network the addresses belong to. */
  readonly asn?: number | undefined;
}

/**
 * Where one client address comes from, as a rule reads it.
 */
export interface SimWafClientOrigin {
  readonly country: string;
  readonly region: string;
  readonly asn: number;
}

/** What AWS WAF calls a country or a region it cannot work out. */
const unknownPlace = "XX";

/** The network number AWS WAF gives an address it cannot map to one. */
const unmappedAsn = 0;

/**
 * The countries, regions and networks a test declared for client addresses.
 *
 * AWS looks these up in a location database, and this simulation carries
 * none. A test says where the addresses it uses are:
 *
 * ```typescript
 * simAws.wafV2().clientOrigins().onAddress("203.0.113.0/24", {
 *   country: "GB",
 *   asn: 64500,
 * });
 * ```
 *
 * An address nothing was declared for is in the country and region `XX` and
 * the network 0, the values AWS WAF gives an address it cannot place.
 */
export class SimWafClientOrigins {
  readonly #ranges: SimWafDeclaredAddressRange<SimWafClientOriginDeclaration>[] =
    [];

  /**
   * Declare where the requests from one address or one CIDR range come from.
   *
   * Declaring the same range again replaces it, however it is written. The
   * narrowest range holding an address decides for it.
   */
  onAddress(range: string, declaration: SimWafClientOriginDeclaration): void {
    this.#ranges.push(
      SimWafDeclaredAddressRange.read(range, checkedOrigin(declaration)),
    );
  }

  /**
   * Where one client address comes from.
   */
  originOf(address: string): SimWafClientOrigin {
    // Two ranges as narrow as each other that hold one address are the same
    // range, and the sort keeps the later declaration last.
    const declared = this.#ranges
      .filter((range) => range.holds(address))
      .toSorted((left, right) => left.prefixLength - right.prefixLength)
      .at(-1)?.declared;

    return {
      country: declared?.country ?? unknownPlace,
      region: declared?.region ?? unknownPlace,
      asn: declared?.asn ?? unmappedAsn,
    };
  }
}

/**
 * Check a declaration names a country, region and network as AWS writes them.
 *
 * A country of `gb` or `UK` would match no rule, and the test would pass for
 * the wrong reason.
 */
function checkedOrigin(
  declaration: SimWafClientOriginDeclaration,
): SimWafClientOriginDeclaration {
  const { country, region, asn } = declaration;

  if (country !== undefined && !/^[A-Z]{2}$/u.test(country)) {
    throw new SimWafDeclarationError(
      `A declared country is a two-letter ISO 3166-1 code in upper case, and ` +
        `${country} is not one`,
    );
  }

  if (region !== undefined && !/^[\dA-Z]{1,3}$/u.test(region)) {
    throw new SimWafDeclarationError(
      `A declared region is the ISO 3166-2 code without its country, such as ` +
        `TX, and ${region} is not one`,
    );
  }

  if (region !== undefined && country === undefined) {
    throw new SimWafDeclarationError(
      `The declared region ${region} needs the country it is in`,
    );
  }

  if (asn !== undefined && (!Number.isSafeInteger(asn) || asn < 0)) {
    throw new SimWafDeclarationError(
      `A declared ASN is a whole number of zero or more, and ${asn} is not one`,
    );
  }

  return declaration;
}
