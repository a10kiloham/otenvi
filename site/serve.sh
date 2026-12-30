#!/usr/bin/env bash
# Publishes the app's public pages (about, support, privacy, terms) on a web server that runs Caddy.
#
#   git clone <this repository> otenvi && cd otenvi
#   ./site/serve.sh
#
# Run it again whenever the pages change: it pulls, rebuilds and reloads Caddy.
#
# The first run asks for the domain and the publisher's details and keeps them in site/site.env,
# which git ignores. To skip the questions, copy site/site.env.example to site/site.env and fill it in,
# or copy a site.env from another machine. Nothing this script writes is tracked by git.
#
# What it does:
#   1. git pull (skip with --no-pull)
#   2. builds the pages with Node, or with a Node container when Node is not installed
#   3. writes them to <SITE_DIR>/public and a Caddy site block to <SITE_DIR>/Caddyfile
#   4. adds one `import` line to your Caddyfile the first time (after asking, with a backup),
#      checks the configuration and reloads Caddy; if the check fails the Caddyfile is put back
#   5. asks the live site for /privacy and says what came back
#
# Options: --no-pull   --yes (no questions about the Caddyfile)   --build-only (no Caddy changes)
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/.." && pwd)"
env_file="$here/site.env"
pull=1; yes=0; build_only=0
for a in "$@"; do
  case "$a" in
    --no-pull) pull=0 ;;
    --yes|-y) yes=1 ;;
    --build-only) build_only=1 ;;
    -h|--help) sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $a" >&2; exit 2 ;;
  esac
done

say() { printf '%s\n' "$*"; }
die() { printf 'site: %s\n' "$*" >&2; exit 1; }

# ---- settings ---------------------------------------------------------------------------------
ask() { # ask <NAME> <question> [default]
  local name="$1" q="$2" def="${3:-}" v
  if [ -n "$def" ]; then read -r -p "$q [$def]: " v </dev/tty; v="${v:-$def}"; else read -r -p "$q: " v </dev/tty; fi
  printf '%s=%s\n' "$name" "$v" >>"$env_file"
}
if [ ! -f "$env_file" ]; then
  [ -r /dev/tty ] || die "site/site.env is missing. Copy site/site.env.example to site/site.env and fill it in."
  say "First run: a few questions. The answers are kept in site/site.env (not tracked by git)."
  ( umask 077; : >"$env_file" )
  ask SITE_DOMAIN "Domain to serve the pages at (for example example.com)"
  ask OTENVI_CONTACT_EMAIL "Public contact address for support and privacy questions"
  ask OTENVI_PUBLISHER "Publisher's name as it should read on the pages" "the Otenvi developer"
  ask OTENVI_REPO_URL "Address of the public code repository (empty for none)" "$(git -C "$repo" remote get-url origin 2>/dev/null | sed -E 's#^git@([^:]+):#https://\1/#; s#\.git$##' || true)"
  today="$(LC_ALL=C date '+%-d %B %Y')"
  printf 'OTENVI_PRIVACY_DATE=%s\nOTENVI_TERMS_DATE=%s\n' "$today" "$today" >>"$env_file"
  say "Saved. Other settings are described in site/site.env.example."
