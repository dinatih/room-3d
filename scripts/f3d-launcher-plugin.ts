import { spawn } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';

const loopbackAddresses = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const loopbackHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

/** Lets a local browser open a project GLB in F3D during development. */
export function f3dLauncherPlugin(): Plugin {
  return {
    name: 'room-3d-f3d-launcher',
    apply: 'serve',
    configureServer(server) {
      const itemsRoot = path.join(server.config.publicDir, 'items');
      server.middlewares.use('/open-f3d', (req, res) => {
        function reply(status: number, message: string) {
          res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(message);
        }

        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
        const host = req.headers.host ?? '';
        if (!loopbackAddresses.has(req.socket.remoteAddress ?? '') || !loopbackHost.test(host)) {
          return reply(403, 'Ce lien est réservé au navigateur local.');
        }
        if (req.method !== 'GET' && req.method !== 'POST') {
          res.setHeader('Allow', 'GET, POST');
          return reply(405, 'Méthode indisponible.');
        }

        const origin = `http://${host}`;
        const request = new URL(req.url ?? '/', origin);
        if (request.pathname !== '/') return reply(404, 'Lien F3D introuvable.');
        const model = request.searchParams.get('model');
        if (!model || path.isAbsolute(model) || path.extname(model).toLowerCase() !== '.glb' || model.includes('\0')) {
          return reply(400, 'Indiquez un fichier GLB du dossier public/items.');
        }

        const directClick = req.method === 'GET'
          && req.headers['sec-fetch-site'] === 'none'
          && req.headers['sec-fetch-mode'] === 'navigate'
          && req.headers['sec-fetch-dest'] === 'document'
          && req.headers['sec-fetch-user'] === '?1';
        const confirmed = req.method === 'POST' && req.headers.origin === origin;
        if (req.method === 'POST' && !confirmed) return reply(403, 'Ouverture refusée.');

        void (async () => {
          const realRoot = await realpath(itemsRoot);
          const file = await realpath(path.resolve(realRoot, model)).catch((error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
            throw error;
          });
          if (!file || !file.startsWith(realRoot + path.sep) || path.extname(file).toLowerCase() !== '.glb'
            || !(await stat(file)).isFile()) {
            return reply(404, 'Modèle GLB introuvable dans public/items.');
          }

          if (!directClick && !confirmed) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Ouvrir dans F3D</title><form method="post"><button>Ouvrir dans F3D</button></form></html>');
            return;
          }

          const child = spawn('f3d', [file], { detached: true, stdio: 'ignore' });
          child.once('error', error => reply(500, `Impossible de lancer F3D. ${error.message}`));
          child.once('spawn', () => {
            child.unref();
            reply(200, 'F3D a été lancé. Vous pouvez fermer cet onglet.');
          });
        })().catch((error: Error) => reply(500, `Impossible d’ouvrir le modèle. ${error.message}`));
      });
    },
  };
}
