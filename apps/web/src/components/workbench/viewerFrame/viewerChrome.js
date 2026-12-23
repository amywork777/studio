// Runs inside the text-to-cad viewer's page (`viewerFrame.ts` puts it there): gives the page the
// rows SolidCraft's has (`script-editor/src/WorkspaceBar.tsx`, `CompactTools.tsx`). The viewer's own
// strip stays on the page, unseen; these press its buttons.
(() => {
  const frame = window.studioFrame;
  const { root, make, icon, find, tell, browser, tool, stripButton, openMenu } = frame;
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

  const modes = make("nav", { id: "studio-modes", ariaLabel: "Workspace" });
  const ribbon = make("div", { id: "studio-ribbon", role: "group", ariaLabel: "Common tools" });
  let hasPart = false;
  let canRun = false;

  const tabIds = () => browser.tabs().map((tab) => tab.dataset.flatPanelTab);
  const kindNow = () => {
    const tabs = tabIds();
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
        onclick: () => {
          if (id !== kind) tell({ studioViewerMode: id });
        },
      });
      element.setAttribute("aria-pressed", String(id === kind));
      return element;
    };
    const main = mainModes.find(([id]) => id === kind);
    // A file with no part here has no other mode to go to, so it shows only its own.
    if (!hasPart) return modes.replaceChildren(button(main ?? [kind, kind]));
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

  function ask(text) {
    const note = find("[data-quick-edit-note]");
    if (!note) return;
    note.focus();
    getSelection()?.selectAllChildren(note);
    document.execCommand("insertText", false, text);
  }
  /** Runs the check again here, or leaves the request in the change box where it can't. */
  const again = {
    study: "Run this strength check again.",
    job: "Work out this machining job again.",
  };
  const runAgain = (kind) => () => (canRun ? tell({ studioViewerRun: kind }) : ask(again[kind]));

  const tabNames = {
    study: ["Study", "study"],
    animation: ["Animate", "play"],
    job: ["Job", "job"],
    parts: ["Parts", "parts"],
    nets: ["Nets", "nets"],
    layers: ["Layers", "layers"],
    joints: ["Joints", "joints"],
    links: ["Links", "links"],
    params: ["Params", "params"],
    parameters: ["Params", "params"],
    position: ["Position", "position"],
  };
  const gate = (name) => `[data-cam-gate="${name}"] button`;
  /** Every tool this file has, the ones used most first: `[label, icon, run, more]`. */
  function toolList() {
    const tabs = tabIds();
    const at = (tab, row) => () => browser.show(tab, row);
    const tab = (id) => {
      const own = find(`[data-flat-panel-tab="${id}"]`);
      const named = (own?.querySelector("[data-flat-panel-tab-name]") ?? own)?.textContent.trim();
      const [label, artwork] =
        tabNames[id] ?? (named === "Links" ? tabNames.links : [named ?? id, "file"]);
      return [label, artwork, () => browser.open(id)];
    };
    const list = [];
    if (tabs.includes("study"))
      list.push(
        ["Supports", "supports", at("study", '[data-study-row="fixed"]')],
        ["Loads", "loads", at("study", '[data-study-row="loads"]')],
        ["Material", "material", at("study", '[data-study-row="material"]')],
        ["Solve", "solve", runAgain("study")],
        ["Results", "results", at("study", '[data-study-row="result"]')],
      );
    if (tabs.includes("job"))
      list.push(
        ["Job", "job", () => browser.open("job")],
        ["Tools", "tools", at("job", "[data-cam-tools]")],
        [
          "Toolpaths",
          "toolpaths",
          () => find(gate("toolpaths"))?.click(),
          { gate: gate("toolpaths") },
        ],
        ["Rapids", "rapids", () => find(gate("rapids"))?.click(), { gate: gate("rapids") }],
        ["Recalculate", "again", runAgain("job")],
      );
    const others = tabs.filter((id) => id !== "job").map(tab);
    if (!list.length) list.push(...others);
    if (browser.paper) list.push(["Pages", "pages", () => browser.open()]);
    if (find('[data-flat-panel-heading][id$="-layers"]') && !tabs.length)
      list.push(["Layers", "layers", () => browser.open()]);
    if (tool("measure"))
      list.push(["Measure", "measure", () => tool("measure")?.onSelect(), { tool: "measure" }]);
    const strip = (label, artwork, pattern) => {
      if (stripButton(pattern)) list.push([label, artwork, () => stripButton(pattern)?.click()]);
    };
    strip("Preview", "preview", /^Preview/);
    if (tool("select")) list.push(["Select", "select", select, { tool: "select" }]);
    strip("Display", "display", /^Display/);
    const named = new Set(list.map(([label]) => label));
    list.push(...others.filter(([label]) => !named.has(label)));
    return list;
  }

  /** Select, and what a click picks where the viewer's own Select offers that. */
  function select(event) {
    const filter = frame.filter();
    tool("select")?.onSelect();
    const anchor = event?.currentTarget;
    if (!filter || !anchor?.matches(".studio-tool")) return;
    const all = [...filter.kinds, ...(filter.extras ?? [])];
    const order = filter.order ?? all.map(({ id }) => id);
    openMenu(
      anchor,
      [
        { heading: "What a click picks" },
        ...all.map(({ id, label }) => ({
          label,
          mark: "check",
          on: filter.value.includes(id),
          run: () =>
            filter.onChange(
              order.filter((each) =>
                each === id ? !filter.value.includes(id) : filter.value.includes(each),
              ),
            ),
        })),
      ],
      { width: 204, label: "Selection" },
    );
  }

  const button = ([label, artwork, run, more = {}], className) => {
    const element = make(
      "button",
      { type: "button", className, onclick: run },
      icon(artwork),
      make("span", { textContent: label }),
    );
    if (more.gate) element.dataset.gate = more.gate;
    if (more.tool === "measure") element.dataset.held = more.tool;
    return element;
  };
  let drawnTools = "";
  function drawTools() {
    const list = toolList();
    const key = list.map(([label]) => label).join();
    if (key !== drawnTools) {
      drawnTools = key;
      const summary = make(
        "summary",
        { className: "studio-tool", ariaLabel: "More tools" },
        icon("more"),
        make("span", { textContent: "More" }),
      );
      const more = make(
        "details",
        {},
        summary,
        make(
          "div",
          { className: "studio-tool-menu" },
          ...list.slice(5).map((each) => button(each, "")),
          button(["Search all tools", "zoom", () => frame.search.open()], ""),
        ),
      );
      more.addEventListener("click", (event) => {
        if (event.target.closest(".studio-tool-menu button")) more.open = false;
      });
      more.addEventListener("focusout", (event) => {
        if (!more.contains(event.relatedTarget)) more.open = false;
      });
      ribbon.replaceChildren(
        ...list.slice(0, 5).map((each) => button(each, "studio-tool")),
        button(["Tree", "tree", browser.toggle], "studio-tool"),
        more,
      );
    }
    for (const each of ribbon.querySelectorAll("[data-gate]"))
      each.ariaPressed = String(find(each.dataset.gate)?.ariaPressed === "false");
    for (const each of ribbon.querySelectorAll("[data-held]"))
      each.ariaPressed = String(tool(each.dataset.held)?.active === true);
  }
  frame.commands = () => [
    ...toolList().map(([label, artwork, run]) => ({
      label,
      icon: artwork,
      path: `${kindNow() === "drawing" ? "Drawing" : kindNow()} › Tools`,
      run,
    })),
    ...(tool("draw")
      ? [{ label: "Draw", icon: "draw", path: "Change box › Markup", run: draw }]
      : []),
    ...browser.commands(),
    ...frame.viewControls.commands(),
  ];

  // Draw is in the change box, where SolidCraft has it.
  function draw() {
    const each = tool("draw");
    (each?.active ? tool("select") : each)?.onSelect();
  }
  const pen = make(
    "button",
    {
      id: "studio-draw",
      type: "button",
      ariaLabel: "Draw on the model",
      title: "Draw on the model",
      onclick: draw,
    },
    make("i", { className: "studio-pen" }),
  );
  function placeDraw() {
    const actions = find("[data-quick-edit-actions]");
    if (!actions || !tool("draw")) return pen.remove();
    if (pen.parentElement !== actions) actions.append(pen);
    pen.ariaPressed = String(tool("draw").active === true);
  }

  // A check run from here: SolidCraft's busy line over the model and its message over the change box.
  const notice = make("div", { id: "studio-notice", role: "status" });
  const line = make("div", { id: "studio-busy" });
  function drawRun({ running, text, failed }) {
    line.hidden = !running;
    notice.hidden = !text;
    notice.toggleAttribute("data-failed", failed === true);
    notice.replaceChildren(
      text ?? "",
      ...(text
        ? [
            make("button", {
              type: "button",
              textContent: running ? "Stop" : "Close",
              onclick: () =>
                running ? tell({ studioViewerRun: "stop" }) : drawRun({ running: false }),
            }),
          ]
        : []),
    );
    for (const element of [line, notice]) if (!element.isConnected) document.body.append(element);
  }

  let queued = false;
  function update() {
    queued = false;
    if (!frame.view()) return;
    for (const element of [modes, ribbon]) if (!element.isConnected) document.body.append(element);
    // Preview puts the tools away.
    root.toggleAttribute("data-studio-picture", find("[data-view-top-layer]")?.hidden === true);
    drawModes();
    drawTools();
    browser.update();
    frame.viewControls.update();
    frame.search.update();
    placeDraw();
    root.toggleAttribute("data-studio-tree", browser.isOpen());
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
        return box.width > 0 && box.width < least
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
    attributeFilter: [
      "aria-selected",
      "aria-pressed",
      "hidden",
      "data-open",
      "aria-label",
      "data-studio-folder-shut",
      "data-studio-file-shut",
    ],
  });
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    const run = event.data?.studioViewerRunning;
    if (run) drawRun(run);
    // Its inputs aren't in the project, so the request goes to the chat for the person to send.
    if (run?.ask in again) ask(again[run.ask]);
    const bar = event.data?.studioViewerBar;
    if (!bar) return;
    for (const side of ["start", "end", "height"])
      if (Number.isFinite(bar[side])) root.style.setProperty(`--bar-${side}`, `${bar[side]}px`);
    for (const name of ["ink", "raised"])
      if (/^[#\w(),.%\s/-]+$/.test(bar[name] ?? ""))
        root.style.setProperty(`--studio-${name}`, bar[name]);
    if (bar.look === "light" || bar.look === "dark") root.dataset.studioLook = bar.look;
    drawFolder();
    hasPart = bar.hasPart === true;
    canRun = bar.canRun === true;
    if (extension === "glb" && typeof bar.part === "string") browser.rename(bar.part);
    queue();
  });
  // The folder beside the viewer's own rows is a picture, so it takes its colours here.
  function drawFolder() {
    const art = icon("tree").firstElementChild;
    const probe = make("i", { className: "studio-icon" }, art);
    document.body?.append(probe);
    for (const path of art.children) {
      const { fill, stroke } = getComputedStyle(path);
      path.setAttribute("fill", fill);
      path.setAttribute("stroke", stroke);
    }
    probe.remove();
    root.style.setProperty(
      "--studio-folder",
      asMask(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${art.innerHTML}</svg>`),
    );
  }
  const lucide = (paths) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  const asMask = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  for (const [name, svg] of [
    // The change box's own pen (`ChangeBar.tsx`, lucide's PenLine).
    [
      "pen",
      lucide(
        '<path d="M13 21h8"/><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
      ),
    ],
    ["check", lucide('<path d="M20 6 9 17l-5-5" stroke-width="3"/>')],
    [
      "chevron",
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" color="#000">${frame.art.chevron}</svg>`,
    ],
  ])
    root.style.setProperty(`--studio-${name}`, asMask(svg));

  document.addEventListener("DOMContentLoaded", () => {
    tell({ studioViewerChrome: true });
    queue();
  });
})();
