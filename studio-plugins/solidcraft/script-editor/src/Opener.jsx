import { useId, useLayoutEffect, useRef, useState } from "react";

export const focusModel = () =>
  document.getElementById("solidcraft_canvas")?.focus({ preventScroll: true });

/**
 * A button (`trigger`, its props) and what it opens, which goes when the focus or Escape leaves it.
 * `below`: it opens under the button, over whatever the button's own row clips.
 */
export function Opener({ trigger, children, className, role, label, below = false }) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef(null);
  const panel = useRef(null);
  const id = useId();
  useLayoutEffect(() => {
    if (!open) return;
    const element = panel.current;
    if (below) {
      const from = wrapper.current.getBoundingClientRect();
      element.style.top = `${from.bottom + 9}px`;
      element.style.left = `${Math.max(8, Math.min(from.left, innerWidth - element.offsetWidth - 8))}px`;
    }
    element.focus({ preventScroll: true });
  }, [open, below]);
  const close = () => {
    setOpen(false);
    wrapper.current?.querySelector("button")?.focus({ preventScroll: true });
  };
  return (
    <div
      ref={wrapper}
      className="view-opener"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!open || event.defaultPrevented) return;
        const rows = [...panel.current.querySelectorAll('[role^="menuitem"]:not(:disabled)')];
        const at = rows.indexOf(document.activeElement);
        if (event.key === "Escape") close();
        else if (role === "menu" && event.key === "ArrowDown") rows[(at + 1) % rows.length].focus();
        else if (role === "menu" && event.key === "ArrowUp") rows.at(at <= 0 ? -1 : at - 1).focus();
        else return;
        event.preventDefault();
      }}
    >
      <button
        type="button"
        {...trigger}
        aria-expanded={open}
        aria-haspopup={role}
        aria-controls={open ? id : undefined}
        onClick={() => {
          trigger.onClick?.();
          setOpen(!open);
        }}
      />
      {open && (
        <div
          ref={panel}
          id={id}
          className={className}
          role={role}
          aria-label={label}
          tabIndex={-1}
          onClick={(event) => {
            if (role !== "menu" || !event.target.closest('[role^="menuitem"]')) return;
            if (event.target.closest("[data-stays]")) return;
            setOpen(false);
            // A press goes back to the model, so its keys work at once.
            if (event.detail) focusModel();
            else close();
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
