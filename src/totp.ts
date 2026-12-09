import { validBytes } from "../../../../modules/bytes/array";
import { hmacSha1, hmacSha256, hmacSha512 } from "../../../../modules/crypto/hmac";

export type Algorithm = "SHA1" | "SHA256" | "SHA512";

export const maximumKeyBytes = 128;
const base32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function decodeBase32(text: string): number[] | undefined {
  let buffer = 0;
  let bits = 0;
  const output: number[] = [];
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (char === " " || char === "-" || char === "=") {
      continue;
    }
    const code = char.charCodeAt(0);
    let digit = -1;
    if (code >= 65 && code <= 90) {
      digit = code - 65;
    } else if (code >= 97 && code <= 122) {
      digit = code - 97;
    } else if (code >= 50 && code <= 55) {
      digit = code - 24;
    }
    if (digit < 0) {
      return undefined;
    }
    buffer = (buffer << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      if (output.length === maximumKeyBytes) {
        return undefined;
      }
      bits -= 8;
      output.push((buffer >>> bits) & 255);
    }
  }
  return output;
}

export function encodeBase32(bytes: number[]): string | undefined {
  if (bytes.length > maximumKeyBytes || !validBytes(bytes)) {
    return undefined;
  }
  let output = "";
  let buffer = 0;
  let bits = 0;
  for (let at = 0; at < bytes.length; at++) {
    buffer = (buffer << 8) | bytes[at];
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += base32[(buffer >>> bits) & 31];
    }
  }
  if (bits > 0) {
    output += base32[(buffer << (5 - bits)) & 31];
  }
  return output;
}

/** RFC 4226 dynamic truncation using an unsigned 64-bit moving factor. */
export function codeAt(
  algorithm: Algorithm,
  key: number[],
  digits: number,
  counter: number[]
): string | undefined {
  if (
    counter.length !== 8 ||
    key.length < 10 ||
    key.length > maximumKeyBytes ||
    digits < 6 ||
    digits > 8 ||
    Math.floor(digits) !== digits
  ) {
    return undefined;
  }
  const digest =
    algorithm === "SHA1"
      ? hmacSha1(key, counter)
      : algorithm === "SHA256"
        ? hmacSha256(key, counter)
        : algorithm === "SHA512"
          ? hmacSha512(key, counter)
          : undefined;
  if (digest === undefined) {
    return undefined;
  }
  const offset = digest[digest.length - 1] & 15;
  const binary =
    ((digest[offset] & 127) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];
  let code = String(binary % Math.pow(10, digits));
  while (code.length < digits) {
    code = "0" + code;
  }
  return code;
}

export function codeNow(
  algorithm: Algorithm,
  key: number[],
  digits: number,
  period: number,
  unixSeconds: number
): string | undefined {
  if (
    period < 1 ||
    period > 300 ||
    Math.floor(period) !== period ||
    !(Math.abs(unixSeconds) <= 9007199254740991)
  ) {
    return undefined;
  }
  let step = Math.max(0, Math.floor(unixSeconds / period));
  const counter = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let at = 7; at >= 0; at--) {
    counter[at] = step % 256;
    step = Math.floor(step / 256);
  }
  return codeAt(algorithm, key, digits, counter);
}
