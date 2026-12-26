// The Browser every view has, SolidCraft's: its heading and menu, the open file at the top of the
// tree, and one folder for each part of the viewer's panel. A PDF has no panel, so its pages get one.
(() => {
  const frame = window.studioFrame;
  const { root, make, icon, find } = frame;
  const file = document.currentScript?.dataset.file ?? "";
  let name = file
    .split(/[\\/]/)
    .at(-1)
    .replace(/\.[^.]+$/, "");
  const paper = /\.pdf$/i.test(file);
  // The viewer's rows are 28px and it places a long list's by that; SolidCraft's are 26.
  const theirs = 28;
  const ours = 26;

  const panel = () => find("[data-panel-overlay]");
  const isOpen = () => panel()?.hasAttribute("data-open") === true;
  const tabs = () => [...document.querySelectorAll("[data-flat-panel-tab]")];
  const toggle = () => {
    if (paper) return void panel()?.toggleAttribute("data-open");
    frame.stripButton(/^(Hide|Show) (the )?(panel|sidebar)/)?.click();
  };
  const set = (flag, on) => {
    if (on) root.dataset[flag] = "";
    else delete root.dataset[flag];
  };
  const flip = (flag) => set(flag, !(flag in root.dataset));

  function open(tab) {
    if (!isOpen()) toggle();
    for (const flag of ["studioFolded", "studioFileShut", "studioFolderShut"]) set(flag, false);
    if (tab) find(`[data-flat-panel-tab="${tab}"]`)?.click();
  }

  /** Brings one part of the panel into view, open, and marks it for a moment. */
  function show(tab, selector) {
    open(tab);
    requestAnimationFrame(() => {
      const row = find(selector);
      if (!row) return;
      row.querySelector('button[aria-expanded="false"]')?.click();
      row.scrollIntoView({ block: "nearest" });
      row.dataset.studioShown = "";
      setTimeout(() => delete row.dataset.studioShown, 1200);
    });
  }

  /** Opens or shuts every row, a level at a time: a row's own rows only exist once it is open. */
  function expandAll(on, levels = 6) {
    for (const flag of ["studioFolded", "studioFileShut", "studioFolderShut"]) set(flag, false);
    const rows = [
      ...(panel()?.querySelectorAll(`[data-tree-row] button[aria-expanded="${!on}"]`) ?? []),
    ];
    for (const row of rows) row.click();
    if (on && rows.length && levels) requestAnimationFrame(() => expandAll(on, levels - 1));
  }

  const docks = [
    ["left", "Left", "panel_dock_left"],
    ["right", "Right", "panel_dock_right"],
    ["floating", "Floating", "panel_float"],
  ];
  const dock = () => root.dataset.studioDock ?? "left";
  function moveTo(place) {
    if (place === "left") delete root.dataset.studioDock;
    else root.dataset.studioDock = place;
    if (place === "floating" && !root.style.getPropertyValue("--studio-float-x")) {
      root.style.setProperty("--studio-float-x", "24px");
      root.style.setProperty("--studio-float-y", "24px");
    }
  }
  const menuRows = () => [
    {
      label: "Focus panel",
      icon: "fit",
      run: () => {
        open();
        panel()?.querySelector("#studio-file")?.focus();
      },
    },
    {
      label: "studioFolded" in root.dataset ? "Expand panel" : "Collapse panel",
      icon: "chevron",
      run: () => flip("studioFolded"),
    },
    null,
    ...docks
      .filter(([place]) => place !== dock())
      .map(([place, label, artwork]) => ({ label, icon: artwork, run: () => moveTo(place) })),
    null,
    { label: "Close panel", icon: "close", run: toggle },
    null,
    { heading: "View" },
    { label: "Expand All", icon: "expand_all", run: () => expandAll(true) },
    { label: "Collapse All", icon: "collapse_all", run: () => expandAll(false) },
  ];

  function drag(event) {
    const aside = panel();
    if (event.button !== 0 || !aside) return;
    const grip = event.currentTarget;
    const box = aside.getBoundingClientRect();
    const area = frame.view().getBoundingClientRect();
    const start = { x: event.clientX, y: event.clientY };
    grip.setPointerCapture(event.pointerId);
    grip.onpointermove = (move) => {
      const [x, y] = [move.clientX - start.x, move.clientY - start.y];
      if (dock() !== "floating" && Math.hypot(x, y) < 6) return;
      if (dock() !== "floating") moveTo("floating");
      const within = (value, most) => `${Math.max(0, Math.min(value, most))}px`;
      root.style.setProperty(
        "--studio-float-x",
        within(box.left - area.left + x, area.width - box.width),
      );
      root.style.setProperty("--studio-float-y", within(box.top - area.top + y, area.height - 32));
    };
    grip.onpointerup = grip.onpointercancel = () => {
      grip.onpointermove = null;
    };
  }

  // Where the viewer's panel has no search of its own: shows the rows that have the words.
  function searchRows(head) {
    const input = make("input", { type: "text", placeholder: "Search the Browser" });
    const rows = () =>
      panel().querySelectorAll("[data-tree-row], [data-study-row], [data-cam-tools] li");
    const close = () => {
      for (const row of rows()) delete row.dataset.studioMissed;
      field.remove();
    };
    const field = make(
      "div",
      { id: "studio-find" },
      icon("zoom"),
      input,
      make(
        "button",
        { type: "button", ariaLabel: "Close the search", onclick: close },
        icon("close"),
      ),
    );
    input.oninput = () => {
      const words = input.value.trim().toLowerCase();
      for (const row of rows()) {
        if (row.textContent.toLowerCase().includes(words)) delete row.dataset.studioMissed;
        else row.dataset.studioMissed = "";
      }
    };
    input.onkeydown = (event) => {
      event.stopPropagation();
      if (event.key === "Escape") close();
    };
    head.append(field);
    input.focus();
  }

  /** A PDF's sheets and how the viewer has them placed, from the state of its picture. */
  function pages() {
    const canvas = find("canvas[data-picture-tool]");
    const key = canvas && Object.keys(canvas).find((each) => each.startsWith("__reactFiber"));
    let fiber = key && canvas[key];
    let sheets = [];
    let place;
    let fit = 0;
    for (let steps = 0; fiber && steps < 16; steps += 1) {
      for (let hook = fiber.memoizedState; hook?.next !== undefined; hook = hook.next) {
        const state = hook.memoizedState;
        if (state === null || typeof state !== "object") continue;
        const found = state.picture?.sheets ?? state.sheets ?? state[0]?.sheets;
        if (Array.isArray(found)) sheets = found;
        if (typeof state.current?.scale === "number" && "offsetY" in state.current) {
          place = state.current;
          fit = hook.next?.memoizedState?.current;
        }
      }
      fiber = fiber.return;
    }
    return { canvas, sheets, place, fit };
  }

  function drawPages() {
    if (!paper) return;
    let aside = find("#studio-pages");
    if (!aside) {
      aside = make("aside", { id: "studio-pages", ariaLabel: "Browser" });
      aside.dataset.panelOverlay = "docked";
      aside.dataset.open = "";
      const head = make("div");
      head.dataset.panelHead = "";
      const list = make("div");
      list.dataset.panelScroller = "";
      aside.append(head, list);
    }
    const view = frame.view();
    if (aside.parentElement !== view) view.append(aside);
    const { sheets, canvas } = pages();
    const list = aside.querySelector("[data-panel-scroller]");
    if (list.childElementCount === sheets.length) return;
    list.replaceChildren(
      ...sheets.map((_, at) =>
        row(2, "page", `Page ${at + 1}`, () => {
          const now = pages();
          const sheet = now.sheets[at];
          if (!now.place || !sheet) return;
          const wanted = 16 - sheet.top * now.place.scale;
          const box = canvas.getBoundingClientRect();
          canvas.dispatchEvent(
            new WheelEvent("wheel", {
              deltaY: now.place.offsetY - wanted,
              clientX: box.left + box.width / 2,
              clientY: box.top + box.height / 2,
              bubbles: true,
              cancelable: true,
            }),
          );
        }),
      ),
    );
  }

  /** One of SolidCraft's tree rows: its arrow, its icon and its name. */
  function row(level, artwork, label, run, shut) {
    const element = make("button", { type: "button", className: "studio-row", onclick: run });
    element.dataset.level = level;
    if (shut !== undefined) {
      element.ariaExpanded = String(!shut);
      element.append(icon(shut ? "chevron_right" : "chevron"));
    }
    if (level === 0) element.append(make("b"));
    element.append(icon(artwork), make("span", { textContent: label }));
    return element;
  }

  let drawn = "";
  function drawTree(aside) {
    const own = tabs();
    const heading = aside.querySelector("[data-flat-panel-heading]")?.textContent.trim();
    const folders = own.length
      ? own.map((tab) => ({
          id: tab.dataset.flatPanelTab,
          label: (tab.querySelector("[data-flat-panel-tab-name]") ?? tab).textContent.trim(),
          on: tab.ariaSelected === "true",
        }))
      : [{ label: paper ? "Pages" : (heading ?? "Model"), on: true }];
    const fileShut = "studioFileShut" in root.dataset;
    const folderShut = "studioFolderShut" in root.dataset;
    const key = JSON.stringify([name, folders, fileShut, folderShut]);
    let top = aside.querySelector("#studio-tree-top");
    if (key === drawn && top) return;
    drawn = key;
    if (!top) {
      top = make("div", { id: "studio-tree-top" });
      aside.querySelector("[data-panel-head]").after(top);
      aside.append(make("div", { id: "studio-tree-end" }));
    }
    const end = aside.querySelector("#studio-tree-end");
    const own0 = row(0, "file", name, () => flip("studioFileShut"), fileShut);
    own0.id = "studio-file";
    const rows = folders.map(({ id, label, on }) =>
      row(
        1,
        "folder",
        label,
        () => (on ? flip("studioFolderShut") : open(id)),
        on ? folderShut : true,
      ),
    );
    const at = folders.findIndex((each) => each.on) + 1 || rows.length;
    top.replaceChildren(own0, ...(fileShut ? [] : rows.slice(0, at)));
    end.replaceChildren(...(fileShut ? [] : rows.slice(at)));
  }

  function drawHead(aside) {
    const head = aside.querySelector("[data-panel-head]");
    if (!head || head.querySelector("#studio-grip")) return;
    const button = (id, label, artwork, run) =>
      make(
        "button",
        { id, type: "button", ariaLabel: label, title: label, onclick: run },
        icon(artwork),
      );
    const grip = make("i", { id: "studio-grip", title: "Drag to move the Browser" });
    grip.onpointerdown = drag;
    const dots = button("studio-dots", "Browser menu", "dots", (event) => {
      const box = panel().getBoundingClientRect();
      frame.openMenu(event.currentTarget, menuRows(), {
        left: box.left + 192,
        width: 260,
        label: "Browser menu",
      });
    });
    const search = button("studio-seek", "Search the Browser", "zoom", () => {
      const theirSearch = head.querySelector("[data-flat-panel-search-open]");
      if (theirSearch) theirSearch.click();
      else searchRows(head);
    });
    head.append(
      grip,
      search,
      dots,
      button("studio-fold", "Fold the Browser", "chevron", () => flip("studioFolded")),
    );
  }

  /** Keeps a long list's rows on SolidCraft's 26px, and tells the viewer where it is in its own. */
  function closeRows() {
    for (const list of new Set(
      [...document.querySelectorAll("[data-virtual-row]")].map((each) => each.parentElement),
    )) {
      const height = Number.parseFloat(list.style.height);
      list.style.setProperty("--studio-less", `${(-height * (theirs - ours)) / theirs}px`);
      for (const item of list.children) {
        const less = (-Number.parseFloat(item.style.top) * (theirs - ours)) / theirs;
        if (item.style.translate !== `0px ${less}px`) item.style.translate = `0px ${less}px`;
      }
      if (Object.hasOwn(list, "getBoundingClientRect")) continue;
      new MutationObserver(closeRows).observe(list, {
        subtree: true,
        attributes: true,
        attributeFilter: ["style"],
      });
      list.getBoundingClientRect = () => {
        const box = Element.prototype.getBoundingClientRect.call(list);
        const scroller = list.closest("[data-panel-scroller]")?.getBoundingClientRect().top;
        if (scroller === undefined) return box;
        const top = scroller - ((scroller - box.top) * theirs) / ours;
        return new DOMRect(box.x, top, box.width, box.height);
      };
    }
  }

  frame.browser = {
    paper,
    /** A check's file is called "result", so its Browser names the part it is about. */
    rename: (part) => {
      name = part;
    },
    isOpen,
    open,
    show,
    toggle,
    tabs,
    pages,
    expandAll,
    commands: () => [
      { label: "Browser Tree", path: "View › Panels", icon: "tree", run: toggle },
      {
        label: "Expand All",
        path: "Browser › View",
        icon: "expand_all",
        run: () => expandAll(true),
      },
      {
        label: "Collapse All",
        path: "Browser › View",
        icon: "collapse_all",
        run: () => expandAll(false),
      },
    ],
    update() {
      drawPages();
      const aside = find('[data-panel-overlay="docked"]');
      if (!aside?.querySelector("[data-panel-head]")) return;
      drawHead(aside);
      drawTree(aside);
      closeRows();
    },
  };
})();
