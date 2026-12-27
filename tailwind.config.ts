import type { Config } from 'tailwindcss';

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#121417',
        panel: '#f7f5f0',
        moss: '#5f7561',
        clay: '#b96f4a',
        skysoft: '#b9d7df',
        line: '#ded8cf',
      },
      boxShadow: {
        soft: '0 16px 48px rgba(18, 20, 23, 0.12)',
      },
    },
  },
  plugins: [],
} satisfies Config;
