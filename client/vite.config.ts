import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { soundLab } from './soundLabPlugin';

/** The server answers /admin with admin.html; so does the dev server. */
const adminAddress = (): Plugin => ({
  name: 'kammelhom-admin-address',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      req.url = req.url?.replace(/^\/admin(?=\?|$)/, '/admin.html');
      next();
    });
  },
});

export default defineConfig({
  // Inside Discord the dev site is opened at /dev/, so no address may start with "/"
  base: './',
  plugins: [react(), tailwindcss(), soundLab(), adminAddress()],
  build: { rollupOptions: { input: ['index.html', 'admin.html'] } },
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
      '/server/api': {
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
