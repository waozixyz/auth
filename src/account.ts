import { service } from "ziran";
import { equalIgnoringCase } from "ziran/text/ascii";
import { byteLength, decodeUtf8, encodeUtf8 } from "ziran/text/utf8";
import { decodeBase32 } from "./totp";
import type { Algorithm } from "./totp";

export interface Account {
  issuer: string;
  name: string;
  sites: string;
  secret: string;
  key: number[];
  algorithm: Algorithm;
  digits: number;
  period: number;
}

const scheme = "otpauth://totp/";
const hex = "0123456789ABCDEF";

export function begins(text: string, prefix: string): boolean {
  return (
    text.length >= prefix.length &&
    equalIgnoringCase(text.slice(0, prefix.length), prefix)
  );
}

function lowerAscii(text: string): string {
  let result = "";
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    result += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : text[at];
  }
  return result;
}

function digit(byte: number): number {
  if (byte >= 48 && byte <= 57) {
    return byte - 48;
  }
  if (byte >= 65 && byte <= 70) {
    return byte - 55;
  }
  return byte >= 97 && byte <= 102 ? byte - 87 : -1;
}

export function unescape(text: string, maximum: number): string | undefined {
  const bytes = encodeUtf8(text);
  const decoded: number[] = [];
  for (let at = 0; at < bytes.length; at++) {
    let byte = bytes[at];
    if (byte === 37 && at + 2 < bytes.length) {
      const high = digit(bytes[at + 1]);
      const low = digit(bytes[at + 2]);
      if (high >= 0 && low >= 0) {
        byte = high * 16 + low;
        at += 2;
      }
    } else if (byte === 43) {
      byte = 32;
    }
    if (byte < 32 || decoded.length === maximum) {
      return undefined;
    }
    decoded.push(byte);
  }
  return decodeUtf8(decoded);
}

function escape(text: string): string {
  const bytes = encodeUtf8(text);
  let output = "";
  for (let at = 0; at < bytes.length; at++) {
    const byte = bytes[at];
    if (
      (byte >= 65 && byte <= 90) ||
      (byte >= 97 && byte <= 122) ||
      (byte >= 48 && byte <= 57) ||
      byte === 45 ||
      byte === 46 ||
      byte === 95 ||
      byte === 126
    ) {
      output += String.fromCharCode(byte);
    } else {
      output += "%" + hex[byte >>> 4] + hex[byte & 15];
    }
  }
  return output;
}

function limited(text: string, limit: number): boolean {
  if (byteLength(text) > limit) {
    return false;
  }
  for (let at = 0; at < text.length; at++) {
    if (text.charCodeAt(at) < 32) {
      return false;
    }
  }
  return true;
}

export function validHost(host: string): boolean {
  if (
    host.length < 3 ||
    host.length > 253 ||
    host[0] === "." ||
    host[0] === "-" ||
    host[host.length - 1] === "."
  ) {
    return false;
  }
  let hasDot = false;
  const name = lowerAscii(host);
  for (let at = 0; at < name.length; at++) {
    const code = name.charCodeAt(at);
    if (code === 46) {
      if (name[at - 1] === ".") {
        return false;
      }
      hasDot = true;
    } else if (
      !(code >= 97 && code <= 122) &&
      !(code >= 48 && code <= 57) &&
      code !== 45
    ) {
      return false;
    }
  }
  return hasDot;
}

function siteSeparator(code: number): boolean {
  return code <= 32 || code === 44;
}

export function normalizeSites(text: string): string | undefined {
  let sites = "";
  let at = 0;
  while (at < text.length) {
    while (at < text.length && siteSeparator(text.charCodeAt(at))) {
      at++;
    }
    const start = at;
    while (at < text.length && !siteSeparator(text.charCodeAt(at))) {
      at++;
    }
    if (at === start) {
      break;
    }
    let site = text.slice(start, at);
    if (begins(site, "https://")) {
      site = site.slice(8);
    } else if (begins(site, "http://")) {
      site = site.slice(7);
    }
    let end = 0;
    while (
      end < site.length &&
      site[end] !== "/" &&
      site[end] !== "?" &&
      site[end] !== "#"
    ) {
      end++;
    }
    const host = site.slice(0, end);
    if (!validHost(host) || sites.length + host.length >= 255) {
      return undefined;
    }
    sites += (sites === "" ? "" : " ") + lowerAscii(host);
  }
  return sites;
}

export function accountAlgorithm(text: string): Algorithm | undefined {
  if (equalIgnoringCase(text, "SHA1")) {
    return "SHA1";
  }
  if (equalIgnoringCase(text, "SHA256")) {
    return "SHA256";
  }
  return equalIgnoringCase(text, "SHA512") ? "SHA512" : undefined;
}

