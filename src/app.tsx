import { parseJson } from "ziran";
import { Snackbar } from "ziran/mui/snackbar";
import { modes } from "ziran/app/protocol";
import { isObject } from "ziran/json/json";
import {
  addManual,
  busy,
  canImportFile,
  cancel,
  cards,
  commandLine,
  copy,
  filter,
  frame,
  hasAccounts,
  importLinks,
  issuer,
  links,
  message,
  name,
  openAdd,
  openEdit,
  openImport,
  ready,
  remove,
  removing,
  retry,
  save,
  saveEdit,
  search,
  secret,
  sites,
  storeProblem,
  toast,
  view
} from "./state";
import "./auth.css";

interface FieldProps {
  id: string;
  label: string;
  hint?: string;
  value: string;
  limit: number;
  secure?: boolean;
  change: (value: string) => void;
}

function Field(props: FieldProps) {
  return (
    <label className="auth-field">
      <span>{props.label}</span>
      <input
        id={props.id}
        type={props.secure ? "password" : "text"}
        aria-label={props.label}
        placeholder={props.hint ?? ""}
        disabled={busy.value}
        value={props.value}
        autoComplete="off"
        spellCheck={false}
        onInput={(text) => props.change(text.slice(0, props.limit))}
      />
    </label>
  );
}

function grouped(code: string): string {
  let spaced = "";
  for (let at = 0; at < code.length; at++) {
    if (at > 0 && at % 3 === 0) {
      spaced += " ";
    }
    spaced += code[at];
  }
  return spaced;
}

