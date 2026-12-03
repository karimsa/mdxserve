#!/usr/bin/env bash
# Pack mdxserve, install the tarball into a throwaway global prefix without dev dependencies,
# and run it the way a user would. This is the only check that exercises the published
# layout (dist/ with the prebuilt client next to a real node_modules) rather than the source
# checkout.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." # packages/server
examples="$(cd ../../example && pwd -P)"
tmp="$(mktemp -d)"
server_pid=""
cleanup() {
  if [ -n "$server_pid" ]; then kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
tarball="$(npm pack --pack-destination "$tmp" --silent | tail -n 1)" # prepack runs yarn build
# prepack copies these in from the repository root.
tar -tzf "$tmp/$tarball" >"$tmp/contents.txt"
grep -qx 'package/README.md' "$tmp/contents.txt"
grep -qx 'package/LICENSE' "$tmp/contents.txt"
# npm consumers do not use yarn.lock. Exercise fresh resolution and fail if
# incompatible transitive peers or deprecated packages make installation noisy.
npm install -g --omit=dev --strict-peer-deps --prefix "$tmp/prefix" "$tmp/$tarball" 2>&1 | tee "$tmp/install.log"
if grep -Ei '^npm (warn|WARN)( |:)' "$tmp/install.log"; then
  echo "Packed install emitted npm warnings" >&2
  exit 1
fi

# The server ships a prebuilt client, so no build tool is installed with it.
if npm ls -g --prefix "$tmp/prefix" --all --omit=dev vite | grep -q 'vite@'; then
  npm ls -g --prefix "$tmp/prefix" --all --omit=dev vite >&2 || true
  echo "vite is in the installed dependency tree" >&2
  exit 1
fi
if find "$tmp/prefix" -path '*/node_modules/vite/package.json' | grep -q .; then
  echo "vite is installed under the prefix" >&2
  exit 1
fi

# The workspace packages are private, so the bundles must inline them.
if grep -l '@mdxserve/' "$tmp"/prefix/lib/node_modules/@karimsa/mdxserve/dist/*.js; then
  echo "a built server file still imports a workspace package" >&2
  exit 1
fi

bin="$tmp/prefix/bin/mdxserve"
test "$("$bin" --version)" = "$(node -p "require('./package.json').version")"
"$bin" --help | grep -q "^  setup"
"$bin" components search Callout | grep -q Callout
"$bin" components show Callout --json | node -e 'JSON.parse(require("fs").readFileSync(0,"utf8"))'
MDXSERVE_HOME="$tmp/home" "$bin" validate "$examples/01-markdown.md"     # static checks, no server

# Serve example/ with --auth open and fetch what a browser does: pair it without a code, then the
# shell, a built asset, a document and an image.
port="$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
MDXSERVE_HOME="$tmp/home" MDXSERVE_KEY_STORE=file "$bin" serve -p "$port" -w "$examples" --auth open --no-tailscale --no-advertise >"$tmp/serve.log" 2>&1 &
server_pid=$!
base="http://127.0.0.1:$port"
for _ in $(seq 1 100); do
  curl -sf -o /dev/null "$base/favicon.ico" && break
  sleep 0.2
done
page="$(node -e 'console.log(encodeURI(process.argv[1]))' "$examples/01-markdown.md")"
# An open server refuses a request with no credential, and pairs one that sends no code.
curl -sf "$base/__mdxserve/trpc/getServerInfo" | grep -q '"auth":"open"'
test "$(curl -s -o /dev/null -w '%{http_code}' "$base/__mdxserve/trpc/listRoots")" = 401
curl -sf -c "$tmp/cookies" -X POST -H 'Content-Type: application/json' \
  -d '{"respondWith":"cookie"}' "$base/__mdxserve/trpc/redeemPairing" >/dev/null
curl() { command curl -b "$tmp/cookies" "$@"; }
curl -sf -H 'Accept: text/html' "$base$page" >"$tmp/shell.html" || {
  cat "$tmp/serve.log" >&2
  exit 1
}
grep -q 'id="__mdxserve_route"' "$tmp/shell.html"
asset="$(grep -oE '/__mdxserve/assets/index-[A-Za-z0-9_-]+\.js' "$tmp/shell.html" | head -n 1)"
test -n "$asset"
curl -sf -D "$tmp/asset.headers" -o /dev/null "$base$asset"
grep -qi '^cache-control: public, max-age=31536000, immutable' "$tmp/asset.headers"
input="$(node -e 'console.log(encodeURIComponent(JSON.stringify({ path: process.argv[1] })))' "$examples/01-markdown.md")"
curl -sf "$base/__mdxserve/trpc/getDocument?input=$input" >"$tmp/document.json"
image="$(node -e '
  const body = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const tree = body.result.data.document;
  if (tree.schemaVersion !== 1) throw new Error("unexpected schemaVersion");
  const found = JSON.stringify(tree).match(/"src":"(\/__mdxserve\/getAsset\?[^"]+)"/);
  if (!found) throw new Error("no getAsset image in the document");
  console.log(found[1]);
' "$tmp/document.json")"
curl -sf -o "$tmp/logo.png" "$base$image"
cmp -s "$tmp/logo.png" "$examples/assets/logo.png"
# Highlighting loads Shiki, its grammars and its WASM engine from the installed package.
input="$(node -e 'console.log(encodeURIComponent(JSON.stringify({ path: process.argv[1], highlight: true })))' "$examples/01-markdown.md")"
curl -sf "$base/__mdxserve/trpc/getDocument?input=$input" >"$tmp/highlighted.json"
node -e '
  const body = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  let highlighted = 0;
  JSON.stringify(body.result.data.document, (key, value) => {
    if (value && value.type === "code" && Array.isArray(value.tokens)) highlighted++;
    return value;
  });
  if (highlighted === 0) throw new Error("no highlighted code block");
' "$tmp/highlighted.json"
kill "$server_pid"; wait "$server_pid" 2>/dev/null || true; server_pid=""
unset -f curl

# The default, pairing: started with no --auth and a key file (never the keychain here), it
# refuses an unpaired read, lets the CLI verbs in through the credential file, and reads for a
# device that redeemed a code from `mdxserve devices pair`.
export MDXSERVE_HOME="$tmp/home-jwt" MDXSERVE_KEY_STORE=file
"$bin" serve -p "$port" -w "$examples" --no-tailscale --no-advertise >"$tmp/serve-jwt.log" 2>&1 &
server_pid=$!
for _ in $(seq 1 100); do
  curl -sf -o /dev/null "$base/__mdxserve/trpc/getServerInfo" && break
  sleep 0.2
done
curl -sf "$base/__mdxserve/trpc/getServerInfo" | grep -q '"auth":"code"'
test "$(curl -s -o /dev/null -w '%{http_code}' "$base/__mdxserve/trpc/listRoots")" = 401
"$bin" docs >/dev/null
link="$("$bin" devices pair --json | node -e 'console.log(JSON.parse(require("fs").readFileSync(0,"utf8")).url)')"
code="$(node -e 'console.log(new URL(process.argv[1]).searchParams.get("code"))' "$link")"
token="$(curl -sf -X POST -H 'Content-Type: application/json' \
  -d "{\"code\":\"$code\",\"respondWith\":\"body\"}" "$base/__mdxserve/trpc/redeemPairing" |
  node -e 'console.log(JSON.parse(require("fs").readFileSync(0,"utf8")).result.data.tokens.authToken)')"
test "$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $token" "$base/__mdxserve/trpc/listRoots")" = 200
grep -q 'mdxserve devices pair --open' "$tmp/serve-jwt.log"
echo "smoke ok"