function linkNumber(text: string): number {
  if (text.length < 1 || text.length > 6) {
    return -1;
  }
  let value = 0;
  for (let at = 0; at < text.length; at++) {
    const digit = text.charCodeAt(at) - 48;
    if (digit < 0 || digit > 9) {
      return -1;
    }
    value = value * 10 + digit;
  }
  return value;
}

export function account(
  issuer: string,
  name: string,
  input: string,
  websites: string,
  algorithm: Algorithm = "SHA1",
  digits: number = 6,
  period: number = 30
): Account | undefined {
  if (
    (issuer === "" && name === "") ||
    !limited(issuer, 63) ||
    !limited(name, 127) ||
    !(digits >= 6 && digits <= 8 && Math.floor(digits) === digits) ||
    !(period >= 1 && period <= 300 && Math.floor(period) === period)
  ) {
    return undefined;
  }
  const sites = normalizeSites(websites);
  if (sites === undefined) {
    return undefined;
  }
  let secret = "";
  for (let at = 0; at < input.length; at++) {
    const char = input[at];
    if (char === " " || char === "-" || char === "=") {
      continue;
    }
    const code = input.charCodeAt(at);
    secret += code >= 97 && code <= 122 ? String.fromCharCode(code - 32) : char;
    if (secret.length > 255) {
      return undefined;
    }
  }
  const key = decodeBase32(secret);
  if (key === undefined || key.length < 10) {
    return undefined;
  }
  return { issuer, name, sites, secret, key, algorithm, digits, period };
}

export function splitLabel(label: string): { issuer: string; name: string } {
  const colon = label.indexOf(":");
  if (colon < 0) {
    return { issuer: "", name: label };
  }
  let start = colon + 1;
  while (start < label.length && label[start] === " ") {
    start++;
  }
  return { issuer: label.slice(0, colon), name: label.slice(start) };
}

export function parseLink(link: string): Account | undefined {
  if (!begins(link, scheme)) {
    return undefined;
  }
  const rest = link.slice(scheme.length);
  const query = rest.indexOf("?");
  if (query < 0) {
    return undefined;
  }
  const label = unescape(rest.slice(0, query), 255);
  if (label === undefined) {
    return undefined;
  }
  const split = splitLabel(label);
  if (!limited(split.issuer, 63) || !limited(split.name, 127)) {
    return undefined;
  }
  let issuer = split.issuer;
  let secret = "";
  let sites = "";
  let algorithm: Algorithm = "SHA1";
  let digits = 6;
  let period = 30;
  let at = query + 1;
  while (at < rest.length) {
    const next = rest.indexOf("&", at);
    const end = next < 0 ? rest.length : next;
    const pair = rest.slice(at, end);
    at = end + 1;
    const equals = pair.indexOf("=");
    if (equals < 0) {
      continue;
    }
    const key = pair.slice(0, equals);
    if (
      key !== "secret" &&
      key !== "issuer" &&
      key !== "algorithm" &&
      key !== "digits" &&
      key !== "period" &&
      key !== "sites"
    ) {
      continue;
    }
    const value = unescape(pair.slice(equals + 1), 255);
    if (value === undefined) {
      return undefined;
    }
    if (key === "issuer") {
      if (!limited(value, 63)) {
        return undefined;
      }
      issuer = value;
    } else if (key === "secret") {
      const decoded = decodeBase32(value);
      if (decoded === undefined || decoded.length < 10) {
        return undefined;
      }
      secret = value;
    } else if (key === "algorithm") {
      const parsed = accountAlgorithm(value);
      if (parsed === undefined) {
        return undefined;
      }
      algorithm = parsed;
    } else if (key === "digits") {
      digits = linkNumber(value);
      if (!(digits >= 6 && digits <= 8)) {
        return undefined;
      }
    } else if (key === "period") {
      period = linkNumber(value);
      if (!(period >= 1 && period <= 300)) {
        return undefined;
      }
    } else {
      sites = normalizeSites(value) ?? "";
    }
  }
  return account(issuer, split.name, secret, sites, algorithm, digits, period);
}

export function linkText(value: Account): string | undefined {
  const issuer = escape(value.issuer);
  const label = issuer === "" ? escape(value.name) : issuer + ":" + escape(value.name);
  const result =
    scheme +
    label +
    "?secret=" +
    value.secret +
    (issuer === "" ? "" : "&issuer=" + issuer) +
    "&algorithm=" +
    value.algorithm +
    "&digits=" +
    value.digits +
    "&period=" +
    value.period +
    (value.sites === "" ? "" : "&sites=" + escape(value.sites));
  return result.length < 1024 ? result : undefined;
}

const crypto = service("auth-crypto");

export function recordId(link: string): string | undefined {
  const digest = crypto(JSON.stringify({ op: "record-id", link }));
  return digest !== undefined && digest.length === 32 ? digest : undefined;
}