function AccountList() {
  return (
    <div className="auth-fields">
      <div className="auth-search">
        <input
          type="search"
          aria-label="Search accounts"
          placeholder="Search accounts"
          value={search.value}
          onInput={(text) => filter(text.slice(0, 255))}
        />
        {search.value !== "" ? (
          <button className="mui-text" type="button" onClick={() => filter("")}>
            Clear
          </button>
        ) : null}
      </div>
      <button
        className="auth-primary mui-filled"
        type="button"
        disabled={!ready.value || busy.value}
        onClick={openAdd}
      >
        Add account
      </button>
      {!ready.value && storeProblem.value !== "" ? (
        <button className="mui-text" type="button" onClick={retry}>
          Retry
        </button>
      ) : null}
      {ready.value && cards.value.length === 0 ? (
        <p>
          {hasAccounts.value
            ? "No matching accounts"
            : "No accounts yet. Add one with its link or secret key."}
        </p>
      ) : null}
      {cards.value.map((card) => (
        <article className="auth-card" key={card.id}>
          <div className="auth-progress" aria-hidden="true">
            <div
              className={card.fraction > 0.5 ? "auth-time" : "auth-time auth-expiring"}
              style={"width:" + String(card.fraction * 100) + "%"}
            />
          </div>
          <div className="auth-card-main">
            <p className="auth-title">{card.title}</p>
            {card.subtitle !== "" ? (
              <p className="auth-subtitle">{card.subtitle}</p>
            ) : null}
            <div className="auth-codes">
              <button
                className="auth-copy"
                type="button"
                onClick={() => copy(card.id)}
                aria-label={"Copy current code for " + card.title + " " + card.subtitle}
              >
                {grouped(card.current)}
              </button>
              <div className="auth-next">
                <p>Next</p>
                <p>{grouped(card.next)}</p>
              </div>
              <button
                className="mui-text"
                type="button"
                aria-label={"Edit " + card.title}
                onClick={() => openEdit(card.id)}
              >
                Edit
              </button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

function IdentityFields() {
  return (
    <div className="auth-fields">
      <Field
        id="auth-service"
        label="Service"
        hint="Service, such as GitHub"
        limit={63}
        value={issuer.value}
        change={(value) => {
          issuer.value = value;
          removing.value = false;
        }}
      />
      <Field
        id="auth-name"
        label="Account"
        hint="Account name or email"
        limit={127}
        value={name.value}
        change={(value) => {
          name.value = value;
          removing.value = false;
        }}
      />
    </div>
  );
}

function AddAccount() {
  return (
    <div className="auth-fields">
      <h2>Add account</h2>
      <Field
        id="auth-links"
        label="Links or export"
        hint="Paste links or an export"
        limit={65535}
        secure={true}
        value={links.value}
        change={(value) => {
          links.value = value;
        }}
      />
      <div className="auth-actions">
        <button
          className="auth-primary mui-filled"
          type="button"
          disabled={busy.value}
          onClick={importLinks}
        >
          Import
        </button>
        {canImportFile.value ? (
          <button
            className="mui-text"
            type="button"
            disabled={busy.value}
            onClick={openImport}
          >
            Import file
          </button>
        ) : null}
      </div>
      <p>Or enter the secret key</p>
      <IdentityFields />
      <Field
        id="auth-secret"
        label="Secret key"
        limit={255}
        secure={true}
        value={secret.value}
        change={(value) => {
          secret.value = value;
        }}
      />
      <div className="auth-actions">
        <button
          className="auth-primary mui-filled"
          type="button"
          disabled={busy.value}
          onClick={addManual}
        >
          Add
        </button>
        <button className="mui-text" type="button" onClick={cancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function EditAccount() {
  return (
    <div className="auth-fields">
      <h2>Edit account</h2>
      <IdentityFields />
      <Field
        id="auth-sites"
        label="Websites"
        hint="github.com"
        limit={255}
        value={sites.value}
        change={(value) => {
          sites.value = value;
          removing.value = false;
        }}
      />
      <p>Separate websites with spaces.</p>
      <div className="auth-actions">
        <button
          className="auth-primary mui-filled"
          type="button"
          disabled={busy.value}
          onClick={saveEdit}
        >
          Save
        </button>
        <button className="mui-text" type="button" onClick={cancel}>
          Cancel
        </button>
      </div>
      <button
        className="auth-delete mui-text"
        type="button"
        disabled={busy.value}
        onClick={remove}
      >
        {removing.value ? "Tap again to remove" : "Remove account"}
      </button>
    </div>
  );
}

export function hostedView() {
  return (
    <main className="auth-root" onFrame={frame}>
      <section className="auth-content" aria-label="Auth">
        {view.value === "add" ? (
          <AddAccount />
        ) : view.value === "edit" ? (
          <EditAccount />
        ) : (
          <AccountList />
        )}
      </section>
      <Snackbar
        id="auth-store-problem"
        open={() => storeProblem.value !== ""}
        message={() => storeProblem.value}
        autoHideDuration={8000}
      />
      <Snackbar
        id="auth-message"
        open={() => message.value !== ""}
        message={() => message.value}
        autoHideDuration={8000}
        onClose={() => {
          message.value = "";
        }}
      />
      <Snackbar
        id="auth-copied"
        open={() => toast.value !== ""}
        message={() => toast.value}
        autoHideDuration={2000}
        onClose={() => {
          toast.value = "";
        }}
      />
    </main>
  );
}

export function hostedCommand(raw: string): string | undefined {
  const parsed = parseJson(raw);
  if (!parsed.ok || !isObject(parsed.value)) {
    return undefined;
  }
  if (parsed.value.mode === modes.save) {
    return JSON.stringify({ reply: save() ? "saved" : "failed" });
  }
  if (parsed.value.mode === modes.back) {
    return JSON.stringify({ reply: cancel() ? "handled" : "unhandled" });
  }
  if (parsed.value.mode === modes.command && typeof parsed.value.command === "string") {
    const request = parseJson(parsed.value.command);
    if (request.ok && isObject(request.value) && isObject(request.value.headless)) {
      return JSON.stringify({
        reply: JSON.stringify(commandLine(request.value.headless))
      });
    }
  }
  return undefined;
}
