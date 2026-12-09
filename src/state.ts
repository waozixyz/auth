import { parseJson, service, signal } from "ziran";
import { isObject } from "./json";
import { documentClient } from "ziran/storage/client";
import { byteLength } from "ziran/text/utf8";
import { account, normalizeSites } from "./account";
import {
  accountLimit,
  planImport,
  recordFor,
  records,
  storedAccounts
} from "./records";
import type { RecordMutation } from "./records";
import { codeNow } from "./totp";
import { encodeUsage, noUsage, parseUsage, rank, recordCopy } from "./usage";
import type { StoredAccount, Usage } from "./usage";

const documents = documentClient("", service("storage"));
const clipboard = service("auth-clipboard");
const fileImport = service("auth-import");
const usageFile = "copy-usage.txt";
const oldFile = "accounts.txt";
const exportLimit = 65535;

export const view = signal("list");
export const message = signal("");
export const toast = signal("");
export const search = signal("");
export const links = signal("");
export const issuer = signal("");
export const name = signal("");
export const secret = signal("");
export const sites = signal("");
export const removing = signal(false);
export const ready = signal(false);
export const busy = signal(false);
export const canImportFile = signal(false);
export const hasAccounts = signal(false);

interface Job {
  items: RecordMutation[];
  version: number;
  id: string;
  done: () => void;
  failed: (changed: boolean) => void;
}

interface PendingWrite {
  done: () => boolean;
  failed: () => boolean;
  conflict: () => boolean;
}

interface CachedCode {
  link: string;
  step: number;
  current: string;
  next: string;
}

interface Card {
  id: string;
  title: string;
  subtitle: string;
  current: string;
  next: string;
  remaining: number;
  fraction: number;
}

export const cards = signal<Card[]>([]);
let accounts: StoredAccount[] = [];
let history: Usage = {};
let cache: Record<string, CachedCode> = {};
let selected: StoredAccount | undefined;
let version = -1;
let job: Job | undefined;
let migration = "waiting";
let migrateFile: PendingWrite | undefined;
let usageWrite: PendingWrite | undefined;
let pendingCopy = "";
let toastUntil = 0;
let importTicket = "";
let checkedPicker = false;
let lastRead = -1;
let lastDraw = -1;

function invoke(
  provider: (text: string) => string | undefined,
  request: Record<string, unknown>
): Record<string, unknown> {
  const raw = provider(JSON.stringify(request));
  if (raw !== undefined) {
    const parsed = parseJson(raw);
    if (parsed.ok && isObject(parsed.value)) {
      return parsed.value;
    }
  }
  return { state: "error" };
}

function find(id: string): StoredAccount | undefined {
  for (let at = 0; at < accounts.length; at++) {
    if (accounts[at].id === id) {
      return accounts[at];
    }
  }
  return undefined;
}

function reload(): void {
  const response = records({ op: "list", version });
  if (response.state === "pending" || response.state === "current") {
    return;
  }
  if (
    response.state !== "done" ||
    typeof response.version !== "number" ||
    !Array.isArray(response.items)
  ) {
    message.value = "Could not open the account records";
    ready.value = false;
    version = -1;
    return;
  }
  accounts = storedAccounts(response.items as unknown[]);
  cache = {};
  version = response.version;
  hasAccounts.value = accounts.length !== 0;
  lastDraw = -1;
  if (migration === "done") {
    ready.value = true;
  }
}

function begin(
  items: RecordMutation[],
  done: () => void,
  failed: (changed: boolean) => void
): void {
  job = { items, version, id: "", done, failed };
  busy.value = true;
}

function runJob(): void {
  if (job === undefined) {
    return;
  }
  const work = job;
  const response =
    work.id === ""
      ? records({ op: "change", version: work.version, items: work.items })
      : records({ op: "status", id: work.id });
  if (response.state === "pending") {
    if (typeof response.id === "string") {
      work.id = response.id;
    }
    return;
  }
  job = undefined;
  busy.value = false;
  if (response.state === "done") {
    reload();
    work.done();
  } else {
    if (response.state === "conflict") {
      reload();
    }
    work.failed(response.state === "conflict");
  }
}

function finishMigration(): void {
  migration = "done";
  const value = documents.read(usageFile);
  if (value.ok && !value.missing) {
    history = parseUsage(value.text);
  }
  lastDraw = -1;
  ready.value = version >= 0;
}

function migrationFailed(): void {
  migration = "error";
  message.value = "Could not migrate existing Auth accounts";
}

