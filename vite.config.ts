import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const originalCwd = process.cwd();
const realRoot = fs.realpathSync(originalCwd);
if (originalCwd !== realRoot) {
  process.chdir(realRoot);
}

// https://vitejs.dev/config/
export default defineConfig({
  root: realRoot,
  cacheDir: path.join(realRoot, 'node_modules/.vite'),
  plugins: [react()],
  base: '/RadShift-K34/',
  server: {
    fs: {
      allow: [realRoot, originalCwd],
    },
  },
  test: {
    globals: true,
    environment: 'node',
  },
});
