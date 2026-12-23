// Runs inside the text-to-cad viewer's page (`viewerFrame.ts` puts it there): gives the page the
// structure SolidCraft's has (`script-editor/src/WorkspaceBar.tsx`, `CompactTools.tsx`): the mode
// row, a ribbon of labelled tools, a Browser and the view bar. The viewer's own buttons stay its
// own; this names and places them, and adds the ones that open a part of its panel.
(() => {
  const file = (document.currentScript?.dataset.file ?? "").toLowerCase();
  const extension = file.slice(file.lastIndexOf(".") + 1);
  const mainModes = [
    ["part", "Design"],
    ["assembly", "Assemble"],
    ["drawing", "Drawing"],
    ["rendering", "Render"],
  ];
  const moreModes = [
    ["motion", "Motion"],
    ["surfacing", "Surfacing"],
    ["sheetMetal", "Sheet Metal"],
    ["weldments", "Weldments"],
    ["plastic", "Plastic"],
    ["forms", "Forms"],
  ];
  const kinds = {
    step: "part",
    stp: "part",
    pdf: "drawing",
    kicad_pcb: "Board",
    kicad_sch: "Schematic",
    dxf: "Flat Profile",
    urdf: "Robot",
    srdf: "Robot",
    sdf: "Robot",
    xml: "Robot",
    gsl: "Implicit",
    ngc: "Machining",
    gcode: "Printing",
  };

  // Two-tone like SolidCraft's: an outline, a light face and a solid face, in one ink.
  const L = (d) =>
    `<path d="${d}" fill="none" stroke="#000" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/>`;
  const F = (d, o = 0.22) => `<path d="${d}" fill="#000" fill-opacity="${o}"/>`;
  const cube = "M12 3.5 19 7.5V16L12 20 5 16V7.5Z";
  const icons = {
    select: F("M6 4 18.5 10.5 13 12.5 10.7 18.5Z") + L("M6 4 18.5 10.5 13 12.5 10.7 18.5Z"),
    draw:
      F("M15.5 4.5 19.5 8.5 9 19 4.5 19.5 5 15Z") +
      F("M15.5 4.5 19.5 8.5 17 11 13 7Z", 0.75) +
      L("M15.5 4.5 19.5 8.5 9 19 4.5 19.5 5 15Z"),
    measure:
      F("M3 14.5 14.5 3 21 9.5 9.5 21Z") +
      L("M3 14.5 14.5 3 21 9.5 9.5 21ZM6.5 11 8.5 13M9.5 8 12.5 11M12.5 5 14.5 7"),
    display:
      F("M12 3.5 19 7.5 12 11.5 5 7.5Z") +
      F("M12 11.5 19 7.5V16L12 20Z", 0.75) +
      L(`${cube}M5 7.5 12 11.5 19 7.5M12 11.5V20`),
    preview:
      F("M12 3.5A8.5 8.5 0 1 1 12 20.5 8.5 8.5 0 0 1 12 3.5Z") +
      F("M10 8 16 12 10 16Z", 0.85) +
      L("M12 3.5A8.5 8.5 0 1 1 12 20.5 8.5 8.5 0 0 1 12 3.5Z"),
    tree:
      F("M3.5 9H20.5V18.5H3.5Z") +
      F("M3.5 5.5H9.5L11.5 7.5H20.5V9H3.5Z", 0.6) +
      L("M3.5 5.5H9.5L11.5 7.5H20.5V18.5H3.5ZM3.5 9H20.5"),
    study:
      F("M3 16.5C8 16.5 9 8 21 8V13C10 13 9 20 3 20Z") +
      L("M3 16.5C8 16.5 9 8 21 8V13C10 13 9 20 3 20ZM16 2.5V6.5M14.3 5 16 6.7 17.7 5"),
    supports: F("M12 5 18 15H6Z") + F("M4 17.5H20V20H4Z", 0.6) + L("M12 5 18 15H6ZM4 17.5H20"),
    loads:
      F("M4 15H20V20H4Z") +
      L("M4 15H20V20H4ZM8 3.5V12M6 10 8 12 10 10M16 3.5V12M14 10 16 12 18 10"),
    material:
      F("M12 3.5A8.5 8.5 0 1 1 12 20.5 8.5 8.5 0 0 1 12 3.5Z") +
      F("M12 3.5A8.5 8.5 0 0 1 12 20.5C15.5 16 15.5 8 12 3.5Z", 0.7) +
      L("M12 3.5A8.5 8.5 0 1 1 12 20.5 8.5 8.5 0 0 1 12 3.5Z"),
    results:
      F("M4 5H9V19H4Z", 0.85) +
      F("M9 5H14.5V19H9Z", 0.45) +
      F("M14.5 5H20V19H14.5Z", 0.15) +
      L("M4 5H20V19H4Z"),
    solve: F("M12 4A8 8 0 1 1 4 12 8 8 0 0 1 12 4Z") + L("M19.5 9A8 8 0 1 0 20 12.5M20 4.5V9H15.5"),
    animation:
      F("M12 3.5A8.5 8.5 0 1 1 12 20.5 8.5 8.5 0 0 1 12 3.5Z", 0.4) +
      F("M10 8 16 12 10 16Z", 1) +
      L("M12 3.5A8.5 8.5 0 1 1 12 20.5 8.5 8.5 0 0 1 12 3.5Z"),
    job: F("M5 4H19V20H5Z") + F("M5 4H19V7.5H5Z", 0.7) + L("M5 4H19V20H5ZM8 11H16M8 14H16M8 17H13"),
    tools:
      F("M9 3.5H15V10H9Z", 0.75) +
      F("M10 10H14V17L12 20.5 10 17Z") +
      L("M9 3.5H15V10H9ZM10 10H14V17L12 20.5 10 17ZM10 13.5 14 11.5M10 17 14 15"),
    toolpaths:
      F("M3.5 5H20.5V19H3.5Z") + L("M3.5 5H20.5V19H3.5ZM6.5 8H17.5V11H6.5V14H17.5V16.5H11"),
    rapids: L("M3.5 17.5 9 8M9 8 15 17.5M15 17.5 20.5 8") + F("M7.5 6.5H10.5V9.5H7.5Z", 0.8),
    parts:
      F("M7 6.5H17V17.5H7Z") +
      F("M9.5 9H14.5V15H9.5Z", 0.7) +
      L("M7 6.5H17V17.5H7ZM4 9H7M4 12H7M4 15H7M17 9H20M17 12H20M17 15H20"),
    nets:
      F(
        "M3.5 6A2.5 2.5 0 1 1 8.5 6 2.5 2.5 0 0 1 3.5 6ZM15.5 18A2.5 2.5 0 1 1 20.5 18 2.5 2.5 0 0 1 15.5 18Z",
        0.6,
      ) +
      L(
        "M3.5 6A2.5 2.5 0 1 1 8.5 6 2.5 2.5 0 0 1 3.5 6ZM15.5 18A2.5 2.5 0 1 1 20.5 18 2.5 2.5 0 0 1 15.5 18ZM8.5 6H12V18H15.5",
      ),
    layers:
      F("M12 4 20.5 8.5 12 13 3.5 8.5Z", 0.7) +
      F("M3.5 12.5 12 17 20.5 12.5 20.5 15.5 12 20 3.5 15.5Z") +
      L("M12 4 20.5 8.5 12 13 3.5 8.5ZM3.5 12 12 16.5 20.5 12M3.5 15.5 12 20 20.5 15.5"),
    joints:
      F("M3.5 9.5H11V14.5H3.5Z") +
      F("M14 9A3 3 0 1 1 14 15 3 3 0 0 1 14 9Z", 0.75) +
      L("M3.5 9.5H11V14.5H3.5ZM14 9A3 3 0 1 1 14 15 3 3 0 0 1 14 9ZM17 12H20.5"),
    params:
      F("M9 5A2 2 0 1 1 9 9 2 2 0 0 1 9 5ZM15 15A2 2 0 1 1 15 19 2 2 0 0 1 15 15Z", 0.75) +
      L(
        "M4 7H7M11 7H20M4 17H13M17 17H20M9 5A2 2 0 1 1 9 9 2 2 0 0 1 9 5ZM15 15A2 2 0 1 1 15 19 2 2 0 0 1 15 15Z",
      ),
    more: L("M9 6H20M9 12H20M9 18H20M4.5 6H5M4.5 12H5M4.5 18H5"),
    zoomIn: L(
      "M10.5 4A6.5 6.5 0 1 1 10.5 17 6.5 6.5 0 0 1 10.5 4ZM15.3 15.3 20 20M7.5 10.5H13.5M10.5 7.5V13.5",
    ),
    zoomOut: L("M10.5 4A6.5 6.5 0 1 1 10.5 17 6.5 6.5 0 0 1 10.5 4ZM15.3 15.3 20 20M7.5 10.5H13.5"),
    fit: L("M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15M9 9H15V15H9Z"),
    chevron: L("M7 10 12 15 17 10"),
  };
  const mask = (name) =>
    `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${icons[name] ?? icons.more}</svg>`)}")`;

  const make = (tag, props = {}, ...children) => {
    const element = Object.assign(document.createElement(tag), props);
    element.append(...children);
    return element;
  };
  const icon = (name) => {
    const element = make("i", { className: "studio-icon" });
    element.style.setProperty("--icon", mask(name));
    return element;
  };
  const find = (selector) => document.querySelector(selector);
  const tabButtons = () => [...document.querySelectorAll("[data-flat-panel-tab]")];
  const tell = (message) => window.parent.postMessage(message, "*");

  const modes = make("nav", { id: "studio-modes", ariaLabel: "Workspace" });
  const ribbon = make("div", { id: "studio-ribbon", role: "group", ariaLabel: "Common tools" });
  const viewBar = make("div", { id: "studio-view-bar", role: "group", ariaLabel: "View" });
  let hasPart = false;

  const kindNow = () => {
    const tabs = tabButtons().map((tab) => tab.dataset.flatPanelTab);
    if (tabs.includes("study")) return "Strength";
    if (tabs.includes("job")) return "Machining";
    return kinds[extension] ?? "Mesh";
  };

  let drawnModes = "";
  function drawModes() {
    const kind = kindNow();
    const key = `${kind}:${hasPart}`;
    if (key === drawnModes) return;
    drawnModes = key;
    const button = ([id, label]) => {
      const element = make("button", {
        type: "button",
        className: "studio-pill",
        textContent: label,
        // The open file is this mode, so only the others need its part.
        disabled: !hasPart && id !== kind,
        title: hasPart || id === kind ? "" : "This file isn’t linked to a part here",
        onclick: () => {
          if (id !== kind) tell({ studioViewerMode: id });
        },
      });
      element.setAttribute("aria-pressed", String(id === kind));
      return element;
    };
    const main = mainModes.some(([id]) => id === kind);
    const summary = make(
      "summary",
      { className: "studio-pill", ariaLabel: "More workspaces" },
      main ? "More" : kind,
      icon("chevron"),
    );
    if (!main) summary.dataset.active = "";
    const more = make(
      "details",
      {},
      summary,
      make("div", { className: "studio-menu" }, ...moreModes.map(button)),
    );
    more.addEventListener("focusout", (event) => {
      if (!more.contains(event.relatedTarget)) more.open = false;
    });
    modes.replaceChildren(...mainModes.map(button), more);
  }

  const panel = () => find("[data-panel-overlay]");
  const panelToggle = () => find('[data-cad-toolbar="tools"] button[data-studio-icon="tree"]');
  function openPanel(tab) {
    if (!panel()?.hasAttribute("data-open")) panelToggle()?.click();
    delete document.documentElement.dataset.studioTreeFolded;
    if (tab) find(`[data-flat-panel-tab="${tab}"]`)?.click();
  }
  /** Brings one part of the panel into view, open, and marks it for a moment. */
  function show(tab, selector) {
    openPanel(tab);
    requestAnimationFrame(() => {
      const row = find(selector);
      if (!row) return;
      row.querySelector('button[aria-expanded="false"]')?.click();
      row.scrollIntoView({ block: "nearest" });
      row.dataset.studioShown = "";
      setTimeout(() => delete row.dataset.studioShown, 1200);
    });
  }
  function ask(text) {
    const note = find("[data-quick-edit-note]");
    if (!note) return;
    note.focus();
    getSelection()?.selectAllChildren(note);
    document.execCommand("insertText", false, text);
  }

  const tabNames = {
    study: ["Study", "study"],
    animation: ["Animate", "animation"],
    job: ["Job", "job"],
    parts: ["Parts", "parts"],
    nets: ["Nets", "nets"],
    layers: ["Layers", "layers"],
    joints: ["Joints", "joints"],
    links: ["Links", "tree"],
    params: ["Params", "params"],
    parameters: ["Params", "params"],
  };
  const setup = {
    study: [
      ["Supports", "supports", () => show("study", '[data-study-row="fixed"]')],
      ["Loads", "loads", () => show("study", '[data-study-row="loads"]')],
      ["Material", "material", () => show("study", '[data-study-row="material"]')],
      [
        "Solve",
        "solve",
        () => ask("Run this strength check again."),
        "Ask for this check to run again",
      ],
      ["Results", "results", () => show("study", '[data-study-row="result"]')],
    ],
    job: [
      ["Tools", "tools", () => show("job", "[data-cam-tools]")],
      [
        "Toolpaths",
        "toolpaths",
        () => find('[data-cam-gate="toolpaths"] button')?.click(),
        "Show or hide the toolpaths",
        '[data-cam-gate="toolpaths"] button',
      ],
      [
        "Rapids",
        "rapids",
        () => find('[data-cam-gate="rapids"] button')?.click(),
        "Show or hide the rapid moves",
        '[data-cam-gate="rapids"] button',
      ],
      [
        "Recalculate",
        "solve",
        () => ask("Work out this machining job again."),
        "Ask for this job to be worked out again",
      ],
    ],
  };
  const tool = ([label, artwork, run, title], attributes = {}) => {
    const button = make(
      "button",
      { type: "button", className: "studio-tool", title: title ?? "", onclick: run },
      icon(artwork),
      make("span", { textContent: label }),
    );
    for (const [name, value] of Object.entries(attributes)) button.setAttribute(name, value);
    return button;
  };

  let drawnTools = "";
  function drawTools() {
    const tabs = tabButtons();
    const key = tabs.map((tab) => tab.dataset.flatPanelTab).join();
    if (key !== drawnTools || !ribbon.isConnected) {
      drawnTools = key;
      ribbon.replaceChildren(
        ...tabs.flatMap((tab) => {
          const id = tab.dataset.flatPanelTab;
          const [label, artwork] = tabNames[id] ?? [
            (tab.querySelector("[data-flat-panel-tab-name]") ?? tab).textContent.trim(),
            "tree",
          ];
          const own = tool([label, artwork, () => openPanel(id)], { "data-tab": id });
          return [
            own,
            ...(setup[id] ?? []).map((entry) =>
              tool(entry, entry[4] ? { "data-gate": entry[4] } : {}),
            ),
          ];
        }),
      );
    }
    for (const button of ribbon.querySelectorAll("[data-tab]"))
      button.setAttribute(
        "aria-pressed",
        String(find(`[data-flat-panel-tab="${button.dataset.tab}"]`)?.ariaSelected === "true"),
      );
    for (const button of ribbon.querySelectorAll("[data-gate]"))
      button.setAttribute(
        "aria-pressed",
        String(find(button.dataset.gate)?.ariaPressed === "false"),
      );
  }

  // The viewer's own strip: its buttons named and drawn as ribbon tools.
  const stripIcons = [
    [/^Select/, "select"],
    [/^Draw|^Pencil|^Shapes/, "draw"],
    [/^Measure/, "measure"],
    [/^(Hide|Show) (the )?(panel|sidebar)/, "tree", "Tree"],
    [/^Display/, "display"],
    [/^Preview/, "preview"],
    [/^More/, "more", "More"],
  ];
  function nameStrip() {
    for (const button of document.querySelectorAll(
      '[data-cad-toolbar="tools"] [aria-label="Interaction tools"] button',
    )) {
      const label = button.getAttribute("aria-label") ?? "";
      if (button.dataset.studioFrom === label) continue;
      button.dataset.studioFrom = label;
      const known = stripIcons.find(([pattern]) => pattern.test(label));
      if (!known) continue;
      button.dataset.studioIcon = known[1];
      button.dataset.studioLabel = known[2] ?? label;
      button.style.setProperty("--icon", mask(known[1]));
    }
  }

  function nameHead() {
    const head = find('[data-panel-overlay="docked"] [data-panel-head]');
    if (!head || head.querySelector("#studio-fold")) return;
    const fold = make(
      "button",
      {
        id: "studio-fold",
        type: "button",
        ariaLabel: "Fold the Browser",
        onclick: () => {
          const root = document.documentElement;
          if ("studioTreeFolded" in root.dataset) delete root.dataset.studioTreeFolded;
          else root.dataset.studioTreeFolded = "";
        },
      },
      icon("chevron"),
    );
    head.append(fold);
  }

  const press =
    (key, code, shiftKey = false) =>
    () => {
      const target = find('[data-slot="cad-file-view"]') ?? document.body;
      target.focus({ preventScroll: true });
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key, code, shiftKey, bubbles: true, cancelable: true }),
      );
    };
  for (const [label, artwork, run] of [
    ["Zoom in", "zoomIn", press("=", "Equal")],
    ["Zoom out", "zoomOut", press("-", "Minus")],
    ["Fit the view", "fit", press("!", "Digit1", true)],
  ])
    viewBar.append(
      make(
        "button",
        { type: "button", ariaLabel: label, title: label, onclick: run },
        icon(artwork),
      ),
    );

  const root = document.documentElement;
  function place() {
    const end = (bar) => {
      const last = bar.lastElementChild;
      return last ? last.offsetLeft + last.offsetWidth : 0;
    };
    root.style.setProperty("--studio-own-tools", `${end(ribbon)}px`);
    const column = find("[data-view-column]");
    const pill = find("[data-zoom-pill]");
    const extra = (column?.offsetWidth ?? 0) + (pill?.offsetWidth ?? 0);
    root.style.setProperty(
      "--studio-view-width",
      `${end(viewBar) + 6 + extra + (extra ? 6 : 0)}px`,
    );
    root.style.setProperty("--studio-zoom-width", `${pill?.offsetWidth ?? 0}px`);
  }
  let queued = false;
  function update() {
    queued = false;
    const view = find('[data-slot="cad-file-view"]');
    if (!view) return;
    for (const element of [modes, ribbon]) if (!element.isConnected) document.body.append(element);
    // Under the viewer's own buttons, which sit on it.
    const canvas = find("[data-cad-canvas]") ?? view;
    if (viewBar.parentElement !== canvas) canvas.append(viewBar);
    // Preview puts the tools away.
    root.toggleAttribute("data-studio-picture", find("[data-view-top-layer]")?.hidden === true);
    nameStrip();
    nameHead();
    drawModes();
    drawTools();
    place();
  }
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  };
  // SolidCraft keeps its layout and an open Browser down to the narrowest panel. The viewer takes a
  // phone's layout under 600px (`file-viewer/responsive.js`) and starts its panel shut under 872px
  // (`file-viewer/panelToggles.js`), so each is told that width there. A panel the person shut
  // stays shut.
  function keepLayout() {
    for (const [selector, least] of [
      ["[data-viewer-layout]", 600],
      ['[data-slot="cad-file-view"]', 872],
    ]) {
      const element = find(selector);
      if (!element || Object.hasOwn(element, "getBoundingClientRect")) continue;
      element.getBoundingClientRect = () => {
        const box = Element.prototype.getBoundingClientRect.call(element);
        return box.width >= 480 && box.width < least
          ? new DOMRect(box.x, box.y, least, box.height)
          : box;
      };
    }
  }
  new MutationObserver(() => {
    keepLayout();
    queue();
  }).observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["aria-selected", "aria-pressed", "hidden", "data-open", "aria-label"],
  });
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    const bar = event.data?.studioViewerBar;
    if (!bar) return;
    for (const side of ["start", "end", "height"])
      if (Number.isFinite(bar[side])) root.style.setProperty(`--bar-${side}`, `${bar[side]}px`);
    for (const name of ["ink", "raised"])
      if (/^[#\w(),.%\s/-]+$/.test(bar[name] ?? ""))
        root.style.setProperty(`--studio-${name}`, bar[name]);
    hasPart = bar.hasPart === true;
    queue();
  });
  document.addEventListener("DOMContentLoaded", () => {
    tell({ studioViewerChrome: true });
    queue();
  });
})();
