/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  test: {
    include: ['tests/{unit,integration,simulation}/**/*.test.ts'],
    testTimeout: 60_000,
  },
});
