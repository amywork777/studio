#!/usr/bin/env bash
# Install the editor of the same checkout as the native OCCT CLI. No telemetry.
set -euo pipefail
studio_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${1:-$studio_root/../solidcraft-occt}"
runtime="$HOME/.local/share/studio/solidcraft-occt"
if [[ -f "$runtime/revision" && "$(git rev-parse HEAD)" != "$(cat "$runtime/revision")" ]]; then
  echo "Use the SolidCraft checkout matching the installed OCCT CLI." >&2
  exit 1
fi
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/target}"
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=64
export CARGO_PROFILE_RELEASE_OPT_LEVEL=1 CARGO_PROFILE_RELEASE_DEBUG=0
cargo build --locked -j2 --release -p solidcraft-web --no-default-features --features solidcore --target wasm32-unknown-unknown --bin solidcraft-web
wasm-bindgen --target web --remove-name-section --remove-producers-section --out-name solidcraft --out-dir "$runtime/web" \
  "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/solidcraft-web.wasm"
gzip -f "$runtime/web/solidcraft_bg.wasm"
