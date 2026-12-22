import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/* Отдельная сборка: операция из многих боёв. Обычная партия собирается из vite.config.ts. */
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist-operation', rollupOptions: { input: 'operation.html' } },
});
