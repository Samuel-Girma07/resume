import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://samuelgirmak.vercel.app',
  output: 'static',
  build: {
    format: 'file'
  },
  vite: {
    plugins: [tailwindcss()]
  }
});
