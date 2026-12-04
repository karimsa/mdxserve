# The API explorer compares specs with its own rules, not oasdiff

The API explorer shows what changed between a before spec and a spec, and marks each difference
with who it breaks. We wrote the comparison and the compatibility rules ourselves, as one table in
the server (`docs/designs/api-explorer.md`), and did not use oasdiff, the established open source
tool for it. oasdiff is a Go binary with no npm or WebAssembly build, so every user would have to
install it for the feature to work, and it only answers one direction: whether existing clients
break. We need the other direction too (whether a new client works against a server still on the
before spec), and we needed our own structural comparison anyway to mark fields and to draw the
Previous, Diff and Current views.

## Consequences

- The rules are ours to keep right. oasdiff has several hundred checks; our table has eleven rows
  and no "may break" level. A difference the table does not name is shown with no compatibility
  note, so a missing row under-reports. Each row is data plus a test, and rows are added as cases
  come up.
- "Needs the new server" is defined as the same table read with the two specs exchanged. A rule
  added in one direction exists in the other at once.
- Nothing in the comparison knows OpenAPI: it reads the format-neutral model, so a second spec
  format gets differences and compatibility notes without new rules.
