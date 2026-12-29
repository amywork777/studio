import { create } from "zustand";
import { persist } from "zustand/middleware";

export const useTabLayout = create<{ vertical: boolean; toggle: () => void }>()(
  persist(
    (set) => ({
      vertical: false,
      toggle: () => set((state) => ({ vertical: !state.vertical })),
    }),
    { name: "studio-tab-layout", partialize: (state) => ({ vertical: state.vertical }) },
  ),
);
