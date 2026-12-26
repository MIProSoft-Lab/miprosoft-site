#!/usr/bin/env bash
# Publishes the site on the UIB's web hosting (blocs.uib.cat/blog/2012/05/28/servei-de-webhosting/):
# builds it for the domain, and copies it with SSH into the `www` folder of the
# hosting account, sending only what changed. The server and the user are under
# `deploy:` in site.config.yaml; the password is asked for (or use an SSH key).
#
# The UIB only accepts SSH/SFTP connections from its network: elsewhere, connect
# to its VPN first (tic.uib.cat/Servei/Cataleg_serveis/Xarxa-privada-virtual-VPN/).
#
#   npm run deploy:uib                 build, show what changes, ask, upload
#   npm run deploy:uib -- --dry-run    only show what would change
#   npm run deploy:uib -- --yes        don't ask (e.g. from another script)
#   npm run deploy:uib -- --no-build   upload the dist/ already built
#
# Files on the server that are no longer in the site are deleted, except
# `php-wrapper`, which the hosting needs (the UIB's instructions say never to
# delete it). Before anything is deleted, the list is shown and you are asked.
set -euo pipefail
cd "$(dirname "$0")/.."

DRY_RUN=0; YES=0; BUILD=1
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --yes) YES=1 ;;
    --no-build) BUILD=0 ;;
    *) echo "Unknown option: $arg (see the top of $0)" >&2; exit 2 ;;
  esac
done

# deploy.host, deploy.user, deploy.dir and deploy.url from site.config.yaml.
setting() {
  node --input-type=module -e "import { parse } from 'yaml'; import { readFileSync } from 'node:fs';
    const d = parse(readFileSync('site.config.yaml', 'utf8'))?.deploy?.uib ?? {};
    process.stdout.write(String(d['$1'] ?? ''));"
}
HOST=$(setting host); USER_NAME=$(setting user); DIR=$(setting dir); URL=$(setting url)
DIR=${DIR:-www}
URL=${URL:-https://$HOST}
if [[ -z "$HOST" || -z "$USER_NAME" ]]; then
  echo "Set deploy.uib.host and deploy.uib.user in site.config.yaml (they are in the UIBdigital request of the hosting)." >&2
  exit 1
fi
REMOTE="$USER_NAME@$HOST"

# One connection for every step, so the password is asked for only once.
SOCKET_DIR=$(mktemp -d)
trap 'ssh -o ControlPath="$SOCKET_DIR/s" -O exit "$REMOTE" >/dev/null 2>&1 || true; rm -rf "$SOCKET_DIR"' EXIT
SSH=(${UIB_SSH:-ssh} -o ControlMaster=auto -o ControlPath="$SOCKET_DIR/s" -o ControlPersist=120 -o ConnectTimeout=15)

# ---------- Build ----------

if [[ -n "$(git status --porcelain 2>/dev/null)" ]]; then
  echo "Note: there are uncommitted changes; they will be published too."
fi
if (( BUILD )); then
  echo "Building the site for ${URL}…"
  # The pages' addresses (canonical, sharing, sitemap) are those of the UIB domain.
  SITE_URL="${URL%/}" BASE_PATH=/ npm run build --silent
  # The build also wrote the CMS's configuration for this domain: back to the repository's.
  node scripts/cms-config.mjs >/dev/null
fi
[[ -f dist/index.html ]] || { echo "dist/ is not built: run without --no-build." >&2; exit 1; }

# ---------- Connect ----------

echo "Connecting to ${REMOTE}…"
if ! "${SSH[@]}" "$REMOTE" "test -d '$DIR'"; then
  echo "Could not connect, or there is no '$DIR' folder in the account." >&2
  echo "Outside the UIB network, connect to the UIB's VPN first; check the user and the server in site.config.yaml." >&2
  exit 1
fi
if ! "${SSH[@]}" "$REMOTE" "command -v rsync" >/dev/null; then
  echo "The server has no rsync, which this script needs. Upload dist/ by hand with SFTP (e.g. FileZilla) into '$DIR', keeping php-wrapper." >&2
  exit 1
fi

# ---------- Upload ----------

# -c: compare by content, since a build gives every file a new date; -p: with
# their permissions (readable by everyone). An excluded file is never deleted.
# Only options that macOS's rsync (openrsync) also has.
RSYNC=(rsync -rlpc --delete --exclude=/php-wrapper --exclude=.DS_Store -e "${SSH[*]}" dist/ "$REMOTE:$DIR/")

changes=$("${RSYNC[@]}" --dry-run --itemize-changes)
uploads=$(grep -c '^<f' <<<"$changes" || true)
deletions=$(grep '^\*deleting' <<<"$changes" | sed 's/^\*deleting *//' || true)
echo "$uploads files to upload, $(grep -c . <<<"$deletions" || true) to delete."
if [[ -n "$deletions" ]]; then
  echo "To delete from the server (no longer in the site):"
  sed 's/^/  /' <<<"$deletions" | head -40
  (( $(grep -c . <<<"$deletions") > 40 )) && echo "  …"
fi
if (( DRY_RUN )); then echo "Dry run: nothing changed."; exit 0; fi
if [[ -z "$deletions" && "$uploads" == 0 ]]; then echo "The site is already up to date."; exit 0; fi
if (( ! YES )); then
  read -r -p "Publish on $URL? [y/N] " answer
  [[ "$answer" == [yYsS]* ]] || { echo "Nothing changed."; exit 0; }
fi

"${RSYNC[@]}"
echo "Published on $URL"
