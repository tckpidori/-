import { defineConfig } from 'vitest/config';

// Сборка кладётся в docs/, чтобы GitHub Pages раздавал её прямо из ветки.
export default defineConfig({
  base: './',
  build: {
    outDir: 'docs',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2500,
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
