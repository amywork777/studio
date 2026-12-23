// SolidCraft's command search over the viewer: the same field, the same list, and S opens it.
(() => {
  const frame = window.studioFrame;
  const { make, icon, root } = frame;
  const most = 8;

  const closed = make(
    "button",
    { id: "studio-search", type: "button", ariaLabel: "Search commands", onclick: () => open() },
    icon("zoom"),
    make("span", { textContent: "Search commands" }),
    make("kbd", { textContent: "S" }),
  );
  let close;

  function open() {
    if (close) return;
    const from = document.activeElement;
    const input = make("input", {
      type: "text",
      placeholder: "Search commands",
      ariaLabel: "Search commands",
      spellcheck: false,
    });
    const list = make("div", { role: "listbox", ariaLabel: "Commands" });
    const sheet = make(
      "div",
      { id: "studio-palette", role: "dialog", ariaLabel: "Search commands" },
      make("label", {}, icon("zoom"), input, make("kbd", { textContent: "Esc" })),
      make(
        "section",
        {},
        list,
        make("p", { textContent: "Type a tool’s name, or part of it." }),
        make(
          "footer",
          {},
          ...["↑ ↓ choose", "Enter run", "Tab fill name", "Esc close"].map((text) =>
            make("span", { textContent: text }),
          ),
        ),
      ),
    );
    const commands = frame
      .commands()
      .toSorted((one, other) => one.label.localeCompare(other.label));
    let shown = [];
    let at = 0;
    const run = (command) => {
      close();
      command.run();
    };
    const draw = () => {
      const words = input.value.trim().toLowerCase();
      const hits = commands.filter(({ label, path }) =>
        `${label} ${path}`.toLowerCase().includes(words),
      );
      const first = hits.filter(({ label }) => label.toLowerCase().startsWith(words));
      shown = [...new Set([...first, ...hits])].slice(0, most);
      at = Math.min(at, Math.max(0, shown.length - 1));
      list.replaceChildren(
        make("h6", { textContent: `Commands  ${shown.length}` }),
        ...shown.map((command, index) => {
          const [tab, part] = command.path.split(" › ");
          const button = make(
            "button",
            { type: "button", role: "option", tabIndex: -1, onclick: () => run(command) },
            icon(command.icon),
            make(
              "span",
              {},
              make("span", { textContent: command.label }),
              make("small", {}, tab, icon("chevron_right"), part ?? ""),
            ),
          );
          button.ariaSelected = String(index === at);
          if (command.key) button.append(make("kbd", { textContent: command.key }));
          return button;
        }),
      );
    };
    input.oninput = () => {
      at = 0;
      draw();
    };
    input.onkeydown = (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === "Escape") close();
      else if (event.key === "ArrowDown") at = (at + 1) % Math.max(1, shown.length);
      else if (event.key === "ArrowUp") at = (at - 1 + shown.length) % Math.max(1, shown.length);
      else if (event.key === "Tab" && shown[at]) input.value = shown[at].label;
      else if (event.key === "Enter" && shown[at]) return run(shown[at]);
      else return;
      event.preventDefault();
      if (close) draw();
    };
    const outside = (event) => {
      if (!sheet.contains(event.target)) close();
    };
    close = () => {
      close = undefined;
      delete root.dataset.studioSearching;
      sheet.remove();
      window.removeEventListener("pointerdown", outside, true);
      if (from instanceof HTMLElement) from.focus({ preventScroll: true });
    };
    window.addEventListener("pointerdown", outside, true);
    root.dataset.studioSearching = "";
    document.body.append(sheet);
    draw();
    input.focus();
  }
  window.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "s" || event.ctrlKey || event.metaKey || event.altKey) return;
    const typing = document.activeElement?.closest("input, textarea, [contenteditable]");
    if (typing || event.repeat || !closed.isConnected) return;
    event.preventDefault();
    open();
  });

  frame.search = {
    open,
    update() {
      if (!closed.isConnected) document.body.append(closed);
    },
  };
})();
