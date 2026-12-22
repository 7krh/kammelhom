import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { soundLab } from './soundLabPlugin';

export default defineConfig({
  // Inside Discord the dev site is opened at /dev/, so no address may start with "/"
  base: './',
  plugins: [react(), tailwindcss(), soundLab()],
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://127.0.0.1:3001',
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
