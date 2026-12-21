import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // GitHub Pages serves the site under /<repo>/; the deploy workflow sets BASE_PATH. Locally it stays "/".
  base: process.env.BASE_PATH || '/',
  server: { port: 5173, host: true }, // host: reachable from a phone on the same Wi-Fi
});
