import { parseJson } from "ziran";
import { isObject } from "../../../../modules/json/json";
import { decodeUtf8 } from "../../../../modules/text/utf8";
import {
  account,
  accountAlgorithm,
  begins,
  parseLink,
  splitLabel,
  unescape
} from "./account";
import type { Account } from "./account";
import { encodeBase32, maximumKeyBytes } from "./totp";
import type { Algorithm } from "./totp";

export interface ExportResult {
  accounts: Account[];
  skipped: number;
  encrypted: boolean;
}

const exportLimit = 128;
const migrationLimit = 16384;
const migrationScheme = "otpauth-migration://";
const base64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function keep(output: ExportResult, value: Account | undefined) {
  if (value === undefined || output.accounts.length >= exportLimit) {
    output.skipped++;
  } else {
    output.accounts.push(value);
  }
}

function migrationBytes(text: string): number[] | undefined {
  const data: number[] = [];
  let bits = 0;
  let buffer = 0;
  for (let at = 0; at < text.length && text[at] !== "="; at++) {
    const char = text[at];
    const digit =
      char === " " || char === "-" ? 62 : char === "_" ? 63 : base64.indexOf(char);
    if (digit < 0) {
      return undefined;
    }
    buffer = (buffer << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      data.push((buffer >>> bits) & 255);
    }
  }
  return data;
}

interface Cursor {
  at: number;
  end: number;
}

function varint(data: number[], cursor: Cursor): number {
  let multiplier = 1;
  let value = 0;
  for (let index = 0; index < 10 && cursor.at < cursor.end; index++) {
    const byte = data[cursor.at++];
    if (index === 9 && byte > 1) {
      break;
    }
    value += (byte & 127) * multiplier;
    if (byte < 128) {
      return value;
    }
    multiplier *= 128;
  }
  return -1;
}

function lengthEnd(data: number[], cursor: Cursor): number {
  const length = varint(data, cursor);
  return length < 0 || length > cursor.end - cursor.at ? -1 : cursor.at + length;
}

function skipField(data: number[], cursor: Cursor, wire: number): boolean {
  if (wire === 0) {
    return varint(data, cursor) >= 0;
  }
  if (wire === 1 || wire === 5) {
    cursor.at += wire === 1 ? 8 : 4;
    return cursor.at <= cursor.end;
  }
  if (wire === 2) {
    const end = lengthEnd(data, cursor);
    if (end >= 0) {
      cursor.at = end;
      return true;
    }
  }
  return false;
}

function bytesIn(data: number[], start: number, end: number): number[] {
  const bytes: number[] = [];
  for (let at = start; at < end; at++) {
    bytes.push(data[at]);
  }
  return bytes;
}

function readParameters(data: number[], cursor: Cursor): Account | undefined {
  let name = "";
  let issuer = "";
  let secretAt = -1;
  let secretEnd = 0;
  let algorithm: Algorithm = "SHA1";
  let digits = 6;
  while (cursor.at < cursor.end) {
    const key = varint(data, cursor);
    if (key < 0 || key > 0xffffffff) {
      return undefined;
    }
    const field = key >>> 3;
    const wire = key & 7;
    if (wire === 2) {
      const end = lengthEnd(data, cursor);
      if (end < 0) {
        return undefined;
      }
      if (field === 1) {
        secretAt = cursor.at;
        secretEnd = end;
      } else if (field === 2 || field === 3) {
        if (end - cursor.at > (field === 2 ? 127 : 63)) {
          return undefined;
        }
        const text = decodeUtf8(bytesIn(data, cursor.at, end));
        if (text === undefined) {
          return undefined;
        }
        if (field === 2) {
          name = text;
        } else {
          issuer = text;
        }
      }
      cursor.at = end;
    } else if (wire === 0) {
      const value = varint(data, cursor);
      if (
        value < 0 ||
        (field === 4 && value > 3) ||
        (field === 5 && value > 2) ||
        (field === 6 && value === 1)
      ) {
        return undefined;
      }
      if (field === 4 && value === 2) {
        algorithm = "SHA256";
      } else if (field === 4 && value === 3) {
        algorithm = "SHA512";
      } else if (field === 5 && value === 2) {
        digits = 8;
      }
    } else if (!skipField(data, cursor, wire)) {
      return undefined;
    }
  }
  if (secretAt < 0 || secretEnd - secretAt > maximumKeyBytes) {
    return undefined;
  }
  const bytes = bytesIn(data, secretAt, secretEnd);
  const secret = encodeBase32(bytes);
  for (let at = 0; at < bytes.length; at++) {
    bytes[at] = 0;
  }
  if (secret === undefined) {
    return undefined;
  }
  const split = splitLabel(name);
  if (split.issuer !== "" && (issuer === "" || issuer === split.issuer)) {
    issuer = split.issuer;
    name = split.name;
  }
  return account(issuer, name, secret, "", algorithm, digits);
}

