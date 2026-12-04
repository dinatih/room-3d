import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import pkg from './package.json' with { type: 'json' };
import { devLogPlugin } from './scripts/dev-log-plugin.ts';
import { renderServicePlugin } from './scripts/render-service-plugin.ts';

import { animationCutPlugin } from './scripts/animation-cut-plugin.ts';
import { sims4AnimationPlugin } from './scripts/sims4-animation-plugin.ts';

const commitHash = (() => {
  try {
    const raw = process.env.VITE_COMMIT_HASH || execSync('git rev-parse --short HEAD').toString();
    return raw.trim().slice(0, 7);
  } catch {
    return 'dev';
  }
})();

const buildTime = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

const publicSubdirIndexPlugin = (): Plugin => {
  const publicDir = path.resolve(import.meta.dirname, 'public');
  const rewrite = (req: { url?: string }, _res: unknown, next: () => void) => {
    if (req.url) {
      const [pathname, search] = req.url.split('?');
      if (pathname.endsWith('/') && pathname !== '/') {
        const candidate = path.join(publicDir, pathname.slice(1), 'index.html');
        if (fs.existsSync(candidate)) {
          req.url = `${pathname}index.html${search ? `?${search}` : ''}`;
        }
      }
    }
    next();
  };
  return {
    name: 'public-subdir-index',
    configureServer(server) { server.middlewares.use(rewrite); },
    configurePreviewServer(server) { server.middlewares.use(rewrite); },
  };
};

export default defineConfig({
  plugins: [publicSubdirIndexPlugin(), react(), devLogPlugin(), renderServicePlugin(), animationCutPlugin(), sims4AnimationPlugin()],
  base: '/',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __COMMIT_HASH__: JSON.stringify(commitHash),
    __BUILD_TIME__: JSON.stringify(buildTime),
  },
  resolve: {
    alias: {
      '@':         path.resolve(import.meta.dirname, 'src'),
      '@features': path.resolve(import.meta.dirname, 'src/features'),
      '@shared':   path.resolve(import.meta.dirname, 'src'),
      '@config':   path.resolve(import.meta.dirname, 'src/features/scene/config.ts'),
    },
  },
  server: {
    port: 5173,
    watch: {
      ignored: [
        '**/.git/**',
      ],
    },
  },
  css: {
    preprocessorOptions: {
      scss: {
        quietDeps: true,
      },
    },
  },
  build: {
    rolldownOptions: {
      input: {
        inventory: path.resolve(import.meta.dirname, 'index.html'),
        laraLuciaCoiffure: path.resolve(import.meta.dirname, 'lara-lucia-coiffure/index.html'),
        laraLuciaStyles: path.resolve(import.meta.dirname, 'lara-lucia-styles/index.html'),
        laraOutfitComparison: path.resolve(import.meta.dirname, 'lara-outfit-comparison.html'),
        dogComparison: path.resolve(import.meta.dirname, 'dog-comparison.html'),
        sims4Comparison: path.resolve(import.meta.dirname, 'sims4-comparison.html'),
        sims4DuoAstra: path.resolve(import.meta.dirname, 'sims4-duo-astra.html'),
        sims4DuoComparison: path.resolve(import.meta.dirname, 'sims4-duo-comparison.html'),
      },
    },
  },
});
