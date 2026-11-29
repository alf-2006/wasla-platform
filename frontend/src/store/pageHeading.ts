import { create } from 'zustand';

interface PageHeadingState {
  mounted: number;
  register: () => () => void;
}

export const usePageHeadingStore = create<PageHeadingState>((set) => ({
  mounted: 0,
  register: () => {
    set((state) => ({ mounted: state.mounted + 1 }));
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      set((state) => ({ mounted: Math.max(0, state.mounted - 1) }));
    };
  },
}));
