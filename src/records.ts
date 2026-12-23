import { parseJson, service } from "ziran";
import { isObject } from "ziran/json/json";
import { linkText, parseLink, recordId } from "./account";
import type { Account } from "./account";
import { readExport } from "./exports";
import { validId } from "./usage";
import type { StoredAccount } from "./usage";

export const accountLimit = 128;
const host = service("werkzeug-records");

export interface RecordMutation {
  op: "write" | "remove";
  id: string;
  value: string;
}

export function records(request: Record<string, unknown>): Record<string, unknown> {
  const wire = host(JSON.stringify(request));
  if (wire !== undefined) {
    const response = parseJson(wire);
    if (response.ok && isObject(response.value)) {
      return response.value;
    }
  }
  return { state: "error" };
}

export function storedAccounts(items: unknown[]): StoredAccount[] {
  const list: StoredAccount[] = [];
  for (let at = 0; at < items.length && list.length < accountLimit; at++) {
    const row = items[at];
    if (
      isObject(row) &&
      typeof row.id === "string" &&
      validId(row.id) &&
      typeof row.value === "string"
    ) {
      const value = parseLink(row.value);
      if (value !== undefined) {
        list.push({ id: row.id, link: row.value, value });
      }
    }
  }
  return list;
}

export function recordFor(
  value: Account,
  existingId?: string
): RecordMutation | undefined {
  const link = linkText(value);
  if (link === undefined) {
    return undefined;
  }
  const id = existingId ?? recordId(link);
  return id === undefined ? undefined : { op: "write", id, value: link };
}

export interface ImportPlan {
  changes: RecordMutation[];
  found: number;
  known: number;
  skipped: number;
  encrypted: boolean;
}

export function planImport(text: string, accounts: StoredAccount[]): ImportPlan {
  const incoming = readExport(text);
  const changes: RecordMutation[] = [];
  const known: Record<string, boolean> = {};
  for (let index = 0; index < accounts.length; index++) {
    known["key/" + accounts[index].value.secret] = true;
  }
  let there = 0;
  let skipped = incoming.skipped;
  for (let index = 0; index < incoming.accounts.length; index++) {
    const next = incoming.accounts[index];
    const key = "key/" + next.secret;
    if (known[key]) {
      there++;
      continue;
    }
    const record = recordFor(next);
    if (record === undefined || accounts.length + changes.length === accountLimit) {
      skipped++;
    } else {
      known[key] = true;
      changes.push(record);
    }
  }
  return {
    changes,
    found: incoming.accounts.length,
    known: there,
    skipped,
    encrypted: incoming.encrypted
  };
}
