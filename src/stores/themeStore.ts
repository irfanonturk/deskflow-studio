import { create } from 'zustand';

type Theme = 'light' | 'dark';

interface ThemeStore {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

function initialTheme(): Theme {
  const saved = window.localStorage.getItem('deskflow.theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  window.localStorage.setItem('deskflow.theme', theme);
}

export const useThemeStore = create<ThemeStore>((set) => {
  const theme = initialTheme();
  applyTheme(theme);

  return {
    theme,
    toggleTheme: () =>
      set((state) => {
        const theme = state.theme === 'dark' ? 'light' : 'dark';
        applyTheme(theme);
        return { theme };
      }),
    setTheme: (theme) => {
      applyTheme(theme);
      set({ theme });
    },
  };
});
