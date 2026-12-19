import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { readFileSync } from 'node:fs';

// Generates sw.js after build with a precache list of every emitted file,
// so the app loads fully offline after first visit. No third-party SW library.
function serviceWorker(): Plugin {
  return {
    name: 'drive-planner-sw',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => f !== 'sw.js');
      const assets = ['./', ...files.map((f) => './' + f), './manifest.webmanifest', './icon.svg'];
      const version = Date.now().toString(36);
      const template = readFileSync('src/sw-template.js', 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .replace('__VERSION__', version)
          .replace('__ASSETS__', JSON.stringify(assets)),
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [serviceWorker()],
  test: { include: ['tests/unit/**/*.test.ts'] },
});
