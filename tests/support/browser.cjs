const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const assert = require('node:assert/strict');
const { instrumentController } = require('./instrument-controller.cjs');
const launch = require('../../scripts/browser-test-options.cjs');
const { createProgress, PROGRESS_INTERVAL_MS } = require('./progress.cjs');
const { hostMetrics } = require('./host-metrics.cjs');
require('./load-ts.cjs');
const { CHARACTERS } = require('../../src/features/scene/characterConfig.ts');
const { BASE_SIM_IDS, getVisibleSims } = require('../../src/features/scene/sims4/autonomy/simInfo.ts');
// Deadline runs in Node: a frozen page cannot prevent reporting or teardown.
exports.deadline = async (work, ms, message) => {
    let timer;
    try {
        return await Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(Error(message)), ms); })]);
    }
    finally {
        clearTimeout(timer);
    }
};
exports.closeResources = async (browser, server) => {
    try {
        if (browser) {
            try {
                await exports.deadline(browser.close(), 5000, 'Browser teardown timeout');
            }
            catch (error) {
                browser.process()?.kill('SIGKILL');
                throw error;
            }
        }
    }
    finally {
        if (server) {
            try { await exports.deadline(server.close(), 5000, 'Vite teardown timeout'); }
            catch (error) { server.httpServer?.closeAllConnections(); throw error; }
        }
    }
};
exports.withBrowser = async (fixture, exercise) => {
    const progress = createProgress(fixture.id);
    progress(`Passage ${fixture.campaignStep ?? 1}/${fixture.campaignTotal ?? 1} — ${fixture.behavior}`);
    const directory = path.join(process.env.ROOM_TEST_RESULTS, fixture.id);
    fs.mkdirSync(directory, { recursive: true });
    const result = { commit: process.env.ROOM_TEST_COMMIT, dirty: process.env.ROOM_TEST_DIRTY === 'true', id: fixture.id, configuration: fixture, status: 'running', errors: [], logs: [],
        environment: { platform: os.platform(), release: os.release(), arch: os.arch(), cpus: os.cpus(), memoryBytes: os.totalmem(), node: process.version },
        reproduction: fixture.reproduction ?? `npm run test:${process.env.ROOM_TEST_SUITE === 'perf' ? 'perf' : 'studio'} -- --case=${fixture.configurationId ?? fixture.id}${process.argv.includes('--hardware-gpu') ? ' --hardware-gpu' : ''}` };
    const save = () => fs.writeFileSync(path.join(directory, 'result.json'), JSON.stringify(result, null, 2));
    let browser, server, heartbeat, loadingProgress, cacheDir, debuggerSession, startupProfiler, closing = false, lastHeartbeat = Date.now();
    const start = performance.now();
    let rejectBrowser;
    const browserFailure = new Promise((_, reject) => { rejectBrowser = reject; });
    // The rejection may arrive during browser setup, before the race is attached.
    browserFailure.catch(() => { });
    save();
    try {
        const baseCount = Math.min(fixture.count, BASE_SIM_IDS.length);
        const extraCharacters = fixture.count > BASE_SIM_IDS.length;
        const visibleIds = new Set(getVisibleSims(baseCount > 0, baseCount, extraCharacters));
        const expectedCharacters = CHARACTERS.filter(({ id }) => visibleIds.has(id)).map(({ id, name, path }) => ({ id, name, path }));
        assert.equal(expectedCharacters.length, fixture.count, 'Unsupported character count');
        if (process.env.ROOM_TEST_SUITE === 'perf') result.hostAtStart = await hostMetrics();
        progress('Démarrage du serveur Vite…');
        const { createServer } = await import('vite');
        // Vite treats port 0 as its default port; ask the OS for a free port first.
        const probe = net.createServer();
        await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
        const port = probe.address().port;
        await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
        cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'room-3d-vite-'));
        server = await createServer({
            cacheDir,
            server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
            plugins: [{ name: 'test-executed-instructions', enforce: 'pre', transform(source, id) {
                        if (fixture.captureStartup && ['/src/features/scene/items/Laptop.tsx', '/src/features/scene/items/prepareLaptopScene.ts'].some(file => id.split('?')[0].endsWith(file))) {
                            const clone = 'const c = scene.clone(true);';
                            if (source.includes(clone)) return { code: source.replace(clone, '(window as any).__laptopPreparations = ((window as any).__laptopPreparations ?? 0) + 1;\n' + clone), map: null };
                        }
                        if (fixture.originalLightShader && id.split('?')[0].endsWith('/src/features/scene/utils/zeroEnergyLights.ts')) {
                            const install = 'ShaderChunk.lights_fragment_begin = optimizeDirectLightShader(originalDirectLightShader);';
                            assert(source.includes(install), 'Zero-energy shader diagnostic no longer matches source');
                            return { code: source.replace(install, ''), map: null };
                        }
                        if (fixture.originalSceneGlass && id.split('?')[0].endsWith('/src/features/scene/utils/useSceneGlass.ts')) {
                            const effect = 'optimized ? simplifySceneGlass(root) : undefined';
                            assert(source.includes(effect), 'Scene glass diagnostic no longer matches source');
                            return { code: source.replace(effect, 'undefined'), map: null };
                        }
                        if (fixture.retainLoaderParser && id.split('?')[0].endsWith('/src/features/scene/useGLTFClone.ts')) {
                            const cleanup = 'delete (gltf as { parser?: unknown }).parser;';
                            assert(source.includes(cleanup), 'Parser retention diagnostic no longer matches source');
                            return { code: source.replace(cleanup, ''), map: null };
                        }
                        if (fixture.sceneModels === 'original' && id.split('?')[0].endsWith('/src/features/scene/sceneModelPaths.ts'))
                            return { code: 'export function sceneModelPath(path: string): string { return path; }', map: null };
                        if (fixture.fixedEnvironment && id.split('?')[0].endsWith('/src/features/scene/simulationTime.ts')) {
                            const fixedMinutes = (fixture.fixedEnvironment.hour - 8 + 24) % 24 * 60;
                            assert(source.includes('export const simulationClock = { minutes: 0,') && source.includes('export function advanceSimulationClock(seconds: number, limit = Infinity) {'), 'Clock instrumentation no longer matches source');
                            return { code: source
                                .replace('export const simulationClock = { minutes: 0,', `export const simulationClock = { minutes: ${fixedMinutes},`)
                                .replace('export function advanceSimulationClock(seconds: number, limit = Infinity) {', 'export function advanceSimulationClock(seconds: number, limit = Infinity) { return;'), map: null };
                        }
                        if (!fixture.fixedEnvironment && id.split('?')[0].endsWith('/src/features/scene/sims4/autonomy/simController.ts'))
                            return { code: instrumentController(source), map: null };
                    } }],
        });
        await server.listen();
        await server.watcher.close();
        const address = server.httpServer.address();
        const gpuArgs = process.argv.includes('--hardware-gpu') || (process.platform === 'linux' && !fixture.softwareRendering)
            ? ['--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--disable-vulkan-surface']
            : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
        progress('Lancement de Chromium headless et vérification du GPU…');
        browser = await launch({ args: ['--no-sandbox', ...gpuArgs], protocolTimeout: fixture.readinessTimeoutMs + fixture.timeoutMs });
        result.browser = await browser.version();
        browser.process().stderr?.on('data', chunk => fs.appendFileSync(path.join(directory, 'chromium.log'), chunk));
        browser.process().stdout?.on('data', chunk => fs.appendFileSync(path.join(directory, 'chromium.log'), chunk));
        const system = await browser.target().createCDPSession();
        result.gpu = await system.send('SystemInfo.getInfo');
        if (fixture.fixedEnvironment && (!result.gpu.gpu.devices.length || /swiftshader|llvmpipe|software/i.test(JSON.stringify(result.gpu.gpu.devices))))
            throw Error('Performance reference requires a verified hardware GPU; software rendering is not comparable');
        const page = await browser.newPage();
        if (fixture.captureStartup) {
            await page.evaluateOnNewDocument(require('./startup-metrics.cjs').installStartupMetrics);
            startupProfiler = await page.createCDPSession();
            await startupProfiler.send('Profiler.enable');
            await startupProfiler.send('Profiler.start');
        }
        const fail = error => { if (closing) return; result.errors.push(error.stack ?? String(error)); save(); rejectBrowser(Error(String(error))); };
        const blockedExternalUrls = new Set();
        if (fixture.localResourcesOnly) {
            await page.setRequestInterception(true);
            page.on('request', request => {
                const url = new URL(request.url());
                if (['http:', 'https:'].includes(url.protocol) && !['localhost', '127.0.0.1'].includes(url.hostname)) {
                    blockedExternalUrls.add(request.url());
                    result.logs.push({ type: 'blocked-external-request', text: request.url() });
                    void request.abort('blockedbyclient').catch(fail);
                } else void request.continue().catch(fail);
            });
        }
        if (fixture.captureReadPixels) await page.evaluateOnNewDocument(() => {
            window.__testReadPixels = [];
            for (const Type of [WebGLRenderingContext, WebGL2RenderingContext]) {
                const read = Type.prototype.readPixels;
                Type.prototype.readPixels = function (...args) {
                    const entry = { at: performance.now(), width: args[2], height: args[3], stack: new Error().stack };
                    try { return read.apply(this, args); }
                    finally { entry.durationMs = performance.now() - entry.at; window.__testReadPixels.push(entry); }
                };
            }
        });
        if (fixture.captureFreezeStack) {
            debuggerSession = await page.createCDPSession();
            const scripts = new Map();
            debuggerSession.on('Debugger.scriptParsed', script => scripts.set(script.scriptId, script.url));
            debuggerSession.on('Debugger.paused', ({ callFrames }) => {
                result.frozenStack = callFrames.map(frame => ({ function: frame.functionName, url: scripts.get(frame.location.scriptId), line: frame.location.lineNumber + 1 }));
                save();
            });
            await debuggerSession.send('Debugger.enable');
        }
        await page.setViewport(fixture.viewport);
        page.on('console', message => {
            result.logs.push({ type: message.type(), text: message.text() });
            if (blockedExternalUrls.has(message.location().url) && message.text().startsWith('Failed to load resource: net::ERR_BLOCKED_BY_CLIENT')) return;
            if (message.type() === 'error') fail(message.text());
        });
        page.on('pageerror', fail);
        page.on('error', fail);
        page.on('response', response => { if (response.status() >= 400)
            fail(`HTTP ${response.status()}: ${response.url()}`); });
        page.on('requestfailed', request => {
            if (closing) return;
            const message = `${request.url()}: ${request.failure()?.errorText}`;
            if (blockedExternalUrls.has(request.url()) && request.failure()?.errorText.startsWith('net::ERR_BLOCKED_BY_CLIENT')) return;
            if (request.failure()?.errorText === 'net::ERR_ABORTED' && fixture.cancelledRequestPaths?.includes(new URL(request.url()).pathname)) {
                result.logs.push({ type: 'expected-request-cancellation', text: message });
                return;
            }
            if (request.resourceType() === 'media' && request.failure()?.errorText === 'net::ERR_ABORTED') {
                result.logs.push({ type: 'media-cancelled', text: message });
            } else fail(message);
        });
        await page.exposeFunction('__testHeartbeat', state => { lastHeartbeat = Date.now(); result.partial = state; save(); });
        if (fixture.fixedEnvironment) await page.evaluateOnNewDocument(date => { Date.now = () => Date.parse(date); }, fixture.fixedEnvironment.date);
        await page.evaluateOnNewDocument(seed => {
            let state = seed;
            Math.random = () => { state = (Math.imul(1664525, state) + 1013904223) >>> 0; return state / 4294967296; };
            window.__testTrace = [];
            const lastInstructions = new Map();
            window.__testRecordInstruction = (actor, instruction) => {
                if (lastInstructions.get(actor) === instruction)
                    return;
                lastInstructions.set(actor, instruction);
                window.__testTrace.push({ at: performance.now(), actor, executedInstruction: instruction ? structuredClone(instruction) : null });
            };
            document.addEventListener('app-log', event => window.__testTrace.push({ at: performance.now(), appLog: event.detail }));
            window.__testFrames = [];
            window.__testLongTasks = [];
            new PerformanceObserver(list => window.__testLongTasks.push(...list.getEntries().map(e => ({ startTime: e.startTime, duration: e.duration })))).observe({ type: 'longtask', buffered: true });
            let last;
            const tick = now => {
                if (last !== undefined)
                    window.__testFrames.push({ at: now, ms: now - last });
                last = now;
                requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
            setInterval(() => {
                window.dispatchEvent(new MouseEvent('mousemove'));
                window.__testHeartbeat({ at: performance.now(), frames: window.__testFrames.length, trace: window.__testTrace, readiness: window.__testReadiness });
            }, 1000);
        }, fixture.seed);
        const work = (async () => {
            const startup = performance.now();
            progress('Chargement des modèles, préparation GPU et attente des personnages…');
            loadingProgress = setInterval(() => {
                const ready = result.partial?.readiness;
                progress(`Chargement en cours — personnages prêts : ${ready ? `${ready.filter(character => character.ready).length}/${fixture.count}` : `en attente/${fixture.count}`} ; frames navigateur : ${result.partial?.frames ?? 0}`);
            }, PROGRESS_INTERVAL_MS);
            const query = new URLSearchParams({
                ...(baseCount !== BASE_SIM_IDS.length && { characterCount: String(baseCount) }),
                ...(extraCharacters && { extraCharacters: '1' }),
                skipIntro: '1', mode: fixture.camera, ...fixture.query,
            });
            await page.goto(`http://127.0.0.1:${address.port}/?${query}`, { waitUntil: 'domcontentloaded', timeout: fixture.readinessTimeoutMs });
            await page.waitForFunction(async (characters) => {
                const { cameraState } = await import('/src/features/scene/cameraState.ts');
                const { furnitureObstacles } = await import('/src/features/scene/sims4/routing/obstacles.ts');
                window.__testReadiness = characters.map(({ id, name }) => {
                    const model = window.__THREE_SCENE__?.getObjectByName(name);
                    let skin = false;
                    model?.traverse(o => { if (o.isSkinnedMesh)
                        skin = true; });
                    const position = cameraState.positions[id];
                    return { id, ready: !!(skin && model.visible && position && !['falling', 'falling-idle', 'pistol-kneel-to-stand'].includes(position.anim)), position };
                });
                return cameraState.isSceneLaunched && !cameraState.isIntroRunning && window.__THREE_GL__ && furnitureObstacles.size > 0 && window.__testReadiness.every(character => character.ready);
            }, { timeout: fixture.readinessTimeoutMs }, expectedCharacters);
            result.startupMs = performance.now() - startup;
            if (startupProfiler) {
                const { profile } = await startupProfiler.send('Profiler.stop');
                const pageAtStop = await page.evaluate(() => performance.now());
                fs.writeFileSync(path.join(directory, 'startup.cpuprofile.json'), JSON.stringify({ pageAtStop, profile }));
                await startupProfiler.detach();
                startupProfiler = undefined;
            }
            clearInterval(loadingProgress);
            progress(`Scène prête après ${(result.startupMs / 1000).toFixed(1)} s`);
            result.loaded = await page.evaluate(async (fixture, characters) => {
                const { useSceneStore } = await import('/src/features/scene/store/useSceneStore.ts');
                const { cameraState } = await import('/src/features/scene/cameraState.ts');
                useSceneStore.getState().setCameraMovement('fix');
                if (fixture.robotSubjects) {
                    const { useRobotVisibility } = await import('/src/features/scene/store/useRobotVisibility.ts');
                    useRobotVisibility.setState({ visible: fixture.robotSubjects });
                }
                if (fixture.fixedEnvironment) {
                    const { useWeather, WEATHER_PHASES } = await import('/src/features/scene/Weather.tsx');
                    useWeather.setState({ automatic: false, ...WEATHER_PHASES[0].weather });
                }
                useSceneStore.setState(s => ({ layers: { ...s.layers, npcCollisions: fixture.collisions, ...fixture.layers } }));
                const ctx = window.__THREE_GL__.getContext(), extension = ctx.getExtension('WEBGL_debug_renderer_info');
                const models = characters.map(({ id, name, path }) => {
                    const root = window.__THREE_SCENE__.getObjectByName(name);
                    let skinnedMeshes = 0;
                    const paths = new Set();
                    root.traverse(o => { if (o.isSkinnedMesh)
                        skinnedMeshes++; if (o.userData.gltfPath)
                        paths.add(o.userData.gltfPath.replace(/^\//, '')); });
                    if (!paths.has(path))
                        throw Error('Wrong loaded model for ' + id + ': ' + [...paths]);
                    return { id, path, loadedPaths: [...paths], skinnedMeshes };
                });
                return { models, renderer: extension ? ctx.getParameter(extension.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER), drawingBuffer: [ctx.drawingBufferWidth, ctx.drawingBufferHeight], layers: useSceneStore.getState().layers, camera: { mode: cameraState.mode, camX: cameraState.camX, camZ: cameraState.camZ, camRY: cameraState.camRY } };
            }, fixture, expectedCharacters);
            save();
            progress(`GPU : ${result.loaded.renderer}`);
            await exports.deadline(exercise(page, result, system, browser), fixture.timeoutMs, `Scenario execution deadline: ${fixture.id}`);
            result.trace = await page.evaluate(() => window.__testTrace);
            assert.deepEqual(result.errors, [], 'Browser errors');
        })();
        heartbeat = setInterval(() => {
            if (Date.now() - lastHeartbeat > fixture.heartbeatTimeoutMs) {
                clearInterval(heartbeat);
                exports.deadline(debuggerSession ? debuggerSession.send('Debugger.pause') : Promise.resolve(), 2000, 'Freeze stack unavailable')
                    .catch(error => { result.freezeCaptureError = String(error); })
                    .finally(() => rejectBrowser(Error(`Page heartbeat absent for ${fixture.heartbeatTimeoutMs} ms`)));
            }
        }, 1000);
        await exports.deadline(Promise.race([work, browserFailure]), fixture.readinessTimeoutMs + fixture.timeoutMs, `Scenario deadline: ${fixture.id}`);
        result.status = 'passed';
        progress('Passage réussi ; fermeture du navigateur et du serveur…');
    }
    catch (error) {
        result.status = 'failed';
        result.error = error.stack ?? String(error);
        progress(`ÉCHEC : ${error.message ?? error}`);
        save();
        if (browser) {
            try {
                const pages = await exports.deadline(browser.pages(), 2000, 'Screenshot unavailable');
                await exports.deadline(pages.at(-1)?.screenshot({ path: path.join(directory, 'failure.png') }), 2000, 'Screenshot timed out');
            }
            catch (captureError) {
                result.captureError = String(captureError);
            }
        }
        throw error;
    }
    finally {
        closing = true;
        clearInterval(heartbeat);
        clearInterval(loadingProgress);
        try {
            await exports.closeResources(browser, server);
        }
        catch (error) {
            result.teardownError = String(error);
            result.status = 'failed';
            throw error;
        }
        finally {
            if (cacheDir) fs.rmSync(cacheDir, { recursive: true });
            result.cleanup = { cacheRemoved: !cacheDir || !fs.existsSync(cacheDir), browserClosed: !browser?.connected, serverClosed: !server?.httpServer?.listening };
            result.durationMs = performance.now() - start;
            save();
        }
    }
    return result;
};
