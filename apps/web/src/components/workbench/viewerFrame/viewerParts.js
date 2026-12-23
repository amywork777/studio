// What the other files here build with: elements, SolidCraft's icons and its menus, and the way in
// to the viewer's own tools, which the viewer keeps in its React props rather than on the page.
(() => {
  const frame = window.studioFrame;
  const root = document.documentElement;

  const make = (tag, props = {}, ...children) => {
    const element = Object.assign(document.createElement(tag), props);
    element.append(...children);
    return element;
  };
  const icon = (name) => {
    const element = make("i", { className: "studio-icon", ariaHidden: "true" });
    element.innerHTML = `<svg viewBox="0 0 64 64">${frame.art[name] ?? ""}</svg>`;
    return element;
  };
  const find = (selector) => document.querySelector(selector);

  /** The nearest React component around an element whose props pass the test. */
  function props(element, test) {
    const key = element && Object.keys(element).find((name) => name.startsWith("__reactFiber"));
    for (let fiber = key && element[key], steps = 0; fiber && steps < 60; steps += 1) {
      const own = fiber.memoizedProps;
      if (own && typeof own === "object" && test(own)) return own;
      fiber = fiber.return;
    }
  }

  const view = () => find('[data-slot="cad-file-view"]');
  const strip = () => find('[data-cad-toolbar="tools"] [aria-label="Interaction tools"]');
  /** One of the buttons the viewer's own strip has, which this frame's buttons press. */
  const stripButton = (pattern) =>
    [...(strip()?.querySelectorAll("button") ?? [])].find((button) =>
      pattern.test(button.getAttribute("aria-label") ?? ""),
    );
  const tools = () => {
    const button = strip()?.querySelector("button");
    return props(button, (own) => Array.isArray(own.tools))?.tools ?? [];
  };
  const tool = (id) => tools().find((each) => each.id === id);
  const groups = () =>
    [...document.querySelectorAll("[data-view-column-item]")].flatMap((button) => {
      const group = props(button, (own) => Array.isArray(own.group?.options))?.group;
      return group ? [group] : [];
    });
  const effects = () =>
    [...document.querySelectorAll("[data-view-column-tool]")].map((element) => ({
      label: element.querySelector("button")?.getAttribute("aria-label") ?? "",
      open: () => element.querySelector("button")?.click(),
    }));
  const filter = () => {
    const button = find("[data-select-filter-trigger]");
    return props(button, (own) => Array.isArray(own.kinds) && typeof own.onChange === "function");
  };
  const press =
    (key, code, shiftKey = false) =>
    () => {
      const target = view() ?? document.body;
      target.focus({ preventScroll: true });
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key, code, shiftKey, bubbles: true, cancelable: true }),
      );
    };

  let closeMenu;
  /**
   * SolidCraft's menu. A row is null (a rule), `{ heading }`, or `{ label, icon, on, mark, detail,
   * run }`; `mark` is "dot" where one of a set is on and "check" where each is on or off.
   */
  function openMenu(anchor, rows, { aside = false, left, width, label = "" } = {}) {
    const again = closeMenu?.anchor === anchor;
    closeMenu?.();
    if (again) return;
    const menu = make("div", { className: "studio-popup", role: "menu", ariaLabel: label });
    for (const row of rows) {
      if (row === null) menu.append(make("hr"));
      else if (row.heading) menu.append(make("h6", { textContent: row.heading }));
      else {
        const button = make(
          "button",
          { type: "button", role: row.mark ? "menuitemcheckbox" : "menuitem" },
          ...(aside ? [] : [row.icon ? icon(row.icon) : make("i", { className: "studio-icon" })]),
          make("span", { textContent: row.label }),
        );
        if (row.detail) button.append(make("small", { textContent: row.detail }));
        if (row.mark) {
          button.ariaChecked = String(Boolean(row.on));
          button.dataset.mark = row.mark;
        }
        button.onclick = () => {
          close(true);
          row.run();
        };
        menu.append(button);
      }
    }
    const close = (refocus) => {
      if (closeMenu !== close) return;
      closeMenu = undefined;
      menu.remove();
      anchor.removeAttribute("aria-expanded");
      delete root.dataset.studioMenu;
      for (const [name, listener] of Object.entries(listeners))
        window.removeEventListener(name, listener, true);
      if (refocus) anchor.focus({ preventScroll: true });
    };
    close.anchor = anchor;
    const listeners = {
      pointerdown: (event) => {
        if (!menu.contains(event.target) && !anchor.contains(event.target)) close();
      },
      blur: (event) => {
        if (event.target === window) close();
      },
      resize: () => close(),
      keydown: (event) => {
        const items = [...menu.querySelectorAll("button")];
        const at = items.indexOf(document.activeElement);
        if (event.key === "Escape") close(true);
        else if (event.key === "ArrowDown") items[(at + 1) % items.length]?.focus();
        else if (event.key === "ArrowUp") items.at(at <= 0 ? -1 : at - 1)?.focus();
        else return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
    };
    for (const [name, listener] of Object.entries(listeners))
      window.addEventListener(name, listener, true);
    document.body.append(menu);
    const box = anchor.getBoundingClientRect();
    if (width) menu.style.width = `${width}px`;
    menu.style.left = `${Math.max(0, Math.min(left ?? box.left, innerWidth - menu.offsetWidth))}px`;
    menu.style.top = `${box.bottom}px`;
    // As the viewer's own column opens its menus: to the left, level with the button.
    menu.toggleAttribute("data-aside", aside);
    if (aside) {
      menu.style.left = `${box.left - 10 - menu.offsetWidth}px`;
      menu.style.top = `${box.top}px`;
    }
    anchor.ariaExpanded = "true";
    root.dataset.studioMenu = "";
    closeMenu = close;
    if (anchor.matches(":focus-visible")) menu.querySelector("button")?.focus();
  }

  Object.assign(frame, {
    root,
    make,
    icon,
    find,
    props,
    view,
    strip,
    stripButton,
    tool,
    groups,
    effects,
    filter,
    press,
    openMenu,
    openMenuAnchor: () => closeMenu?.anchor,
    tell: (message) => window.parent.postMessage(message, "*"),
  });
})();