fi
names=()
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in ''|\#*) continue ;; esac
  [[ "$line" =~ ^[[:space:]]*([A-Z][A-Z0-9_]*)[[:space:]]*=[[:space:]]*(.*)$ ]] || continue
  k="${BASH_REMATCH[1]}"; v="${BASH_REMATCH[2]}"
  v="${v%"${v##*[![:space:]]}"}"
  if [[ "$v" =~ ^\"(.*)\"$ || "$v" =~ ^\'(.*)\'$ ]]; then v="${BASH_REMATCH[1]}"; fi
  export "$k=$v"; names+=("$k")
done <"$env_file"

domain="${SITE_DOMAIN:-}"
[ -n "$domain" ] || die "SITE_DOMAIN is not set in site/site.env."
[ -n "${OTENVI_CONTACT_EMAIL:-}" ] || die "OTENVI_CONTACT_EMAIL is not set in site/site.env."
site_dir="${SITE_DIR:-/srv/otenvi-site}"
www="${SITE_WWW:-1}"

SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo"

# ---- 1. pull ----------------------------------------------------------------------------------
if [ "$pull" = 1 ] && git -C "$repo" rev-parse --git-dir >/dev/null 2>&1; then
  say "Updating the repository…"
  git -C "$repo" pull --ff-only --quiet || die "git pull failed. Fix it, or run again with --no-pull."
fi

# ---- 2 and 3. build into <site_dir>/public -------------------------------------------------------
if [ ! -d "$site_dir" ] && ! mkdir -p "$site_dir" 2>/dev/null; then
  say "Creating $site_dir (needs sudo)…"
  $SUDO mkdir -p "$site_dir"
fi
[ -w "$site_dir" ] || $SUDO chown "$(id -u):$(id -g)" "$site_dir"
chmod 755 "$site_dir"
new="$site_dir/public.new"; old="$site_dir/public.old"
[ "$new" = "/public.new" ] && die "SITE_DIR is empty."
rm -rf "$new" "$old"
node_ok=0
if command -v node >/dev/null 2>&1 && [ "$(node -p 'Number(process.versions.node.split(".")[0]) >= 18')" = true ]; then node_ok=1; fi
say "Building the pages…"
if [ "$node_ok" = 1 ]; then
  node "$here/build.mjs" --out "$new" >/dev/null
elif command -v docker >/dev/null 2>&1; then
  envs=(); for n in "${names[@]}"; do envs+=(-e "$n"); done
  docker run --rm -u "$(id -u):$(id -g)" "${envs[@]}" -v "$repo":/src:ro -v "$site_dir":/out node:22-alpine \
    node /src/site/build.mjs --out /out/public.new >/dev/null
else
  die "Neither Node 18+ nor Docker is installed; one of them is needed to build the pages."
fi
[ -f "$new/privacy.html" ] || die "The build produced no privacy page."
chmod -R a+rX "$new"
[ -d "$site_dir/public" ] && mv "$site_dir/public" "$old"
mv "$new" "$site_dir/public"
rm -rf "$old"
say "Pages are in $site_dir/public."
[ "$build_only" = 1 ] && { say "Build only: Caddy was not touched."; exit 0; }

# ---- 4. Caddy ---------------------------------------------------------------------------------
# Caddy may run on this machine or in a container. In a container it sees files at other paths,
# so every path is translated through the container's mounts.
container="${CADDY_CONTAINER:-}"
if [ -z "$container" ] && ! command -v caddy >/dev/null 2>&1 && command -v docker >/dev/null 2>&1; then
  found="$(docker ps --format '{{.Names}} {{.Image}}' 2>/dev/null | awk 'tolower($2) ~ /caddy/ {print $1}')"
  if [ "$(printf '%s' "$found" | grep -c .)" = 1 ]; then container="$found"; say "Using the Caddy container \"$container\"."; fi
fi
mounts=""
if [ -n "$container" ]; then
  mounts="$(docker inspect "$container" --format '{{range .Mounts}}{{.Source}}|{{.Destination}}{{"\n"}}{{end}}')" \
    || die "Cannot inspect the container \"$container\"."
elif ! command -v caddy >/dev/null 2>&1; then
  die "Caddy was not found. Install it, or set CADDY_CONTAINER in site/site.env. The pages are built; only the web server step is left."
fi
in_caddy() { # host path → the path Caddy sees (empty when the container cannot see it)
  local p="$1" best="" bs="" s d
  [ -z "$container" ] && { printf '%s' "$p"; return; }
  while IFS='|' read -r s d; do
    [ -n "$s" ] || continue
    if [ "$p" = "$s" ] || [ "${p#"$s"/}" != "$p" ]; then
      [ "${#s}" -gt "${#bs}" ] && { bs="$s"; best="$d${p#"$s"}"; }
    fi
  done <<<"$mounts"
  printf '%s' "$best"
}
on_host() { # the path Caddy sees → host path
  local p="$1" best="" bd="" s d
  [ -z "$container" ] && { printf '%s' "$p"; return; }
  while IFS='|' read -r s d; do
    [ -n "$d" ] || continue
    if [ "$p" = "$d" ] || [ "${p#"$d"/}" != "$p" ]; then
      [ "${#d}" -gt "${#bd}" ] && { bd="$d"; best="$s${p#"$d"}"; }
    fi
  done <<<"$mounts"
  printf '%s' "$best"
}
root_c="$(in_caddy "$site_dir/public")"; snippet_c="$(in_caddy "$site_dir/Caddyfile")"
if [ -z "$root_c" ]; then
  say "The Caddy container \"$container\" cannot see $site_dir. Folders it can see:"
  printf '%s\n' "$mounts" | awk -F'|' 'NF==2 {print "  " $1}'
  die "Set SITE_DIR in site/site.env to a folder inside one of these (or mount $site_dir into the container), then run again."
fi

{
  say "# Written by site/serve.sh from site/site.env. Do not edit: it is replaced on every run."
  if [ "$www" = 1 ]; then
    say "www.$domain {"
    say "	redir https://$domain{uri} permanent"
    say "}"
    say ""
  fi
  say "$domain {"
  say "	encode zstd gzip"
  say "	header Strict-Transport-Security \"max-age=31536000\""
  say "	header X-Content-Type-Options \"nosniff\""
  say "	header Referrer-Policy \"strict-origin-when-cross-origin\""
  if [ -n "${SITE_DEMO_UPSTREAM:-}" ] && [ -n "${OTENVI_REVIEW_KEY:-}" ]; then
    say "	# a demonstration server, reached only by requests that carry the access key"
    say "	@demo header X-Inventory-Key \"$OTENVI_REVIEW_KEY\""
    say "	handle @demo {"
    say "		reverse_proxy $SITE_DEMO_UPSTREAM"
    say "	}"
  fi
  say "	handle {"
  say "		root * $root_c"
  say "		rewrite / /about"
  say "		try_files {path}.html {path}"
  say "		file_server"
  say "	}"
  say "}"
} >"$site_dir/Caddyfile.new"
chmod 644 "$site_dir/Caddyfile.new"
mv "$site_dir/Caddyfile.new" "$site_dir/Caddyfile"

caddyfile_c="${CADDYFILE:-/etc/caddy/Caddyfile}"          # as Caddy sees it
caddyfile="$(on_host "$caddyfile_c")"                       # as this machine sees it
[ -n "$caddyfile" ] && [ -f "$caddyfile" ] || die "Caddy's configuration file was not found (looked for $caddyfile_c). Set CADDYFILE in site/site.env."
W=""; [ -w "$caddyfile" ] && [ -w "$(dirname "$caddyfile")" ] || W="$SUDO"
caddy_do() { if [ -n "$container" ]; then docker exec "$container" caddy "$@"; else caddy "$@"; fi; }
check() { caddy_do validate --config "$caddyfile_c" --adapter caddyfile >"$site_dir/.validate.log" 2>&1; }
reload() {
  if [ -z "$container" ] && command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet caddy 2>/dev/null; then
    $SUDO systemctl reload caddy
  else
    caddy_do reload --config "$caddyfile_c" --adapter caddyfile >/dev/null 2>&1
  fi
}

line="import $snippet_c"
backup=""
if ! $W grep -qxF "$line" "$caddyfile" 2>/dev/null && ! $W grep -qE "^[[:space:]]*import[[:space:]]+$snippet_c[[:space:]]*$" "$caddyfile"; then
  if $W grep -qE "^[[:space:]]*(www\.)?${domain//./\\.}([[:space:]]|,|\{|$)" "$caddyfile"; then
    die "$caddyfile already has a site for $domain. Remove that block (the import line below replaces it), then run again:
    $line"
  fi
  say ""
  say "Caddy needs one line at the end of $caddyfile:"
  say "    $line"
  if [ "$yes" != 1 ]; then
    [ -r /dev/tty ] || die "Add that line yourself, or run again with --yes."
    read -r -p "Add it now? A backup is kept beside the file. [Y/n] " r </dev/tty
    case "$r" in n|N|no|No) die "Not added. Add the line yourself and reload Caddy." ;; esac
  fi
  backup="$caddyfile.before-otenvi-site"
  $W cp -p "$caddyfile" "$backup"
  printf '\n# Otenvi public pages (site/serve.sh)\n%s\n' "$line" | $W tee -a "$caddyfile" >/dev/null
fi
if ! check; then
  tail -n 5 "$site_dir/.validate.log" >&2 || true
  if [ -n "$backup" ]; then $W cp -p "$backup" "$caddyfile"; die "Caddy rejected the configuration, so $caddyfile was put back as it was."; fi
  die "Caddy rejected the configuration. $caddyfile was not changed by this run."
fi
rm -f "$site_dir/.validate.log"
reload || die "The configuration is valid but Caddy did not reload. Reload it yourself."
say "Caddy reloaded."

# ---- 5. look at the live site -----------------------------------------------------------------
case "$domain" in *:*|*/*) exit 0 ;; esac
if command -v curl >/dev/null 2>&1; then
  code="000"
  for _ in 1 2 3 4 5 6; do
    code="$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$domain/privacy" || true)"
    [ "$code" = 200 ] && break
    sleep 5
  done
  if [ "$code" = 200 ]; then
    say "Live: https://$domain/  (about, /support, /privacy, /terms)"
  else
    say "https://$domain/privacy answered $code. Caddy is set up; check that the DNS records for $domain"
    [ "$www" = 1 ] && say "and www.$domain"
    say "point at this machine and that ports 80 and 443 are open. The certificate is issued once they do."
  fi
fi
