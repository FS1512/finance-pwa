/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * After the build, writes the list of every emitted file into dist/sw.js so the
 * service worker can precache the whole app shell (true offline-first) while
 * keeping all URLs relative (works on GitHub Pages sub-paths and Cloudflare Pages).
 */
function precachePlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'precache-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const swPath = path.join(outDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          else files.push(path.relative(outDir, full).split(path.sep).join('/'));
        }
      };
      walk(outDir);
      const list = files
        .filter((f) => f !== 'sw.js' && !f.endsWith('.map') && f !== '.nojekyll')
        .sort();
      const version = crypto.createHash('sha1').update(list.join('|')).digest('hex').slice(0, 10);
      let src = fs.readFileSync(swPath, 'utf8');
      src = src.replace('/*__PRECACHE__*/', list.map((f) => JSON.stringify(f)).join(','));
      src = src.replace("'__VERSION__'", JSON.stringify(version));
      fs.writeFileSync(swPath, src);
    },
  };
}

export default defineConfig({
  // Relative base: assets resolve correctly on GitHub Pages (/repo-name/) and Cloudflare Pages (/).
  base: './',
  plugins: [react(), precachePlugin()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
  },
});