function migrate(): void {
  if (migrateFile !== undefined) {
    if (migrateFile.done()) {
      migrateFile = undefined;
      finishMigration();
    } else if (migrateFile.conflict() || migrateFile.failed()) {
      migrateFile = undefined;
      migrationFailed();
    }
    return;
  }
  if (migration !== "waiting" || version < 0 || !documents.ready()) {
    return;
  }
  const old = documents.read(oldFile);
  if (!old.ok) {
    migrationFailed();
    return;
  }
  if (old.missing || old.text === "") {
    finishMigration();
    return;
  }
  const original = old.text;
  const plan = planImport(original, accounts);
  if (plan.skipped > 0 || plan.encrypted) {
    migrationFailed();
    return;
  }
  migration = "writing";
  const clearOld = () => {
    migrateFile = documents.writeIf(oldFile, "", { text: original });
    if (migrateFile === undefined) {
      migrationFailed();
    }
  };
  if (plan.changes.length === 0) {
    clearOld();
  } else {
    begin(plan.changes, clearOld, (changed) => {
      if (changed) {
        migration = "waiting";
      } else {
        migrationFailed();
      }
    });
  }
}

function codeFor(row: StoredAccount, now: number): CachedCode {
  const value = row.value;
  const step = Math.floor(now / value.period);
  const previous = cache[row.id];
  if (previous !== undefined && previous.link === row.link && previous.step === step) {
    return previous;
  }
  const current =
    previous !== undefined && previous.link === row.link && previous.step + 1 === step
      ? previous.next
      : (codeNow(value.algorithm, value.key, value.digits, value.period, now) ?? "");
  const next =
    codeNow(
      value.algorithm,
      value.key,
      value.digits,
      value.period,
      now + value.period
    ) ?? "";
  const fresh = { link: row.link, step, current, next };
  cache[row.id] = fresh;
  return fresh;
}

function draw(now: number): void {
  const ordered = rank(accounts, history, search.value, now);
  cards.value = ordered.map((row) => {
    const code = codeFor(row, now);
    const remaining = row.value.period - (now % row.value.period);
    return {
      id: row.id,
      title: row.value.issuer === "" ? row.value.name : row.value.issuer,
      subtitle: row.value.issuer === "" ? "" : row.value.name,
      current: code.current,
      next: code.next,
      remaining,
      fraction: remaining / row.value.period
    };
  });
  lastDraw = now;
}

export function filter(text: string): void {
  search.value = text;
  draw(Math.floor(Date.now() / 1000));
}

function writeUsage(): void {
  const before = documents.read(usageFile);
  if (!before.ok) {
    return;
  }
  usageWrite = documents.writeIf(
    usageFile,
    encodeUsage(history, accounts),
    before.missing ? { missing: true } : { text: before.text }
  );
}

function copied(id: string): void {
  const timestamp = Date.now();
  const stored = documents.read(usageFile);
  if (stored.ok && !stored.missing) {
    history = parseUsage(stored.text);
  }
  history[id] = recordCopy(history[id] ?? noUsage, Math.floor(timestamp / 1000));
  writeUsage();
  toast.value =
    usageWrite === undefined
      ? "Copied; could not save usage history"
      : "Copied to clipboard";
  toastUntil = timestamp + 2000;
  lastDraw = -1;
}

export function copy(id: string): void {
  const row = find(id);
  if (row === undefined || pendingCopy !== "" || usageWrite !== undefined) {
    return;
  }
  const code = codeFor(row, Math.floor(Date.now() / 1000));
  const reply = invoke(clipboard, { command: "copy", value: code.current });
  if (reply.state === "pending") {
    pendingCopy = id;
  } else if (reply.state === "done") {
    copied(id);
  } else {
    message.value = "Could not copy the code";
  }
}

export function frame(): void {
  const timestamp = Date.now();
  const now = Math.floor(timestamp / 1000);
  if (lastRead !== now) {
    lastRead = now;
    reload();
  }
  runJob();
  migrate();
  if (usageWrite !== undefined) {
    if (usageWrite.done()) {
      usageWrite = undefined;
    } else if (usageWrite.conflict() || usageWrite.failed()) {
      usageWrite = undefined;
      if (toast.value !== "") {
        toast.value = "Copied; could not save usage history";
      }
    }
  }
  if (pendingCopy !== "") {
    const reply = invoke(clipboard, { command: "copy-status" });
    if (reply.state === "done") {
      copied(pendingCopy);
    } else if (reply.state !== "pending") {
      message.value = "Could not copy the code";
    }
    if (reply.state !== "pending") {
      pendingCopy = "";
    }
  }
  if (view.value === "list" && lastDraw !== now) {
    draw(now);
  }
  if (toast.value !== "" && timestamp >= toastUntil) {
    toast.value = "";
  }
  if (!checkedPicker) {
    checkedPicker = true;
    canImportFile.value = invoke(fileImport, { op: "available" }).state === "done";
  }
  if (importTicket !== "") {
    const reply = invoke(fileImport, { op: "poll", id: importTicket });
    if (reply.state !== "pending") {
      importTicket = "";
      busy.value = false;
      if (reply.state === "done" && typeof reply.value === "string") {
        importText(reply.value);
      } else if (reply.state !== "cancelled") {
        message.value = "Could not read an authenticator export from this file";
      }
    }
  }
}

