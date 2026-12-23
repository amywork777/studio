// SolidCraft's view bar for the viewer: the same buttons at the same places, each doing what it does
// there with the viewer's own camera and options. Pan, Zoom and Orbit stay on until pressed again,
// and give the left button that job on the model.
(() => {
  const frame = window.studioFrame;
  const { root, make, icon, find, groups, openMenu, press } = frame;

  const bar = make("div", { id: "studio-view-bar", role: "toolbar", ariaLabel: "View" });
  let tool = null;
  let shape = "";

  const group = (id) => groups().find((each) => each.id === id);
  const flat = () =>
    frame.browser.paper ||
    (find("[data-zoom-pill]") !== null && group("dimension")?.value !== "3d");
  const onModel = (target) =>
    target instanceof Element &&
    target.closest("canvas, [data-cad-canvas]") !== null &&
    target.closest("button, [data-panel-overlay], [data-quick-edit-row], [data-view-cube]") ===
      null;

  // How far the viewer's flat views zoom for each pixel of a pinch (`useFlatCanvasView.js`).
  const pinchSpeed = 0.01;

  const choices = (each, heading) =>
    each
      ? [
          ...(heading ? [{ heading }] : []),
          ...each.options.map((option) => ({
            label: option.hint ?? option.label ?? option.value,
            icon: { solid: "style", wireframe: "style_wireframe", perspective: "perspective" }[
              option.value
            ],
            mark: "dot",
            on: option.value === each.value,
            run: () => {
              if (option.value !== each.value) each.onChange(option.value);
            },
          })),
        ]
      : [];
  const picks = () => {
    const filter = frame.filter();
    if (filter) {
      const all = [...filter.kinds, ...(filter.extras ?? [])];
      const order = filter.order ?? all.map(({ id }) => id);
      return [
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
      ];
    }
    return [
      { heading: "What a click does" },
      ...[
        ["select", "Select", "select_faces_edges"],
        ["measure", "Measure", "measure"],
        ["draw", "Draw", "draw"],
      ].flatMap(([id, label, artwork]) => {
        const each = frame.tool(id);
        return each
          ? [{ label, icon: artwork, mark: "dot", on: each.active, run: () => each.onSelect() }]
          : [];
      }),
    ];
  };
  const style = () => {
    const detail = group("detail");
    return detail ? choices(detail, "Quality") : choices(group("display"));
  };
  const display = () => {
    const parts = [
      ...(flat() && !frame.browser.paper ? [picks()] : []),
      ...(flat() ? [choices(group("display"), "Style")] : []),
      choices(group("side"), "Side"),
      choices(group("dimension"), "View"),
      [
        { heading: "Show" },
        {
          label: "Browser Tree",
          icon: "tree",
          mark: "check",
          on: frame.browser.isOpen(),
          run: frame.browser.toggle,
        },
      ],
      choices(group("projection"), "Projection"),
      [
        ...frame.effects().map(({ label, open }) => ({ label, icon: "clip", run: open })),
        ...(frame.stripButton(/^Display/)
          ? [
              {
                label: "Display settings",
                icon: "display",
                run: () => frame.stripButton(/^Display/).click(),
              },
            ]
          : []),
      ],
    ].filter((part) => part.length);
    return parts.flatMap((part, at) => (at ? [null, ...part] : part));
  };
  // A drawing's page has no keys for these: it zooms on a pinch and fits on a double click.
  const onPage = (type, more) => {
    const { canvas } = frame.browser.pages();
    const box = canvas?.getBoundingClientRect();
    const Kind = type === "wheel" ? WheelEvent : MouseEvent;
    canvas?.dispatchEvent(
      new Kind(type, {
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
        bubbles: true,
        cancelable: true,
        ...more,
      }),
    );
    requestAnimationFrame(draw);
  };
  const zoomBy = (factor, key, code) => () =>
    frame.browser.paper
      ? onPage("wheel", { deltaY: -Math.log(factor) / pinchSpeed, ctrlKey: true })
      : press(key, code)();
  const zoomRows = () => [
    { label: "Zoom in", icon: "zoom_in", detail: "+", run: zoomBy(1.5, "=", "Equal") },
    { label: "Zoom out", icon: "zoom_out", detail: "−", run: zoomBy(1 / 1.5, "-", "Minus") },
    { label: "Fit the view", icon: "fit", detail: "⇧1", run: fit },
  ];

  const fit = () => (frame.browser.paper ? onPage("dblclick", {}) : press("!", "Digit1", true)());
  const home = () => {
    const corner = flat() ? undefined : homeCorner();
    if (corner) corner.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    else fit();
  };
  // The cube's corner for the usual isometric view is the one drawn larger.
  const homeCorner = () =>
    [...document.querySelectorAll("[data-view-cube] circle")].find(
      (circle) => circle.getAttribute("r") === "2.4",
    )?.parentElement;

  function hold(next) {
    tool = tool === next ? null : next;
    if (tool) root.dataset.studioTool = tool;
    else delete root.dataset.studioTool;
    for (const button of bar.querySelectorAll("[data-tool]"))
      button.ariaPressed = String(button.dataset.tool === tool);
  }

  const again = (event, type, changes) =>
    new PointerEvent(type, {
      pointerId: event.pointerId,
      pointerType: "mouse",
      isPrimary: true,
      clientX: event.clientX,
      clientY: event.clientY,
      screenX: event.screenX,
      screenY: event.screenY,
      bubbles: true,
      cancelable: true,
      ...changes,
    });
  // The left button does the held tool's job, as the button the viewer has that job on would.
  let held;
  const jobs = {
    orbit: { button: 0, buttons: 1 },
    pan: { button: 2, buttons: 2 },
  };
  function redirect(event) {
    if (!event.isTrusted) return;
    if (event.type === "pointerdown") {
      if (!tool || event.button !== 0 || !onModel(event.target)) return;
      held = {
        id: event.pointerId,
        target: event.target,
        tool,
        x: event.clientX,
        y: event.clientY,
        last: event.clientY,
      };
    } else if (held?.id !== event.pointerId) return;
    event.stopImmediatePropagation();
    if (event.type === "pointerdown") event.preventDefault();
    const { target, tool: now } = held;
    if (now === "zoom") {
      if (event.type === "pointermove" && event.clientY !== held.last) {
        target.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: ((event.clientY - held.last) * 0.006) / (flat() ? pinchSpeed : 0.002),
            ctrlKey: flat(),
            clientX: held.x,
            clientY: held.y,
            bubbles: true,
            cancelable: true,
          }),
        );
        held.last = event.clientY;
      }
    } else if (now === "lookat") {
      if (event.type === "pointerup") {
        hold("lookat");
        target.dispatchEvent(
          new MouseEvent("dblclick", {
            clientX: event.clientX,
            clientY: event.clientY,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
    } else {
      // A drawing's page moves under a plain drag.
      const job = frame.browser.paper ? jobs.orbit : jobs[now];
      const up = event.type === "pointerup" || event.type === "pointercancel";
      target.dispatchEvent(
        again(event, event.type, {
          button: event.type === "pointermove" ? -1 : job.button,
          buttons: up ? 0 : job.buttons,
        }),
      );
    }
    if (event.type === "pointerup" || event.type === "pointercancel") held = undefined;
  }
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"])
    window.addEventListener(type, redirect, true);
  // The press that ended a held tool's drag would otherwise pick what is under it.
  window.addEventListener(
    "click",
    (event) => {
      if (!event.isTrusted || !tool || !onModel(event.target)) return;
      event.stopImmediatePropagation();
    },
    true,
  );
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && tool) hold(tool);
    if (!frame.browser.paper || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target.closest?.("input, textarea, [contenteditable]")) return;
    const run = { "!": 2, "+": 0, "=": 0, "-": 1, _: 1 }[event.key];
    if (run !== undefined) zoomRows()[run].run();
  });

  const slot = (label, artwork, run, more = {}) => {
    const button = make(
      "button",
      { type: "button", ariaLabel: label, title: label, onclick: run },
      icon(artwork),
    );
    Object.assign(button.dataset, more);
    if (more.tool) button.ariaPressed = "false";
    return button;
  };
  const holds = (label, name) => slot(label, name, () => hold(name), { tool: name });
  const menu = (label, artwork, rows, width) =>
    slot(
      label,
      artwork,
      (event) => openMenu(event.currentTarget, rows(), { above: true, width, label }),
      { menu: "" },
    );
  const rule = () => make("hr");

  function percent() {
    const pill = find("[data-zoom-pill] button")?.textContent.trim();
    if (pill) return pill.replace(/\s*%/, " %");
    const { place, fit: whole } = frame.browser.paper ? frame.browser.pages() : {};
    return place && whole ? `${Math.round((place.scale / whole) * 100)} %` : "";
  }

  let full = 0;
  function draw() {
    const next = flat() ? "flat" : "solid";
    if (shape !== next) {
      shape = next;
      document.documentElement.toggleAttribute("data-studio-flat", next === "flat");
      const more = slot("More view tools", "dots", (event) =>
        openMenu(event.currentTarget, display(), { above: true, label: "Display" }),
      );
      more.id = "studio-view-more";
      if (tool) hold(tool);
      const showing = menu("Display", "sliders", display);
      showing.id = "studio-display";
      const zoom = menu("Zoom", "zoom", zoomRows, 200);
      zoom.id = "studio-percent";
      zoom.append(make("span"));
      bar.replaceChildren(
        ...(shape === "flat"
          ? [
              holds("Pan", "pan"),
              holds("Zoom", "zoom"),
              rule(),
              zoom,
              slot("Fit the view", "fit", fit),
              slot("Home view", "home", home),
              rule(),
              showing,
            ]
          : [
              holds("Orbit", "orbit"),
              holds("Pan", "pan"),
              holds("Zoom", "zoom"),
              rule(),
              slot("Fit the view", "fit", fit),
              holds("Look at", "lookat"),
              slot("Home view", "home", home),
              rule(),
              menu("Selection", "select_faces_edges", picks, 204),
              menu("Visual style", "style", style, 238),
              showing,
            ]),
        more,
      );
      full = 0;
    }
    const label = bar.querySelector("#studio-percent span");
    const now = label && percent();
    if (label && label.textContent !== now) label.textContent = now;
    // Display goes into More where the whole bar doesn't fit, as SolidCraft's does.
    if (!full && bar.isConnected) {
      delete bar.dataset.short;
      full = bar.offsetWidth;
    }
    if (full) bar.toggleAttribute("data-short", full > innerWidth - 24);
  }
  window.addEventListener("resize", draw);
  for (const type of ["wheel", "pointermove", "pointerup"])
    window.addEventListener(
      type,
      () => {
        if (shape === "flat") requestAnimationFrame(draw);
      },
      { passive: true },
    );

  frame.viewBar = {
    commands: () => [
      ...(shape === "flat"
        ? []
        : [{ label: "Orbit", icon: "orbit", path: "View › Navigate", run: () => hold("orbit") }]),
      { label: "Pan", icon: "pan", path: "View › Navigate", run: () => hold("pan") },
      { label: "Zoom", icon: "zoom", path: "View › Navigate", run: () => hold("zoom") },
      { label: "Fit the view", icon: "fit", path: "View › Navigate", key: "⇧1", run: fit },
      ...(shape === "flat"
        ? []
        : [
            {
              label: "Look at",
              icon: "lookat",
              path: "View › Navigate",
              run: () => hold("lookat"),
            },
          ]),
      { label: "Home view", icon: "home", path: "View › Navigate", run: home },
      ...["display", "detail", "side", "dimension", "projection"].flatMap((id) => {
        const each = group(id);
        return choices(each).map((option) => ({
          label: option.label,
          icon: option.icon ?? "style",
          path: `View › ${each.label}`,
          run: option.run,
        }));
      }),
      ...frame.effects().map(({ label, open }) => ({
        label,
        icon: "clip",
        path: "View › Model",
        run: open,
      })),
    ],
    update() {
      const place = find("[data-cad-canvas]") ?? frame.view();
      if (bar.parentElement !== place) place.append(bar);
      draw();
    },
  };
})();
