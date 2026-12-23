import css from "./viewerChrome.css?raw";
import script from "./viewerChrome.js?raw";

const attribute = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

/**
 * The text-to-cad viewer's page in the frame SolidCraft has: the same rows, Browser, change box and
 * view bar (`viewerChrome.js`). The viewer is the plugin's, so this works from outside, on the
 * regions it marks. `file` names what is open, which its mode comes from.
 */
export function withViewerFrame(html: string, file: string | undefined): string {
  return html.replace(
    /^\uFEFF?\s*<!doctype[^>]*>/i,
    (doctype) =>
      `${doctype}<style>${css}</style><script data-file="${attribute(file ?? "")}">${script}</script>`,
  );
}
