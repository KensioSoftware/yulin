import { crc32 } from "../../util/zip/crc32.js";

/**
 * The header value type code for a string, the only type written here.
 */
const stringHeaderType = 7;

/**
 * The bytes of the prelude: the total length, the headers length and the
 * prelude checksum, each four bytes.
 */
const preludeLength = 12;

/**
 * The bytes of the checksum closing every message.
 */
const messageChecksumLength = 4;

/**
 * Encode one event message, with a payload of JSON unless told otherwise.
 *
 * The layout is the prelude, the headers, the payload and a CRC-32 of
 * everything before it. The prelude ends with a CRC-32 of its first eight
 * bytes.
 */
export function simSdkWireEventMessage(
  eventType: string,
  payload: Uint8Array,
  contentType = "application/json",
): Uint8Array {
  const headers = Buffer.concat([
    stringHeader(":event-type", eventType),
    stringHeader(":content-type", contentType),
    stringHeader(":message-type", "event"),
  ]);
  const totalLength =
    preludeLength + headers.length + payload.length + messageChecksumLength;
  const checksumOffset = totalLength - messageChecksumLength;

  const message = Buffer.alloc(totalLength);
  message.writeUInt32BE(totalLength, 0);
  message.writeUInt32BE(headers.length, 4);
  message.writeUInt32BE(crc32(message.subarray(0, 8)), 8);
  headers.copy(message, preludeLength);
  message.set(payload, preludeLength + headers.length);
  message.writeUInt32BE(
    crc32(message.subarray(0, checksumOffset)),
    checksumOffset,
  );

  return message;
}

/**
 * Encode one string-valued header: the name length and name, the type code,
 * and the value length and value.
 */
function stringHeader(name: string, value: string): Buffer {
  const nameBytes = Buffer.from(name);
  const valueBytes = Buffer.from(value);
  const header = Buffer.alloc(4 + nameBytes.length + valueBytes.length);

  header.writeUInt8(nameBytes.length, 0);
  nameBytes.copy(header, 1);
  header.writeUInt8(stringHeaderType, 1 + nameBytes.length);
  header.writeUInt16BE(valueBytes.length, 2 + nameBytes.length);
  valueBytes.copy(header, 4 + nameBytes.length);

  return header;
}
