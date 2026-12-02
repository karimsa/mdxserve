# Auth mode `open` still pairs every device

A server in auth mode `open` (once `none`) still makes every browser and phone pair before it answers it; the pairing just needs no pairing code. We chose this over answering anonymous requests so that the person running the server can see which devices use it and unpair them, with one auth path for both modes. Unpairing in `open` mode does not keep anyone out, since any device can pair again: it signs the device out, and pairing again needs a person to click. Use auth mode `code` to control who gets in.

## Consequences

- Each auth mode has its own signing key, so changing a server's mode ends every pairing. Otherwise devices paired while the server was `open` would still get in after it switched to `code`.
- Clients from before this change send no token to an `open` server and are refused. The app release that understands `open` pairing ships before the server release that requires it.
