import { create } from "zustand";
import { persist } from "zustand/middleware";

interface DismissedIssuesState {
  /** The dismissed issues, by `issueKey`. */
  readonly dismissed: ReadonlyArray<string>;
  readonly toggle: (key: string) => void;
}

/** The open issues the person dismissed, on this device; a second toggle restores one. */
export const useDismissedIssues = create<DismissedIssuesState>()(
  persist(
    (set) => ({
      dismissed: [],
      toggle: (key) =>
        set(({ dismissed }) => ({
          dismissed: dismissed.includes(key)
            ? dismissed.filter((held) => held !== key)
            : [...dismissed, key],
        })),
    }),
    {
      name: "studio:dismissed-issues",
      partialize: (state) => ({ dismissed: state.dismissed }),
    },
  ),
);