function readMigration(link: string, output: ExportResult) {
  const prefix = migrationScheme + "offline?";
  if (!begins(link, prefix)) {
    output.skipped++;
    return;
  }
  let encoded = "";
  let at = prefix.length;
  while (at < link.length) {
    const next = link.indexOf("&", at);
    const end = next < 0 ? link.length : next;
    const pair = link.slice(at, end);
    if (begins(pair, "data=")) {
      encoded = pair.slice(5);
    }
    at = end + 1;
  }
  const text = unescape(encoded, migrationLimit - 1);
  const data = text === undefined ? undefined : migrationBytes(text);
  if (data === undefined || data.length === 0) {
    output.skipped++;
    return;
  }
  const cursor = { at: 0, end: data.length };
  while (cursor.at < cursor.end) {
    const key = varint(data, cursor);
    if (key < 0 || key > 0xffffffff) {
      break;
    }
    if (key === 10) {
      const end = lengthEnd(data, cursor);
      if (end < 0) {
        output.skipped++;
        break;
      }
      keep(output, readParameters(data, { at: cursor.at, end }));
      cursor.at = end;
    } else if (!skipField(data, cursor, key & 7)) {
      break;
    }
  }
  for (let at = 0; at < data.length; at++) {
    data[at] = 0;
  }
}

function entryText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readAegis(text: string, output: ExportResult) {
  const parsed = parseJson(text);
  if (!parsed.ok || !isObject(parsed.value)) {
    return;
  }
  const root = parsed.value;
  const db = root.db;
  if (typeof db === "string" || root.encryptedData !== undefined) {
    output.encrypted = true;
    return;
  }
  if (!isObject(db) || !Array.isArray(db.entries)) {
    return;
  }
  const entries = db.entries as unknown[];
  for (let at = 0; at < entries.length && at < exportLimit * 2; at++) {
    const entry = entries[at];
    if (!isObject(entry) || entry.type !== "totp" || !isObject(entry.info)) {
      output.skipped++;
      continue;
    }
    const info = entry.info;
    const name = entryText(info.algo);
    const algorithm = name === "" ? "SHA1" : accountAlgorithm(name);
    if (algorithm === undefined) {
      output.skipped++;
      continue;
    }
    keep(
      output,
      account(
        entryText(entry.issuer),
        entryText(entry.name),
        entryText(info.secret),
        "",
        algorithm,
        typeof info.digits === "number" ? info.digits : 6,
        typeof info.period === "number" ? info.period : 30
      )
    );
  }
}

export function readExport(text: string): ExportResult {
  const output: ExportResult = { accounts: [], skipped: 0, encrypted: false };
  let start = 0;
  while (start < text.length && text.charCodeAt(start) <= 32) {
    start++;
  }
  if (text[start] === "{") {
    readAegis(text.slice(start), output);
    return output;
  }
  while (start < text.length) {
    let end = start;
    while (end < text.length && text.charCodeAt(end) > 32) {
      end++;
    }
    if (end > start) {
      const word = text.slice(start, end);
      if (begins(word, migrationScheme)) {
        readMigration(word, output);
      } else {
        keep(output, parseLink(word));
      }
    }
    start = end + 1;
  }
  return output;
}
