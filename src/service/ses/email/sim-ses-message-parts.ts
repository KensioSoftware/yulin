/**
 * One header of a message beyond the ones SES writes itself.
 */
export interface SimSesMessageHeader {
  readonly name: string;
  readonly value: string;
}

/**
 * One tag a sender puts on a message, reported with its sending events.
 */
export interface SimSesMessageTag {
  readonly name: string;
  readonly value: string;
}
