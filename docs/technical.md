# Waozi Auth: development and integration

[Back to Waozi Auth](../README.md)

Auth is the authenticator app for two-factor codes. It runs in Werkzeug and
uses your Entity account there. It imports authenticator links and exports, generates current and next codes, and lets users search,
edit and remove accounts. The tool keeps records, cryptography and clipboard operations in
the Werkzeug host through its explicit broker.

From the repository root, run `../../ziran/ziran/ziran install`, `make check` and `make`.
The build produces `build/auth.zx`, which Werkzeug loads as an embedded tool.
Set `BUILD_DIR` to select another output directory.

Werkzeug's `werk auth` command drives this guest without a view. A command
request whose `command` text is `{"headless":{...}}` lists accounts as JSON,
prints a current code, imports an export, renames an account, sets its
websites or removes it. The reply is `pending` until the account records are
open and any write has settled, then carries the output text and exit status
of the original `werk auth` command.
