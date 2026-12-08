/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // npm run dev:api で動かしたサーバーへ /api を中継する
  server: { proxy: { '/api': 'http://localhost:8787' } },
  // npm test はエンジンのテストだけ。scripts/ の重いテストは SCRIPTS=1 で動かす
  test: { include: process.env.SCRIPTS ? ['scripts/**/*.test.ts'] : ['src/**/*.test.ts'], testTimeout: 120000 },
});
