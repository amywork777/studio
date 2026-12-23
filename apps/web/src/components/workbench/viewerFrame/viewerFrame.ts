import css from "./viewerChrome.css?raw";
import icons from "./viewerIcons.js?raw";
import studioIcons from "./viewerStudioIcons.js?raw";
import parts from "./viewerParts.js?raw";
import browser from "./viewerBrowser.js?raw";
import view from "./viewerView.js?raw";
import search from "./viewerSearch.js?raw";
import chrome from "./viewerChrome.js?raw";

const attribute = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

/**
 * The text-to-cad viewer's page in the frame SolidCraft has: the same rows, Browser, change box,
 * view bar and command search (`viewerChrome.js`). The viewer is the plugin's, so this works from
 * outside, on the regions it marks. `file` names what is open, which its mode comes from.
 */
export function withViewerFrame(html: string, file: string | undefined): string {
  const scripts = [icons, studioIcons, parts, browser, view, search, chrome]
    .map((script) => `<script data-file="${attribute(file ?? "")}">${script}</script>`)
    .join("");
  return html.replace(
    /^\uFEFF?\s*<!doctype[^>]*>/i,
    (doctype) => `${doctype}<style>${css}</style>${scripts}`,
  );
}
