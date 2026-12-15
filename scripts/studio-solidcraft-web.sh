#!/usr/bin/env bash
# Builds SolidCraft's browser app (MIT OR Apache-2.0, https://github.com/tangency-labs/solidcraft) at a
# pinned commit into apps/web/public/solidcraft, where Studio's part editor frames it (`?embed=editor`).
# SolidCraft's code is built as it is; three things differ from their release, all in the build copy:
#   - every brand-licensed icon master (crates/look/icons/design/svg, LICENSE-BRAND) is Studio's own
#     (`studio-solidcraft-icons.ts`: lucide's where it has one, drawn for Studio where not), and the
#     page carries no SolidCraft name, logo or app icon (the brand licence needs permission);
#   - no anonymous usage statistics (`usage-stats` off): Studio itself sends only its own counts (law 9);
#   - the splash does not hold for its logo's animation.
# Needs git, curl, rustup (SolidCraft pins its own Rust) and about 10 GB free. A cold build took 25
# minutes on a 14-core Mac; the app is about 270 MB, most of it the wasm.
set -euo pipefail

REPO="${SOLIDCRAFT_REPO:-https://github.com/tangency-labs/solidcraft}"
REV="${SOLIDCRAFT_REV:-b2a03b04c469c004aae528275a4da922dcf23906}" # main, 0.65.0-dev
TRUNK_VERSION=0.21.14
HERE="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${SOLIDCRAFT_WEB_WORK:-$HOME/.cache/studio-solidcraft-web}"
OUT="$HERE/apps/web/public/solidcraft"
SRC="$WORK/src"
export PATH="$HOME/.cargo/bin:$WORK/bin:$PATH"

mkdir -p "$WORK/bin"
if [ ! -d "$SRC/.git" ]; then
  git clone --filter=blob:none --no-checkout "$REPO" "$SRC"
fi
git -C "$SRC" cat-file -e "$REV^{commit}" 2>/dev/null || git -C "$SRC" fetch --filter=blob:none origin "$REV"
git -C "$SRC" checkout --force --quiet "$REV"
git -C "$SRC" clean -fdq -- crates/look/icons apps/solidcraft-web assets/styles/web

if ! trunk --version 2>/dev/null | grep -q "$TRUNK_VERSION"; then
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) triple=aarch64-apple-darwin ;;
    Darwin-x86_64) triple=x86_64-apple-darwin ;;
    Linux-x86_64) triple=x86_64-unknown-linux-gnu ;;
    *) echo "studio-solidcraft-web: no trunk download for $(uname -s)-$(uname -m); install trunk $TRUNK_VERSION" >&2; exit 1 ;;
  esac
  curl -fsSL "https://github.com/trunk-rs/trunk/releases/download/v$TRUNK_VERSION/trunk-$triple.tar.gz" | tar -xz -C "$WORK/bin" trunk
fi

# Studio's icons: every master keeps its name (aliases and accents name them); a name Studio has no
# icon for stops the build. The loading logo is Studio's mark.
node "$HERE/scripts/studio-solidcraft-icons.ts" "$SRC"

# The page: no SolidCraft name or app icon, no telemetry, no splash hold.
page="$SRC/apps/solidcraft-web/index.html"
sed -i.bak -E \
  -e '/assets\/icons\/app\//d' \
  -e 's#<title>[^<]*</title>#<title>Part editor</title>#' \
  -e '/<meta (property="og:|name="twitter:|name="description")/d' \
  -e '/rel="canonical"/d' \
  -e 's/Loading SolidCraft&hellip;/Loading the part editor\&hellip;/' \
  -e '/rel="(icon|apple-touch-icon|manifest)"/d' \
  -e 's/if \("serviceWorker" in navigator\)/if (false)/' \
  -e 's#(data-bin="solidcraft-web")#\1 data-cargo-no-default-features data-cargo-features="profile,mesh-convert,cadir,solidcore"#' \
  "$page"
rm -f "$page.bak"
sed -i.bak -E 's/^([[:space:]]*const LOADING_MIN_MS: f64 = )[0-9_.]+;/\10.0;/' "$SRC/apps/solidcraft-web/src/main.rs"
rm -f "$SRC/apps/solidcraft-web/src/main.rs.bak"
grep -q 'LOADING_MIN_MS: f64 = 0.0;' "$SRC/apps/solidcraft-web/src/main.rs" || { echo "studio-solidcraft-web: splash hold not found" >&2; exit 1; }
grep -q 'if (false)' "$page" || { echo "studio-solidcraft-web: could not turn the service worker off" >&2; exit 1; }
grep -q 'data-cargo-no-default-features' "$page" || { echo "studio-solidcraft-web: could not turn usage-stats off" >&2; exit 1; }

(cd "$SRC/apps/solidcraft-web" && CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-8}" trunk build --release --public-url ./)

rm -rf "$OUT"
mkdir -p "$OUT"
cp -R "$SRC/dist/web/." "$OUT/"
rm -f "$OUT/manifest.webmanifest" "$OUT/sw.js"
rm -rf "$OUT/icons"
cp "$SRC/LICENSE-MIT" "$SRC/LICENSE-APACHE" "$SRC/NOTICE" "$OUT/"
# The icons drawn from lucide's (ISC).
cp "$(dirname "$(node -p 'require.resolve("lucide-react/package.json", { paths: [process.argv[1]] })' "$HERE/apps/web")")/LICENSE" "$OUT/LICENSE-lucide"
printf '%s\n' "$REV" >"$OUT/REVISION"
printf '*\n' >"$OUT/.gitignore" # built, never committed
echo "SolidCraft $REV built into $OUT"
