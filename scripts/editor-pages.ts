// @effect-diagnostics nodeBuiltinImport:off - a build step the launcher runs before the app starts.
/**
 * Builds a Studio plugin's editor page into the one HTML file its MCP Apps view serves: Studio frames
 * views from a single document, so script and styles are inlined. React and lucide come from the web
 * app. The script editor uses the CAD viewer’s three.js for its camera controls.
 */
import * as NodeFS from "node:fs";
import { build } from "esbuild";
import * as NodePath from "node:path";

/** Builds the page in `editor` (its index.html and src/main.tsx) to `outFile`. */
export async function buildEditorPage(
  appRoot: string,
  editor: string,
  outFile: string,
): Promise<void> {
  const built = await build({
    entryPoints: [NodePath.join(editor, "src", "main.tsx")],
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    write: false,
    jsx: "automatic",
    ...(NodePath.basename(editor) === "script-editor"
      ? {
          loader: { ".js": "jsx" },
          // Viewer components from the submodule must share the editor’s React instance.
          alias: {
            react: NodePath.join(appRoot, "apps", "web", "node_modules", "react"),
            "react-dom": NodePath.join(appRoot, "apps", "web", "node_modules", "react-dom"),
            // From source, as the page’s own imports are, so nothing is built first or included twice.
            "@cad/ui/utils": NodePath.join(appRoot, "text-to-cad/packages/ui/src/lib/utils.js"),
            "@cad/ui": NodePath.join(appRoot, "text-to-cad", "packages", "ui", "src"),
            "@cad/core": NodePath.join(appRoot, "text-to-cad", "packages", "core", "src"),
          },
        }
      : {}),
    legalComments: "none",
    nodePaths: [
      ...(NodePath.basename(editor) === "script-editor"
        ? [NodePath.join(appRoot, "text-to-cad", "node_modules")]
        : []),
      NodePath.join(appRoot, "apps", "web", "node_modules"),
      NodePath.join(appRoot, "packages", "client-runtime", "node_modules"),
    ],
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  const script = built.outputFiles[0]?.text ?? "";
  const styles = NodeFS.readFileSync(NodePath.join(editor, "src", "styles.css"), "utf8");
  const page = NodeFS.readFileSync(NodePath.join(editor, "index.html"), "utf8")
    .replace("/*STYLES*/", () => styles.replaceAll("</style", "<\\/style"))
    .replace("/*SCRIPT*/", () => script.replaceAll("</script", "<\\/script"));
  NodeFS.mkdirSync(NodePath.dirname(outFile), { recursive: true });
  NodeFS.writeFileSync(outFile, page);
}

if (import.meta.main) {
  const root = NodePath.dirname(import.meta.dirname);
  await buildEditorPage(
    root,
    NodePath.join(root, "studio-plugins/solidcraft/script-editor"),
    process.argv[2]!,
  );
}
