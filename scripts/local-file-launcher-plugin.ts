import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';

const loopbackAddresses = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const loopbackHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const glbExtensions = new Set(['.glb']);
const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.bmp']);
const launcherPolicy = "default-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'";
const confirmScript = `
const form = document.querySelector('form');
const button = form.querySelector('button');
const status = document.querySelector('[role=status]');
form.addEventListener('submit', async event => {
  event.preventDefault();
  button.disabled = true;
  try {
    const response = await fetch(location.href, { method: 'POST' });
    if (!response.ok) throw new Error(await response.text());
    status.textContent = 'Ouverture demandée. Vous pouvez fermer cet onglet.';
    window.close();
  } catch (error) {
    status.textContent = error.message;
    button.disabled = false;
  }
});
`;
const confirmScriptHash = createHash('sha256').update(confirmScript).digest('base64');

/** Opens project assets with desktop viewers from local browser links. */
export function localFileLauncherPlugin(): Plugin {
  return {
    name: 'room-3d-local-file-launcher',
    apply: 'serve',
    configureServer(server) {
      function registerLauncher(
        route: string,
        parameter: string,
        root: string,
        extensions: ReadonlySet<string>,
        opener: string,
        label: string,
        temporaryRoot?: string,
      ) {
        server.middlewares.use(route, (req, res) => {
          function reply(status: number, message: string) {
            res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(message);
          }

          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('Content-Security-Policy', launcherPolicy);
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
          if (request.pathname !== '/') return reply(404, 'Lien d’ouverture introuvable.');
          const fileParam = request.searchParams.get(parameter);
          if (!fileParam || !extensions.has(path.extname(fileParam).toLowerCase()) || fileParam.includes('\0')) {
            return reply(400, 'Le type de fichier indiqué est indisponible.');
          }
          const allowedRoot = path.isAbsolute(fileParam) ? temporaryRoot : root;
          if (!allowedRoot) return reply(400, 'Indiquez un chemin relatif au dossier des modèles.');
          const requestedFile = path.resolve(allowedRoot, fileParam);
          if (!requestedFile.startsWith(allowedRoot + path.sep)) {
            return reply(404, 'Fichier introuvable dans les dossiers autorisés.');
          }

          const directClick = req.method === 'GET'
            && req.headers['sec-fetch-site'] === 'none'
            && req.headers['sec-fetch-mode'] === 'navigate'
            && req.headers['sec-fetch-dest'] === 'document'
            && req.headers['sec-fetch-user'] === '?1';
          const confirmed = req.method === 'POST' && req.headers.origin === origin;
          if (req.method === 'POST' && !confirmed) return reply(403, 'Ouverture refusée.');

          void (async () => {
            const realRoot = await realpath(allowedRoot);
            const file = await realpath(requestedFile).catch((error: NodeJS.ErrnoException) => {
              if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
              throw error;
            });
            if (!file || !file.startsWith(realRoot + path.sep) || !extensions.has(path.extname(file).toLowerCase())
              || !(await stat(file)).isFile()) {
              return reply(404, 'Fichier introuvable dans les dossiers autorisés.');
            }

            if (!directClick && !confirmed) {
              res.setHeader('Content-Security-Policy', `${launcherPolicy}; connect-src 'self'; script-src 'sha256-${confirmScriptHash}'`);
              res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
              res.end(`<!doctype html><html lang="fr"><meta charset="utf-8"><title>${label}</title><form method="post"><button>${label}</button></form><p role="status"></p><script>${confirmScript}</script></html>`);
              return;
            }

            const args = opener === 'gio' ? ['open', file] : [file];
            const child = spawn(opener, args, { detached: true, stdio: 'ignore' });
            child.once('error', error => reply(500, `Impossible de lancer la visionneuse. ${error.message}`));
            child.once('spawn', () => {
              child.unref();
              if (opener === 'f3d') reply(204, '');
            });
            if (opener === 'gio') {
              child.once('exit', code => {
                if (code === 0) reply(204, '');
                else reply(500, 'La visionneuse par défaut n’a pas pu ouvrir cette image.');
              });
            }
          })().catch((error: Error) => reply(500, `Impossible d’ouvrir le fichier. ${error.message}`));
        });
      }

      registerLauncher('/open-f3d', 'model', path.join(server.config.publicDir, 'items'), glbExtensions, 'f3d', 'Ouvrir dans F3D');
      registerLauncher('/open-image', 'image', server.config.publicDir, imageExtensions, 'gio', 'Ouvrir l’image', '/tmp');
    },
  };
}
