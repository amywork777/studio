#!/usr/bin/env bash
# Install the editor of the same checkout as the native OCCT CLI. No telemetry.
set -euo pipefail
studio_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
solidcraft_root="$(cd "${1:-$studio_root/../solidcraft-occt}" && pwd)"
runtime="$HOME/.local/share/studio/solidcraft-occt"
destination="${STUDIO_SOLIDCRAFT_WEB_DIR:-$runtime/web}"
revision="$(git -C "$solidcraft_root" rev-parse HEAD)"
# The native CLI and this editor must run the same modeler. The editor's checkout may be ahead of the
# installed CLI only in how things look.
if [[ -f "$runtime/revision" ]]; then
  native="$(cat "$runtime/revision")"
  modeler="$(git -C "$solidcraft_root" diff --name-only "$native" "$revision" -- . \
    ':!vendor/egui' ':!crates/look' ':!crates/theme' ':!crates/ui-kit' ':!crates/ui-egui' \
    ':!apps/solidcraft-web' ':!attribution' ':!docs' ':!Cargo.lock' || echo unknown)"
  if [[ -n "$modeler" ]]; then
    echo "Use the SolidCraft checkout matching the installed OCCT CLI." >&2
    exit 1
  fi
fi
if ! command -v wasm-bindgen >/dev/null; then
  echo "Put the wasm-bindgen CLI version from SolidCraft's Cargo.lock on PATH." >&2
  exit 1
fi

# Compile the commit in a detached checkout so local SolidCraft edits stay untouched.
scratch="$(mktemp -d "${TMPDIR:-/tmp}/studio-solidcraft-web.XXXXXXXX")"
cleanup() {
  git -C "$solidcraft_root" worktree remove --force "$scratch/source" 2>/dev/null || true
  rm -rf "$scratch"
}
trap cleanup EXIT
# Build inputs include bundled fonts and artwork outside some sparse checkout patterns.
git -C "$solidcraft_root" -c core.sparseCheckout=false worktree add --detach "$scratch/source" "$revision"
cd "$scratch/source"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$solidcraft_root/target}"
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=64
export CARGO_PROFILE_RELEASE_OPT_LEVEL=1 CARGO_PROFILE_RELEASE_DEBUG=0
cargo build --locked -j2 --release -p solidcraft-web --no-default-features --features solidcore --target wasm32-unknown-unknown --bin solidcraft-web
wasm-bindgen --target web --remove-name-section --remove-producers-section --out-name solidcraft --out-dir "$scratch/web" \
  "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/solidcraft-web.wasm"
gzip -f "$scratch/web/solidcraft_bg.wasm"
mkdir -p "$destination"
for name in solidcraft.js solidcraft.d.ts solidcraft_bg.wasm.d.ts solidcraft_bg.wasm.gz; do
  cp "$scratch/web/$name" "$destination/$name.new"
  mv "$destination/$name.new" "$destination/$name"
done
echo "$revision" >"$destination/revision"