function fields(): void {
  issuer.value = "";
  name.value = "";
  secret.value = "";
  sites.value = "";
  links.value = "";
  removing.value = false;
  selected = undefined;
}

export function openAdd(): void {
  if (!ready.value || busy.value) {
    return;
  }
  fields();
  message.value = "";
  toast.value = "";
  view.value = "add";
}

export function openEdit(id: string): void {
  if (!ready.value || busy.value) {
    return;
  }
  fields();
  selected = find(id);
  if (selected === undefined) {
    return;
  }
  issuer.value = selected.value.issuer;
  name.value = selected.value.name;
  sites.value = selected.value.sites;
  message.value = "";
  toast.value = "";
  view.value = "edit";
}

export function cancel(): boolean {
  if (view.value === "list") {
    return false;
  }
  if (importTicket !== "") {
    invoke(fileImport, { op: "cancel", id: importTicket });
    importTicket = "";
    busy.value = false;
  }
  if (busy.value) {
    return true;
  }
  fields();
  message.value = "";
  view.value = "list";
  return true;
}

function saveFailed(changed: boolean): void {
  message.value = changed
    ? "The account list changed. Reopen the entry and try again."
    : "Could not save the account records";
}

function complete(text: string): void {
  cancel();
  message.value = text;
}

export function addManual(): void {
  if (!ready.value || busy.value) {
    return;
  }
  if (issuer.value === "" && name.value === "") {
    message.value = "Enter a name for the account";
    return;
  }
  if (accounts.length >= accountLimit) {
    message.value = "Auth holds at most 128 accounts";
    return;
  }
  const value = account(issuer.value, name.value, secret.value, "");
  if (value === undefined) {
    message.value = "Enter a valid Base32 key and account name";
    return;
  }
  const edit = recordFor(value);
  if (edit === undefined) {
    message.value = "The account fields are too long";
    return;
  }
  begin([edit], () => complete("Added 1 account"), saveFailed);
}

function importText(text: string): void {
  if (byteLength(text) > exportLimit) {
    message.value = "Authenticator export is too large";
    return;
  }
  if (text === "") {
    message.value = "Paste an authenticator export first";
    return;
  }
  const plan = planImport(text, accounts);
  if (plan.encrypted) {
    message.value = "This export is encrypted. Export it without a password.";
    return;
  }
  const count = plan.changes.length;
  const report =
    "Added " +
    count +
    (count === 1 ? " account" : " accounts") +
    (plan.skipped > 0 ? ", skipped " + plan.skipped : "");
  if (count === 0) {
    message.value = report;
  } else {
    begin(plan.changes, () => complete(report), saveFailed);
  }
}

export function importLinks(): void {
  if (ready.value && !busy.value) {
    importText(links.value);
  }
}

export function openImport(): void {
  if (!ready.value || busy.value) {
    return;
  }
  const reply = invoke(fileImport, { op: "open" });
  if (reply.state === "pending" && typeof reply.id === "string") {
    importTicket = reply.id;
    busy.value = true;
  } else {
    message.value = "Could not open the file picker";
  }
}

export function saveEdit(): void {
  if (selected === undefined || !ready.value || busy.value) {
    return;
  }
  const old = selected;
  const current = find(old.id);
  if (current === undefined || current.link !== old.link) {
    saveFailed(true);
    return;
  }
  if (issuer.value === "" && name.value === "") {
    message.value = "Enter a name for the account";
    return;
  }
  const websites = normalizeSites(sites.value);
  if (websites === undefined) {
    message.value = "Enter websites such as github.com, separated by spaces";
    return;
  }
  const value = account(
    issuer.value,
    name.value,
    old.value.secret,
    websites,
    old.value.algorithm,
    old.value.digits,
    old.value.period
  );
  const edit = value === undefined ? undefined : recordFor(value, old.id);
  if (edit === undefined) {
    message.value = "The account fields are too long";
    return;
  }
  begin([edit], () => complete("Account saved"), saveFailed);
}

export function remove(): void {
  if (selected === undefined || !ready.value || busy.value) {
    return;
  }
  if (!removing.value) {
    removing.value = true;
    return;
  }
  const old = selected;
  const current = find(old.id);
  if (current === undefined || current.link !== old.link) {
    saveFailed(true);
    return;
  }
  begin(
    [{ op: "remove", id: old.id, value: "" }],
    () => {
      writeUsage();
      complete("Account removed");
    },
    saveFailed
  );
}

export function retry(): void {
  records({ op: "retry" });
  if (migration === "error") {
    migration = "waiting";
  }
  version = -1;
  lastRead = -1;
  message.value = "";
}

export function save(): boolean {
  frame();
  if (job !== undefined || migrateFile !== undefined || usageWrite !== undefined) {
    return false;
  }
  cancel();
  return true;
}
