import { create } from 'zustand';

// حالة لوحة الأوامر (⌘K / Ctrl+K). أي زر في الواجهة يقدر يفتحها بـ useCommandPalette.getState().open().
interface CommandPaletteState {
  isOpen: boolean;
  query: string;
  open: (query?: string) => void;
  close: () => void;
  toggle: () => void;
  setQuery: (query: string) => void;
}

export const useCommandPalette = create<CommandPaletteState>((set) => ({
  isOpen: false,
  query: '',
  open: (query = '') => set({ isOpen: true, query }),
  close: () => set({ isOpen: false, query: '' }),
  toggle: () => set((state) => ({ isOpen: !state.isOpen, query: '' })),
  setQuery: (query) => set({ query }),
}));
