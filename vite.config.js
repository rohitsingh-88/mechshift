import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5190 },
  preview: { host: '127.0.0.1', port: 5191 },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  test: { include: ['tests/*.test.js'], testTimeout: 180000, hookTimeout: 60000 },
});
