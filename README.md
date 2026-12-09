# Waozi Auth

Auth manages time-based one-time codes in Werkzeug. It imports authenticator
links and exports, generates current and next codes, and lets users search,
edit and remove accounts. The tool keeps records, cryptography and clipboard operations in
the Werkzeug host through its explicit broker.

From this directory, run `../../../ziran install`, `make check` and `make`.
The build produces `build/auth.zx`, which Werkzeug loads as an embedded tool.
Set `BUILD_DIR` to select another output directory.
