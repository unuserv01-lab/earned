// Vitest configuration — blueprint §9.1. Tests live in tests/ only.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
