import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    host: true,
    proxy: {
      '/api': {
        target: 'http://localhost:4100',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://localhost:4100',
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
