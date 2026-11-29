import { createRequire } from 'module';

const require = createRequire(import.meta.url);

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./web/index.html', './web/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: { 950: '#070b14', 900: '#0b1120', 850: '#101827', 800: '#151f32', 700: '#1e293b' },
        brand: { 400: '#25d366', 500: '#1fb857', 600: '#128C7E' },
      },
      fontFamily: { sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
