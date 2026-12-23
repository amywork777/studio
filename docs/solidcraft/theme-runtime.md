# Studio canvas typeface

Run `scripts/studio-solidcraft-web.sh` with a checkout of the `studio-look` branch of `amywork777/solidcraft`. The script refuses one whose modeler differs from the installed OCCT CLI's. The build needs Rust’s `wasm32-unknown-unknown` target and the `wasm-bindgen` CLI version pinned in SolidCraft’s `Cargo.lock` on `PATH`. The script builds the runtime in a detached checkout and writes its commit to `revision` beside it. Reopen the editor after installing. For an isolated Electron check, set `STUDIO_SOLIDCRAFT_WEB_DIR` to the same directory for both the build and the app launch.

The browser measures and draws the canvas's words in Studio's font, at the size and spacing the page gives its own, so a row reads the same in SolidCraft and in Studio's viewers. Fixed-pitch text keeps SolidCraft's cells, with each character centred in its own. A character the browser has no glyph for keeps SolidCraft's. Changing Studio's font takes effect when the editor is reopened.

Three theme settings carry the rest of the look: `side_panel` colours the Browser apart from the ribbon, `drawing_stage` the backdrop around a drawing, and the `blur` option softens what is behind a see-through panel, on WebGPU and WebGL2. A runtime from before `studio-look` ignores or refuses them, so install both together.

The embedded chrome and native theme share Studio’s surface and text colors. A renderer check also softens dark fills, strokes, and foregrounds on the egui paint mesh, including paint that bypasses the theme. In light mode it uses Studio’s muted ink below #333. In dark mode it uses the panel tone for near-black paint. It preserves alpha and leaves the separate CAD rendering and image textures intact.

The narrow toolbar uses native SolidCraft icons with the active Studio palette. Use the build from the script above for both icon rendering and single-toolbar narrow mode. A runtime without both capabilities keeps its native ribbon. In narrow mode, sketch commands use the contextual native ribbon in place of the compact toolbar. Expanded mode keeps the native ribbon and its original layout.
