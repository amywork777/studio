# Studio canvas typeface

Run `scripts/studio-solidcraft-web.sh` with the SolidCraft checkout that matches the installed OCCT CLI. The build needs Rust’s `wasm32-unknown-unknown` target and the `wasm-bindgen` CLI version pinned in SolidCraft’s `Cargo.lock` on `PATH`. The script applies Studio’s web renderer patch in a detached checkout and builds the runtime. Reopen the editor after installing. For an isolated Electron check, set `STUDIO_SOLIDCRAFT_WEB_DIR` to the same directory for both the build and the app launch.

The browser rasterizes glyphs in Studio’s font stack at the editor’s physical pixel size. Each bitmap keeps its natural proportions and is centered within its original advance. SolidCraft keeps its native line widths, shaping, hit targets, caret metrics, and clip rectangles. Glyphs whose source character or browser bitmap cannot be resolved keep their native rendering. Changing Studio’s configured font takes effect when the editor runtime is reopened.

The embedded chrome and native theme share Studio’s surface and text colors. A renderer check also softens dark fills, strokes, and foregrounds on the egui paint mesh, including paint that bypasses the theme. In light mode it uses Studio’s muted ink below #333. In dark mode it uses the panel tone for near-black paint. It preserves alpha and leaves the separate CAD rendering and image textures intact.

The narrow toolbar uses native SolidCraft icons with the active Studio palette. Use the build from the script above for both icon rendering and single-toolbar narrow mode. A runtime without both capabilities keeps its native ribbon. In narrow mode, sketch commands use the contextual native ribbon in place of the compact toolbar. Expanded mode keeps the native ribbon and its original layout.
