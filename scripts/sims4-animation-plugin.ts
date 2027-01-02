import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readdirSync, statSync, type BigIntStats } from 'node:fs';
import { access, mkdir, mkdtemp, open, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import type { Plugin } from 'vite';

const CACHE_PREFIX = '/animations/sims4/cache/';
const CLOTHING_INDEX_URL = '/animations/sims4/clothing_index.json';
const MIXAMO_CACHE_VERSION = 'mixamo-v2';
const BED_MULTI_ACTOR_CACHE_VERSION = 'mixamo-bed-v1';
const CUDDLE_MANIFEST = 'bed-cuddle-asm-v1.json';
const HUG_MANIFEST = 'friendly-hug-contacts-v2.json';
const DOMESTIC_MANIFEST = 'domestic-interactions-v4.json';
const SAFE_CLIP_FILE_RE = /^([a-zA-Z0-9_.-]+?)(\.aurig|\.alrig)?\.glb$/;
const SAFE_PLACEMENT_FILE_RE = /^([a-zA-Z0-9_.-]+?)\.placement\.json$/;
const SAFE_WW_FILE_RE = /^ww\/(ww-[a-f0-9]{24})(\.aurig)?\.glb$/;
const SAFE_WW_PLACEMENT_FILE_RE = /^ww\/(ww-[a-f0-9]{24})\.placement\.json$/;
const SAFE_OBJECT_FILE_RE = /^obj_([a-zA-Z0-9_.-]+?)\.glb$/;
const SAFE_OBJANIM_FILE_RE = /^objanim\/([a-zA-Z0-9_.-]+?)\/([a-zA-Z0-9_.-]+?)\.glb$/;
const SAFE_WW_PROP_OBJ_RE = /^ww\/props\/obj_(\d+)\.glb$/;
const SAFE_WW_PROP_ANIM_RE = /^ww\/props\/anim_(\d+)\/([^/]+)\.glb$/;
const SAFE_OUTFIT_FILE_RE = /^outfit_((?:standard|curvy|thin|fit|petite)_(?:[tf]\d+|n)_-?\d+_-?\d+_\d+)\.glb$/;
const SAFE_LARA_OUTFIT_FILE_RE = /^outfit_(lara_(?:standard|curvy|thin|fit)_(?:t\d+_\d+|f\d+_-1)_\d+_\d+_[01]_[01])\.glb$/;
const OUTFIT_CACHE_PATH_RE = /^outfits\/(\d+-\d+)\/(outfit_[^/]+\.glb)$/;
const STALE_OUTFIT = 'Le catalogue de vêtements a changé. Rechargez la page.';
const STYLE_PART_KEY = '034aeecb:[0-9a-f]{8}:[0-9a-f]{16}';
const STYLE_THUMBNAIL_RE = new RegExp(`^/thumbnail/((?:male|female)/${STYLE_PART_KEY})$`);
const STYLE_PREVIEW_RE = new RegExp(`^/preview/((?:standard|lucia|marissa|rosanna|delphina|cha|sabira|sara|helena|inyeong|dinatih|curvy)(?:~${STYLE_PART_KEY})+)\\.glb$`);
const STYLE_PREVIEW_CACHE_BYTES = 64 * 1024 * 1024;
const clothingRevision = ({ ino, mtimeNs }: BigIntStats) => `${ino}-${mtimeNs}`;

type StyleMode = 'style-catalog' | 'style-thumbnail' | 'style-preview';
type ConversionMode = 'mixamo' | 'aurig' | 'alrig' | 'placement' | 'object' | 'objanim' | 'wwprop' | 'wwpropanim' | 'outfit' | 'cuddle' | 'hug' | 'domestic' | StyleMode;

interface WorkerJob {
  resolve: (bytes: number) => void;
  reject: (err: Error) => void;
}

class Sims4PythonWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private readyPromise: Promise<void> | null = null;
  private revision = '';
  private jobs = new Map<number, WorkerJob>();
  private nextId = 1;
  private readonly scriptPath: string;
  private readonly catalogPath: string;
  private readonly presetsPath: string;

  constructor(rootDir: string, publicDir: string) {
    this.scriptPath = path.join(rootDir, 'scripts/sims4_pipeline/sims4_ondemand_worker.py');
    this.catalogPath = path.join(publicDir, 'animations/sims4/catalog.json');
    this.presetsPath = path.join(rootDir, 'src/features/sims4-comparison');
  }

  getRevision(): string {
    const revisionsIn = (dir: string, suffix: string) => readdirSync(dir).sort()
      .filter(name => name.endsWith(suffix))
      .map(name => `${name}:${clothingRevision(statSync(path.join(dir, name), { bigint: true }))}`);
    return [
      clothingRevision(statSync(this.catalogPath, { bigint: true })),
      ...revisionsIn(path.dirname(this.scriptPath), '.py'),
      ...revisionsIn(this.presetsPath, 'Preset.json'),
    ].join('|');
  }

  private ensureStarted(): Promise<void> {
    const currentRevision = this.getRevision();
    if (this.readyPromise && this.revision === currentRevision) return this.readyPromise;
    if (this.readyPromise) this.dispose();
    this.revision = currentRevision;

    this.readyPromise = new Promise<void>((resolveReady, rejectReady) => {
      const proc = spawn('python3', [this.scriptPath, this.catalogPath], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.proc = proc;

      let settledReady = false;
      const rl = readline.createInterface({ input: proc.stdout });

      rl.on('line', (line) => {
        let msg: any;
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        if (!settledReady) {
          settledReady = true;
          if (msg.ready) {
            resolveReady();
          } else {
            rejectReady(new Error(msg.fatal || 'Sims 4 worker failed to initialize'));
            if (this.proc === proc) this.reset(new Error(msg.fatal || 'Sims 4 worker initialization failed'));
          }
          return;
        }
        const job = this.jobs.get(msg.id);
        if (!job) return;
        this.jobs.delete(msg.id);
        if (msg.ok) {
          job.resolve(msg.bytes);
        } else {
          job.reject(new Error(msg.error || 'Sims 4 conversion failed'));
        }
      });

      proc.stderr.on('data', (chunk) => {
        const text = chunk.toString().trim();
        if (text) console.error('[sims4-worker]', text);
      });

      proc.on('exit', (code) => {
        const err = new Error(`Sims 4 worker exited with code ${code}`);
        if (!settledReady) {
          settledReady = true;
          rejectReady(err);
        }
        if (this.proc === proc) this.reset(err);
      });
    });

    return this.readyPromise;
  }

  private reset(err: Error) {
    for (const job of this.jobs.values()) job.reject(err);
    this.jobs.clear();
    this.proc = null;
    this.readyPromise = null;
  }

  async convert(
    clip: string,
    mode: ConversionMode,
    outPath: string,
    comparison: boolean,
    outfitRevision?: string,
    objectKey?: string,
  ): Promise<number> {
    await this.ensureStarted();
    const proc = this.proc;
    if (!proc) throw new Error('Sims 4 worker unavailable');
    const id = this.nextId++;
    return new Promise<number>((resolve, reject) => {
      this.jobs.set(id, { resolve, reject });
      proc.stdin.write(JSON.stringify({ id, clip, mode, out: outPath, comparison, outfitRevision, object: objectKey }) + '\n');
    });
  }

  dispose() {
    this.proc?.kill();
    this.reset(new Error('Sims 4 worker disposed'));
  }
}

export function sims4AnimationPlugin(): Plugin {
  let worker: Sims4PythonWorker | null = null;
  const inflight = new Map<string, Promise<void>>();

  return {
    name: 'room-sims4-animations',
    apply: 'serve',
    configureServer(server) {
      const publicDir = server.config.publicDir;
      const cacheDir = path.join(publicDir, 'animations/sims4/cache');
      const clothingPath = path.join(publicDir, 'animations/sims4/clothing_worker_index.json');
      worker = new Sims4PythonWorker(server.config.root, publicDir);
      let cuddleExtracted = false;
      const objectSources = [
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_objects.py'),
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_textures.py'),
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_ondemand_worker.py'),
        path.join(publicDir, 'animations/sims4/objects_index.json'),
        path.join(publicDir, 'animations/sims4/objects_by_tuning.json.gz'),
      ];
      const placementSources = [
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_ondemand_worker.py'),
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_formats.py'),
        path.join(publicDir, 'animations/sims4/catalog.json'),
        path.join(publicDir, 'animations/sims4/catalog-sources.json.gz'),
        path.join(publicDir, 'animations/sims4/object_clips_index.json'),
        path.join(publicDir, 'animations/sims4/objects_index.json'),
      ];
      const animationClipSources = [
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_ondemand_worker.py'),
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_formats.py'),
        path.join(server.config.root, 'scripts/sims4_pipeline/export_sims4_mixamo_clips.py'),
      ];
      const outfitSources = [
        path.join(server.config.root, 'scripts/sims4_pipeline/build_sims4_lara.py'),
        path.join(server.config.root, 'scripts/sims4_pipeline/extract_sims4_real_sim.py'),
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_textures.py'),
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_ondemand_worker.py'),
      ];
      const wwPropSources = [
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_ww_props.py'),
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_objects.py'),
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_textures.py'),
        path.join(server.config.root, 'scripts/sims4_pipeline/sims4_ondemand_worker.py'),
      ];
      const maxMtimeMs = async (files: string[]) => Math.max(...(await Promise.all(files.map(file => stat(file)))).map(s => s.mtimeMs));
      const getObjectVersion = () => maxMtimeMs(objectSources);
      const getWwPropVersion = () => maxMtimeMs(wwPropSources);
      const getPlacementVersion = () => maxMtimeMs(placementSources);

      const animationManifestSources = {
        hug: ['src/features/sims4-comparison/sims4StandingHugs.json', 'scripts/sims4_pipeline/sims4_asm.py'],
        domestic: ['src/features/sims4-comparison/sims4DomesticClips.json', 'scripts/sims4_pipeline/sims4_domestic.py'],
      };

      server.httpServer?.once('close', () => {
        worker?.dispose();
        worker = null;
      });

      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split('?')[0] !== CLOTHING_INDEX_URL || req.method !== 'GET') return next();
        try {
          // Use the same index snapshot for the category order and the asset URLs.
          const indexFile = await open(clothingPath);
          try {
            const revision = clothingRevision(await indexFile.stat({ bigint: true }));
            const { items, counts } = JSON.parse(await indexFile.readFile('utf8')) as {
              items: Record<string, [string, ...unknown[]][]>;
              counts: Record<string, number>;
            };
            const categories = Object.fromEntries(Object.entries(items).map(([category, rows]) =>
              [category, rows.map(([name]) => name)]));
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
            res.end(JSON.stringify({ revision, counts, categories }));
          } finally {
            await indexFile.close();
          }
        } catch (error) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: String(error) }));
        }
      });

      server.middlewares.use(CACHE_PREFIX, async (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        const requestPath = (req.url || '').split('?')[0].replace(/^\/+/, '');
        const comparison = requestPath.startsWith('comparison/');
        const urlPath = comparison ? requestPath.slice('comparison/'.length) : requestPath;
        const isCuddleManifest = urlPath === CUDDLE_MANIFEST;
        const isHugManifest = urlPath === HUG_MANIFEST;
        const isDomesticManifest = urlPath === DOMESTIC_MANIFEST;
        const isManifest = isCuddleManifest || isHugManifest || isDomesticManifest;
        const objMatch = SAFE_OBJECT_FILE_RE.exec(urlPath);
        const objAnimMatch = SAFE_OBJANIM_FILE_RE.exec(urlPath);
        const wwPropObjMatch = SAFE_WW_PROP_OBJ_RE.exec(urlPath);
        const wwPropAnimMatch = SAFE_WW_PROP_ANIM_RE.exec(urlPath);
        const outfitPath = OUTFIT_CACHE_PATH_RE.exec(urlPath);
        const outfitMatch = outfitPath && (SAFE_OUTFIT_FILE_RE.exec(outfitPath[2]) ?? SAFE_LARA_OUTFIT_FILE_RE.exec(outfitPath[2]));
        const wwMatch = SAFE_WW_FILE_RE.exec(urlPath);
        const wwPlacementMatch = SAFE_WW_PLACEMENT_FILE_RE.exec(urlPath);
        const placementMatch = objMatch || objAnimMatch || wwPropObjMatch || wwPropAnimMatch || urlPath.startsWith('outfit_') ? null : wwPlacementMatch ?? SAFE_PLACEMENT_FILE_RE.exec(urlPath);
        const clipMatch = objMatch || objAnimMatch || wwPropObjMatch || wwPropAnimMatch || placementMatch || urlPath.startsWith('outfit_') ? null : wwMatch ?? SAFE_CLIP_FILE_RE.exec(urlPath);
        if (comparison && (isManifest || (!clipMatch && !placementMatch) || wwMatch || wwPlacementMatch)) return next();
        if (!isManifest && !objMatch && !objAnimMatch && !wwPropObjMatch && !wwPropAnimMatch && !outfitMatch && !clipMatch && !placementMatch) return next();

        const targetKey = wwPropAnimMatch
          ? decodeURIComponent(wwPropAnimMatch[2])
          : wwPropObjMatch?.[1] ?? objAnimMatch?.[2] ?? objMatch?.[1] ?? outfitMatch?.[1] ?? placementMatch?.[1] ?? clipMatch?.[1] ?? urlPath;
        const objectKey = wwPropAnimMatch?.[1] ?? wwPropObjMatch?.[1] ?? objAnimMatch?.[1];
        const mode: ConversionMode = isDomesticManifest ? 'domestic' : isHugManifest ? 'hug' : isCuddleManifest ? 'cuddle' : wwPropAnimMatch
          ? 'wwpropanim'
          : wwPropObjMatch
            ? 'wwprop'
            : objAnimMatch
              ? 'objanim'
              : objMatch
                ? 'object'
                : outfitMatch
                  ? 'outfit'
                  : placementMatch
                    ? 'placement'
                    : clipMatch![2] === '.aurig'
                      ? 'aurig'
                      : clipMatch![2] === '.alrig'
                        ? 'alrig'
                        : 'mixamo';
        const mixamoCache = targetKey.startsWith('a2a_bed_') ? BED_MULTI_ACTOR_CACHE_VERSION : MIXAMO_CACHE_VERSION;
        const baseDir = comparison ? path.join(cacheDir, 'comparison') : cacheDir;
        const outputDir = mode === 'mixamo' && !wwMatch ? path.join(baseDir, mixamoCache) : baseDir;
        const safeRelPath = wwPropAnimMatch
          ? `ww/props/anim_${wwPropAnimMatch[1]}/${encodeURIComponent(decodeURIComponent(wwPropAnimMatch[2]))}.glb`
          : urlPath;
        const outPath = path.join(outputDir, safeRelPath);

        let cacheHit = false;
        try {
          if (mode === 'hug' || mode === 'domestic') {
            cacheHit = (await stat(outPath)).mtimeMs >= await maxMtimeMs(
              animationManifestSources[mode].map(file => path.join(server.config.root, file)));
          } else if (mode === 'object' || mode === 'objanim') {
            cacheHit = (await stat(outPath)).mtimeMs >= await getObjectVersion();
          } else if (mode === 'wwprop' || mode === 'wwpropanim') {
            cacheHit = (await stat(outPath)).mtimeMs >= await getWwPropVersion();
          } else if (mode === 'placement') {
            cacheHit = (await stat(outPath)).mtimeMs >= await getPlacementVersion();
          } else if (mode === 'outfit') {
            cacheHit = (await stat(outPath)).mtimeMs >= await maxMtimeMs(outfitSources);
          } else if (wwMatch && mode === 'aurig') {
            const cached = await stat(outPath);
            const rawPath = path.join(server.config.root, 'sources_backup/wickedwhims/clips', `${targetKey}.clip`);
            // Eager imports can provide a GLB without retaining the original CLIP.
            const source = await stat(rawPath).catch((error: NodeJS.ErrnoException) => {
              if (error.code !== 'ENOENT') throw error;
            });
            cacheHit = !source || cached.mtimeMs >= Math.max(source.mtimeMs, await maxMtimeMs(animationClipSources));
          } else if (comparison && (mode === 'aurig' || mode === 'alrig' || mode === 'mixamo')) {
            cacheHit = (await stat(outPath)).mtimeMs >= await maxMtimeMs(animationClipSources);
          } else {
            await access(outPath);
            cacheHit = !isCuddleManifest || cuddleExtracted;
          }
        } catch {
          // Cache miss -> generate on demand
        }

        if (!cacheHit) {
          let job = inflight.get(outPath);
          if (!job) {
            job = (async () => {
              const revision = outfitPath?.[1];
              if (revision && revision !== clothingRevision(await stat(clothingPath, { bigint: true }))) {
                throw new Error(STALE_OUTFIT);
              }
              await mkdir(path.dirname(outPath), { recursive: true });
              await worker!.convert(targetKey, mode, outPath, comparison, revision, objectKey);
              if (isCuddleManifest) cuddleExtracted = true;
            })().finally(() => {
              inflight.delete(outPath);
            });
            inflight.set(outPath, job);
          }

          try {
            await job;
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            const isMissing = message.includes('Unknown Sims 4 clip')
              || message.includes('No Sims 4 object indexed')
              || message.includes('No MODL resource in WW prop package')
              || message.includes('No RIG resource in WW prop package');
            const status = isMissing ? 404 : message === STALE_OUTFIT ? 409 : 500;
            res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: message }));
            return;
          }
        }

        // Serve directly instead of calling next() because Vite's sirv public
        // middleware misses files newly created during the same request.
        try {
          const bytes = await readFile(outPath);
          res.writeHead(200, {
            'Content-Type': (isManifest || mode === 'placement') ? 'application/json; charset=utf-8' : 'model/gltf-binary',
            'Content-Length': String(bytes.byteLength),
            'Cache-Control': 'no-cache',
          });
          res.end(req.method === 'HEAD' ? undefined : bytes);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: message }));
        }
      });

      const styleWorker = worker;
      function createStyleCache(revision: string) {
        return {
          revision,
          catalog: undefined as Promise<Buffer> | undefined,
          previews: new Map<string, Buffer>(),
          pending: new Map<string, Promise<Buffer>>(),
          bytes: 0,
        };
      }
      let styleCache = createStyleCache('');

      async function readStyle(mode: StyleMode, key: string) {
        const directory = await mkdtemp(path.join(tmpdir(), 'room-sims-style-'));
        const output = path.join(directory, 'resource');
        try {
          await styleWorker.convert(key, mode, output, false);
          return await readFile(output);
        } finally {
          await rm(directory, { recursive: true, force: true });
        }
      }

      function readStylePreview(cache: typeof styleCache, key: string) {
        const cached = cache.previews.get(key);
        if (cached) {
          cache.previews.delete(key);
          cache.previews.set(key, cached);
          return cached;
        }
        const pending = cache.pending.get(key);
        if (pending) return pending;

        const generation = readStyle('style-preview', key).then(bytes => {
          if (bytes.length <= STYLE_PREVIEW_CACHE_BYTES) {
            for (const [oldKey, oldBytes] of cache.previews) {
              if (cache.bytes + bytes.length <= STYLE_PREVIEW_CACHE_BYTES) break;
              cache.previews.delete(oldKey);
              cache.bytes -= oldBytes.length;
            }
            cache.previews.set(key, bytes);
            cache.bytes += bytes.length;
          }
          return bytes;
        }).finally(() => cache.pending.delete(key));
        cache.pending.set(key, generation);
        return generation;
      }

      server.middlewares.use('/api/sims4-styles', async (req, res, next) => {
        if (req.method !== 'GET' || !req.url) return next();
        const isCatalog = req.url === '/catalog.json';
        const thumbnail = STYLE_THUMBNAIL_RE.exec(req.url)?.[1];
        const preview = STYLE_PREVIEW_RE.exec(req.url)?.[1];
        if (!isCatalog && !thumbnail && !preview) return next();
        try {
          const revision = styleWorker.getRevision();
          if (revision !== styleCache.revision) styleCache = createStyleCache(revision);
          const cache = styleCache;
          let bytes: Buffer;
          let contentType: string;
          if (isCatalog) {
            cache.catalog ??= readStyle('style-catalog', '').catch(error => {
              cache.catalog = undefined;
              throw error;
            });
            bytes = await cache.catalog;
            contentType = 'application/json; charset=utf-8';
          } else if (thumbnail) {
            bytes = await readStyle('style-thumbnail', thumbnail);
            contentType = 'image/png';
          } else {
            bytes = await readStylePreview(cache, preview!);
            contentType = 'model/gltf-binary';
          }
          res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Length': bytes.length,
            'Cache-Control': thumbnail ? 'private, max-age=3600' : 'no-cache',
          });
          res.end(bytes);
        } catch (error) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
        }
      });
    },
  };
}
