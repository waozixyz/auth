import { integer, equalIgnoringCase } from "../../../../modules/text/ascii";
import type { Account } from "./account";

export interface CopyUsage {
  count: number;
  last: number;
  weight: number;
}

export interface StoredAccount {
  id: string;
  link: string;
  value: Account;
}

export type Usage = Record<string, CopyUsage>;
export const noUsage: CopyUsage = { count: 0, last: 0, weight: 0 };
const halfLife = 2592000;
const copyWeight = 1000000;
const usageMax = 1000000000000;
const hex = "0123456789abcdef";

export function validId(id: string): boolean {
  if (id.length !== 32) {
    return false;
  }
  for (let at = 0; at < id.length; at++) {
    if (hex.indexOf(id[at]) < 0) {
      return false;
    }
  }
  return true;
}

export function parseUsage(text: string): Usage {
  const history: Usage = {};
  let start = 0;
  while (start < text.length) {
    const newline = text.indexOf("\n", start);
    const end = newline < 0 ? text.length : newline;
    const line = text.slice(start, end);
    start = end + 1;
    if (line[32] !== " " || !validId(line.slice(0, 32))) {
      continue;
    }
    const first = line.indexOf(" ", 33);
    const second = first < 0 ? -1 : line.indexOf(" ", first + 1);
    if (second < 0) {
      continue;
    }
    const count = integer(line.slice(33, first));
    const last = integer(line.slice(first + 1, second));
    const weight = integer(line.slice(second + 1));
    if (
      count > 0 &&
      count <= usageMax &&
      last >= 0 &&
      last <= usageMax &&
      weight >= 0 &&
      weight <= usageMax
    ) {
      history[line.slice(0, 32)] = { count, last, weight };
    }
  }
  return history;
}

export function encodeUsage(history: Usage, accounts: StoredAccount[]): string {
  let output = "";
  for (let at = 0; at < accounts.length; at++) {
    const id = accounts[at].id;
    const usage = history[id];
    if (usage !== undefined && usage.count > 0) {
      output += id + " " + usage.count + " " + usage.last + " " + usage.weight + "\n";
    }
  }
  return output;
}

export function usageWeight(usage: CopyUsage, now: number): number {
  let age = Math.max(0, now - usage.last);
  let weight = usage.weight;
  while (age >= halfLife && weight > 0) {
    weight = Math.floor(weight / 2);
    age -= halfLife;
  }
  if (weight === 0) {
    return 0;
  }
  // Split the product so the division stays exact for the legacy weight limit.
  const divisor = halfLife + age;
  const quotient = Math.floor(weight / divisor);
  const remainder = weight - quotient * divisor;
  return quotient * halfLife + Math.floor((remainder * halfLife) / divisor);
}

export function recordCopy(usage: CopyUsage, now: number): CopyUsage {
  return {
    count: Math.min(usageMax, usage.count + 1),
    last: Math.min(usageMax, Math.max(0, now)),
    weight: Math.min(usageMax, usageWeight(usage, now) + copyWeight)
  };
}

function contains(text: string, term: string): boolean {
  for (let at = 0; at + term.length <= text.length; at++) {
    if (equalIgnoringCase(text.slice(at, at + term.length), term)) {
      return true;
    }
  }
  return false;
}

function matches(value: Account, search: string): boolean {
  let start = 0;
  while (start < search.length) {
    const space = search.indexOf(" ", start);
    const end = space < 0 ? search.length : space;
    if (end > start) {
      const term = search.slice(start, end);
      if (
        !contains(value.issuer, term) &&
        !contains(value.name, term) &&
        !contains(value.sites, term)
      ) {
        return false;
      }
    }
    start = end + 1;
  }
  return true;
}

export function rank(
  accounts: StoredAccount[],
  history: Usage,
  search: string,
  now: number
): StoredAccount[] {
  const result: StoredAccount[] = [];
  for (let index = 0; index < accounts.length; index++) {
    const account = accounts[index];
    if (!matches(account.value, search)) {
      continue;
    }
    const usage = history[account.id] ?? noUsage;
    const score = usageWeight(usage, now);
    let at = result.length;
    result.push(account);
    while (at > 0) {
      const previous = result[at - 1];
      const older = history[previous.id] ?? noUsage;
      const other = usageWeight(older, now);
      if (
        score < other ||
        (score === other &&
          (usage.last < older.last ||
            (usage.last === older.last && usage.count <= older.count)))
      ) {
        break;
      }
      result[at] = previous;
      at--;
    }
    result[at] = account;
  }
  return result;
}
