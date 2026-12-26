import css from "./viewerChrome.css?raw";
import icons from "./viewerIcons.js?raw";
import parts from "./viewerParts.js?raw";
import browser from "./viewerBrowser.js?raw";
import view from "./viewerView.js?raw";
import search from "./viewerSearch.js?raw";
import chrome from "./viewerChrome.js?raw";

const attribute = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

/**
 * The text-to-cad viewer's page in the frame SolidCraft has (`viewerChrome.js`), put on from outside
 * as the viewer is the plugin's. `file` names what is open. Without SolidCraft the view cube, and all
 * of a scripted part's screen, stay the viewer's own.
 */
export function withViewerFrame(
  html: string,
  file: string | undefined,
  solidCraft: boolean,
): string {
  const scripts = [icons, parts, browser, view, search, chrome]
    .map((script) => `<script data-file="${attribute(file ?? "")}">${script}</script>`)
    .join("");
  const alone = solidCraft
    ? ""
    : '<script>document.documentElement.dataset.studioAlone = "";</script><style>[data-studio-own] [id^="studio-"]{display:none!important}</style>';
  return html.replace(
    /^\uFEFF?\s*<!doctype[^>]*>/i,
    (doctype) => `${doctype}<style data-studio-frame>${css}</style>${alone}${scripts}`,
  );
}
