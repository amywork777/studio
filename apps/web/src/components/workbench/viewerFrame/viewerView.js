// The view's own controls are the viewer's: its column at the right edge and the percentage in a flat
// view's corner. This adds what they leave out: the same choices in the command search, and a
// drawing page's zoom, which the viewer shows no percentage or keys for.
(() => {
  const frame = window.studioFrame;
  const { make, find, groups, openMenu, press } = frame;

  const group = (id) => groups().find((each) => each.id === id);
  const flat = () =>
    frame.browser.paper ||
    (find("[data-zoom-pill]") !== null && group("dimension")?.value !== "3d");

  // How far the viewer's flat views zoom for each pixel of a pinch (`useFlatCanvasView.js`).
  const pinchSpeed = 0.01;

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
  };
  const zoomBy = (factor, key, code) => () =>
    frame.browser.paper
      ? onPage("wheel", { deltaY: -Math.log(factor) / pinchSpeed, ctrlKey: true })
      : press(key, code)();
  const zoomIn = zoomBy(1.5, "=", "Equal");
  const zoomOut = zoomBy(1 / 1.5, "-", "Minus");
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

  window.addEventListener("keydown", (event) => {
    if (!frame.browser.paper || event.altKey) return;
    if (event.target.closest?.("input, textarea, [contenteditable]")) return;
    const run = { "!": fit, ")": fit, "+": zoomIn, "=": zoomIn, "-": zoomOut, _: zoomOut }[
      event.key
    ];
    if (!run) return;
    // With ⌘ or Ctrl these would zoom the whole window.
    event.preventDefault();
    run();
  });

  // The percentage a flat view has in its corner (`ZoomControl.jsx`), for a drawing's page.
  const mac = navigator.platform.startsWith("Mac");
  const zoom = make("button", {
    id: "studio-zoom",
    type: "button",
    onclick: () =>
      openMenu(
        zoom,
        [
          { label: "Zoom in", detail: mac ? "⌘+" : "Ctrl+=", run: zoomIn },
          { label: "Zoom out", detail: mac ? "⌘-" : "Ctrl+-", run: zoomOut },
          { label: "Zoom to 100%", detail: "⇧0", run: fit },
          null,
          { label: "Zoom to fit", detail: "⇧1", run: fit },
        ],
        { aside: true, width: 192, label: "Zoom" },
      ),
  });
  function drawZoom() {
    const { place, fit: whole } = frame.browser.pages();
    zoom.hidden = !(place && whole);
    if (zoom.hidden) return;
    const now = `${Math.round((place.scale / whole) * 100)}%`;
    if (zoom.textContent !== now) zoom.textContent = now;
    zoom.ariaLabel = `Zoom: ${now}`;
  }
  if (frame.browser.paper)
    for (const type of ["wheel", "dblclick", "pointerup", "resize"])
      window.addEventListener(type, () => requestAnimationFrame(drawZoom), { passive: true });

  const artwork = { solid: "style", wireframe: "style_wireframe", perspective: "perspective" };
  frame.viewControls = {
    commands: () => [
      { label: "Fit the view", icon: "fit", path: "View › Navigate", key: "⇧1", run: fit },
      { label: "Home view", icon: "home", path: "View › Navigate", run: home },
      { label: "Zoom in", icon: "zoom_in", path: "View › Navigate", key: "+", run: zoomIn },
      { label: "Zoom out", icon: "zoom_out", path: "View › Navigate", key: "−", run: zoomOut },
      ...["display", "detail", "side", "dimension", "projection"].flatMap((id) => {
        const each = group(id);
        return (each?.options ?? []).map(({ value, label, hint }) => ({
          label: hint ?? label ?? value,
          icon: artwork[value] ?? "style",
          path: `View › ${each.label}`,
          run: () => {
            if (value !== each.value) each.onChange(value);
          },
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
      document.documentElement.toggleAttribute("data-studio-flat", flat());
      if (!frame.browser.paper) return;
      if (!zoom.isConnected) document.body.append(zoom);
      drawZoom();
    },
  };
})();
