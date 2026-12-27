const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { load } = require('../support/load-ts.cjs');

const CONNECTION_PATH = path.resolve(__dirname, '../../src/features/home-assistant/connection.ts');
const AIR_PERFORMER_PATH = path.resolve(__dirname, '../../src/features/home-assistant/airPerformer.ts');
const CECOTEC_HEATER_PATH = path.resolve(__dirname, '../../src/features/home-assistant/cecotecHeater.ts');
const APPLIANCES_PATH = path.resolve(__dirname, '../../src/features/home-assistant/appliances.ts');
const NAME_COMPARISON_PATH = path.resolve(__dirname, '../../src/features/home-assistant/nameComparison.ts');

function createStorage() {
  const store = new Map();
  return {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
    clear: () => store.clear(),
  };
}

function createFakeStore(initializer) {
  let state;
  const listeners = new Set();
  const setState = partial => {
    const patch = typeof partial === 'function' ? partial(state) : partial;
    state = { ...state, ...patch };
    for (const listener of listeners) listener(state);
  };
  const getState = () => state;
  state = initializer(setState, getState);
  const hook = selector => (selector ? selector(state) : state);
  hook.getState = getState;
  hook.setState = setState;
  hook.subscribe = listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return hook;
}

function setupBrowserEnv({ href = 'https://dinatih.org/?ha=1', topSame = true, opener = null, referrer = '' } = {}) {
  const listeners = new Map();
  const storage = createStorage();
  const parentMessages = [];
  let currentHref = href;
  const parentWindow = topSame ? null : {
    postMessage: (msg, targetOrigin) => parentMessages.push({ msg, targetOrigin }),
  };
  const mockWindow = {
    location: null,
    self: null,
    top: topSame ? null : parentWindow,
    parent: topSame ? null : parentWindow,
    opener,
    history: {
      state: null,
      replaceState: (_state, _title, nextUrl) => {
        currentHref = typeof nextUrl === 'string' ? nextUrl : nextUrl.toString();
        mockWindow.location = new URL(currentHref);
      },
    },
    closed: false,
    close: () => { mockWindow.closed = true; },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: event => {
      for (const fn of listeners.get(event.type) ?? []) fn(event);
    },
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    open: () => null,
    crypto: globalThis.crypto,
  };
  mockWindow.self = mockWindow;
  if (topSame) {
    mockWindow.top = mockWindow;
    mockWindow.parent = mockWindow;
  }
  mockWindow.location = new URL(currentHref);

  globalThis.window = mockWindow;
  globalThis.location = mockWindow.location;
  globalThis.sessionStorage = storage;
  globalThis.document = { referrer };
  return { mockWindow, storage, parentWindow, parentMessages };
}

async function loadConnectionModule(haOverrides = {}) {
  const ha = await import('home-assistant-js-websocket');
  const airPerformer = load(AIR_PERFORMER_PATH, {});
  const cecotecHeater = load(CECOTEC_HEATER_PATH, {});
  const appliances = load(APPLIANCES_PATH, { './airPerformer': airPerformer, './cecotecHeater': cecotecHeater });
  const nameComparison = load(NAME_COMPARISON_PATH, {});
  return load(
    CONNECTION_PATH,
    {
      zustand: { create: createFakeStore },
      './nameComparison': nameComparison,
      './appliances': appliances,
      'home-assistant-js-websocket': { ...ha, ...haOverrides },
    },
    source => source.replace(/if \(import\.meta\.hot\).*$/m, ''),
  );
}

test('completeHomeAssistantPopupCallback relays auth code to opener with exact origin and detects orphaned popup callbacks', async () => {
  const posted = [];
  const { mockWindow } = setupBrowserEnv({
    href: 'https://dinatih.org/?ha=1&auth_callback=1&ha_popup=1&code=abc123&state=xyz789',
    opener: { postMessage: (msg, targetOrigin) => posted.push({ msg, targetOrigin }) },
  });
  const { completeHomeAssistantPopupCallback } = await loadConnectionModule();
  assert.equal(completeHomeAssistantPopupCallback(), 'relayed');
  assert.deepEqual(posted, [{
    msg: { type: 'room3d:ha-oauth-callback', code: 'abc123', state: 'xyz789' },
    targetOrigin: 'https://dinatih.org',
  }]);
  assert.equal(mockWindow.closed, true);

  // Orphaned popup callback (e.g. mobile WebView opened Chrome without window.opener)
  const orphaned = setupBrowserEnv({
    href: 'https://dinatih.org/?ha=1&auth_callback=1&ha_popup=1&code=abc123&state=xyz789',
    opener: null,
  });
  assert.equal(completeHomeAssistantPopupCallback(), 'orphaned');
  assert.equal(orphaned.mockWindow.location.search, '?ha=1');

  // Normal top-level redirect without ha_popup is left untouched for getAuth()
  setupBrowserEnv({
    href: 'https://dinatih.org/?auth_callback=1&code=abc123&state=xyz789',
    opener: null,
  });
  assert.equal(completeHomeAssistantPopupCallback(), null);

  setupBrowserEnv({ href: 'https://dinatih.org/?ha=1' });
  assert.equal(completeHomeAssistantPopupCallback(), null);
});

test('resumeHomeAssistant clears stale enabled flag instead of erroring when no token or callback exists', async () => {
  const { storage } = setupBrowserEnv({ href: 'http://localhost:5173/' });
  storage.setItem('room3d.ha.enabled', '1');
  const { resumeHomeAssistant, useHomeAssistant } = await loadConnectionModule();

  resumeHomeAssistant();
  assert.equal(storage.getItem('room3d.ha.enabled'), null);
  assert.equal(useHomeAssistant.getState().enabled, false);
  assert.equal(useHomeAssistant.getState().status, 'disconnected');
});

test('embedded iframe connects via OAuth popup without navigating the iframe', async () => {
  const { mockWindow, storage } = setupBrowserEnv({
    href: 'https://dinatih.org/?ha=1&projection=ortho',
    topSame: false,
  });
  const ha = await import('home-assistant-js-websocket');
  let createdConnection = false;
  const connMod = await loadConnectionModule({
    getAuth: async opts => {
      const query = new URLSearchParams(mockWindow.location.search);
      assert.equal(query.get('auth_callback'), '1');
      assert.equal(query.get('code'), 'popup-code');
      const decodedState = JSON.parse(Buffer.from(query.get('state'), 'base64').toString('utf8'));
      const storedState = JSON.parse(storage.getItem(`hass_oauth_state_${decodedState.nonce}`));
      assert.equal(storedState.state, query.get('state'));
      assert.ok(storedState.codeVerifier);
      const data = {
        hassUrl: opts.hassUrl,
        clientId: 'https://dinatih.org/',
        access_token: 'tok',
        refresh_token: 'ref',
        expires_in: 1800,
        expires: Date.now() + 1800_000,
      };
      opts.saveTokens(data);
      return new ha.Auth(data, opts.saveTokens);
    },
    createConnection: async () => {
      createdConnection = true;
      return {
        connected: true,
        close: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        subscribeEvents: async () => () => {},
      };
    },
  });

  // Case 1: browser blocks popup -> immediate clear error
  mockWindow.open = () => null;
  await connMod.connectHomeAssistant('https://ha.dinatih.org');
  assert.equal(connMod.useHomeAssistant.getState().status, 'error');
  assert.match(connMod.useHomeAssistant.getState().error, /Autorise les popups/);
  connMod.disconnectHomeAssistant();

  // Case 2: popup opens, receives authorize URL, and posts back code/state to iframe
  let navigatedUrl = '';
  const popup = {
    closed: false,
    location: {
      set href(value) {
        navigatedUrl = value;
        const parsed = new URL(value);
        queueMicrotask(() => {
          mockWindow.dispatchEvent({
            type: 'message',
            origin: 'https://dinatih.org',
            source: popup,
            data: {
              type: 'room3d:ha-oauth-callback',
              code: 'popup-code',
              state: parsed.searchParams.get('state'),
            },
          });
        });
      },
      get href() { return navigatedUrl; },
    },
    close: () => { popup.closed = true; },
  };
  mockWindow.open = () => popup;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    if (String(url).endsWith('/.well-known/oauth-authorization-server')) {
      return { ok: true, json: async () => ({ code_challenge_methods_supported: ['S256'] }) };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  try {
    await connMod.connectHomeAssistant('https://ha.dinatih.org');
  } finally {
    globalThis.fetch = origFetch;
  }

  assert.equal(createdConnection, true);
  assert.match(navigatedUrl, /^https:\/\/ha\.dinatih\.org\/auth\/authorize\?/);
  const authUrl = new URL(navigatedUrl);
  assert.equal(authUrl.searchParams.get('client_id'), 'https://dinatih.org/');
  assert.equal(authUrl.searchParams.get('redirect_uri'), 'https://dinatih.org/?ha=1&projection=ortho&auth_callback=1&ha_popup=1');
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  const saved = JSON.parse(storage.getItem('room3d.ha.auth'));
  assert.equal(saved.access_token, 'tok');
  assert.equal(saved.hassUrl, 'https://ha.dinatih.org');
  assert.equal(mockWindow.location.search, '?ha=1&projection=ortho');
  connMod.disconnectHomeAssistant();
});

test('embedded iframe auto-connects via parent HA bridge without popup or OAuth', async () => {
  const { mockWindow, parentWindow, parentMessages } = setupBrowserEnv({
    href: 'https://dinatih.org/?ha=1',
    topSame: false,
    referrer: 'https://ha.dinatih.org/dashboard-maison/vue-3d',
  });
  const connMod = await loadConnectionModule();

  connMod.resumeHomeAssistant();
  assert.equal(parentMessages.length, 1);
  assert.equal(parentMessages[0].targetOrigin, 'https://ha.dinatih.org');
  assert.equal(parentMessages[0].msg.type, 'room3d:ha-bridge-ready');
  assert.ok(parentMessages[0].msg.entityIds.includes('light.entree_entree'));

  // Wrong origin message must be ignored
  mockWindow.dispatchEvent({
    type: 'message',
    origin: 'https://evil.example',
    source: parentWindow,
    data: { type: 'room3d:ha-bridge-state', hassUrl: 'https://evil.example', connected: true, entities: {} },
  });
  assert.equal(connMod.useHomeAssistant.getState().enabled, false);

  // Trusted parent state connects immediately
  mockWindow.dispatchEvent({
    type: 'message',
    origin: 'https://ha.dinatih.org',
    source: parentWindow,
    data: {
      type: 'room3d:ha-bridge-state',
      hassUrl: 'https://ha.dinatih.org',
      connected: true,
      entities: {
        'light.entree_entree': {
          entity_id: 'light.entree_entree',
          state: 'on',
          attributes: { friendly_name: 'Entrée', brightness: 128 },
        },
      },
    },
  });
  assert.equal(connMod.useHomeAssistant.getState().status, 'connected');
  assert.equal(connMod.useHomeAssistant.getState().hassUrl, 'https://ha.dinatih.org');
  assert.equal(connMod.useHomeAssistant.getState().lights.lampCorridor.on, true);

  // Light command goes over bridge postMessage
  const commandPromise = connMod.setHomeAssistantLight('lampCorridor', false);
  const callMsg = parentMessages[1];
  assert.equal(callMsg.targetOrigin, 'https://ha.dinatih.org');
  assert.equal(callMsg.msg.type, 'room3d:ha-bridge-call-service');
  assert.equal(callMsg.msg.domain, 'light');
  assert.equal(callMsg.msg.service, 'turn_off');
  assert.deepEqual(callMsg.msg.serviceData, { entity_id: 'light.entree_entree' });
  mockWindow.dispatchEvent({
    type: 'message',
    origin: 'https://ha.dinatih.org',
    source: parentWindow,
    data: { type: 'room3d:ha-bridge-response', requestId: callMsg.msg.requestId, ok: true, result: null },
  });
  await commandPromise;
  assert.equal(connMod.useHomeAssistant.getState().lights.lampCorridor.pending, false);

  // Disconnecting from panel pauses locally; reconnecting reuses bridge with zero popup
  connMod.disconnectHomeAssistant();
  assert.equal(connMod.useHomeAssistant.getState().enabled, false);
  mockWindow.open = () => { throw new Error('popup must not be opened'); };
  await connMod.connectHomeAssistant('https://ha.dinatih.org');
  assert.equal(connMod.useHomeAssistant.getState().status, 'connected');

  // Registry reads go over allowlisted WS bridge messages
  const regPromise = connMod.loadHomeAssistantRegistries();
  const wsMsgs = parentMessages.slice(2);
  assert.deepEqual(
    wsMsgs.map(m => m.msg.wsType).sort(),
    ['config/area_registry/list', 'config/device_registry/list', 'config/entity_registry/list'],
  );
  for (const m of wsMsgs) {
    mockWindow.dispatchEvent({
      type: 'message',
      origin: 'https://ha.dinatih.org',
      source: parentWindow,
      data: { type: 'room3d:ha-bridge-response', requestId: m.msg.requestId, ok: true, result: [] },
    });
  }
  const registries = await regPromise;
  assert.deepEqual(registries, { devices: [], entities: [], areas: [] });

  connMod.stopHomeAssistant();
});

test('room3d-keepalive-card validates origin/source, forwards tracked entities, and allowlists WS calls', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const cardSource = fs.readFileSync(
    path.resolve(__dirname, '../../home-assistant/room3d-keepalive-card.js'),
    'utf8',
  );

  const messageListeners = [];
  const iframePosted = [];
  const wsCalls = [];
  const serviceCalls = [];
  const fakeIframe = {
    src: '',
    style: {},
    contentWindow: { postMessage: (msg, origin) => iframePosted.push({ msg, origin }) },
    addEventListener: () => {},
  };
  const fakeHost = {
    dataset: {},
    style: {},
    isConnected: true,
    appendChild: () => {},
  };
  const fakeLayer = {
    appendChild: () => {},
  };
  const fakeHa = {
    hass: {
      connected: true,
      auth: { data: { hassUrl: 'https://ha.dinatih.org' } },
      states: {
        'light.entree_entree': { entity_id: 'light.entree_entree', state: 'on', attributes: {} },
        'camera.salon': { entity_id: 'camera.salon', state: 'idle', attributes: {} },
        'sensor.secret_other': { entity_id: 'sensor.secret_other', state: '123', attributes: {} },
      },
      callService: async (domain, service, data) => { serviceCalls.push({ domain, service, data }); },
      callWS: async msg => { wsCalls.push(msg); return [{ id: 'ok' }]; },
    },
    shadowRoot: { querySelector: () => fakeLayer },
  };
  const definedCards = new Map();
  const sandbox = {
    URL,
    Promise,
    Set,
    Map,
    Date,
    Object,
    Array,
    String,
    Error,
    Number,
    parseFloat,
    Math,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => '0' }),
    HTMLElement: class {
      constructor() {
        this.shadowRoot = {
          innerHTML: '',
          childElementCount: 0,
          querySelector: sel => {
            if (sel === '.title-text') return { textContent: '' };
            if (sel === '.reload-btn') return { addEventListener: () => {}, classList: { toggle: () => {} } };
            if (sel === '.viewport-slot') return { getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300, bottom: 300 }) };
            return null;
          },
        };
        this.isConnected = true;
        this.style = { setProperty: () => {} };
      }
      attachShadow() { return this.shadowRoot; }
      getBoundingClientRect() { return { left: 0, top: 0, width: 400, height: 300, bottom: 300 }; }
    },
    customElements: {
      get: tag => definedCards.get(tag),
      define: (tag, cls) => definedCards.set(tag, cls),
    },
    document: {
      body: fakeLayer,
      querySelector: sel => (sel === 'home-assistant' ? fakeHa : null),
      createElement: tag => (tag === 'iframe' ? fakeIframe : fakeHost),
    },
    window: {
      location: { href: 'https://ha.dinatih.org/dashboard-maison/vue-3d', origin: 'https://ha.dinatih.org' },
      innerHeight: 800,
      customCards: [],
      addEventListener: (type, fn) => { if (type === 'message') messageListeners.push(fn); },
      removeEventListener: () => {},
      dispatchEvent: () => {},
      history: { pushState: () => {} },
    },
  };
  vm.runInNewContext(cardSource, sandbox);

  const CardClass = definedCards.get('room3d-keepalive-card');
  const card = new CardClass();
  card.setConfig({ url: 'https://dinatih.org/?ha=1', title: 'Room 3D' });

  const dispatchFromIframe = (data, origin = 'https://dinatih.org', source = fakeIframe.contentWindow) => {
    for (const fn of messageListeners) fn({ data, origin, source });
  };

  // Ignored when origin or source does not match (ignore the initial host-visibility message)
  dispatchFromIframe({ type: 'room3d:ha-bridge-ready', entityIds: ['light.entree_entree'] }, 'https://evil.example');
  dispatchFromIframe({ type: 'room3d:ha-bridge-ready', entityIds: ['light.entree_entree'] }, 'https://dinatih.org', {});
  assert.equal(iframePosted.filter(m => m.msg.type === 'room3d:ha-bridge-state').length, 0);

  // Ready subscribes and immediately pushes only requested entities + cameras
  dispatchFromIframe({ type: 'room3d:ha-bridge-ready', entityIds: ['light.entree_entree'] });
  const stateMsg = iframePosted.find(m => m.msg.type === 'room3d:ha-bridge-state');
  assert.ok(stateMsg);
  assert.equal(stateMsg.origin, 'https://dinatih.org');
  assert.deepEqual(Object.keys(stateMsg.msg.entities).sort(), ['camera.salon', 'light.entree_entree']);

  // Disallowed WS command is rejected explicitly
  dispatchFromIframe({ type: 'room3d:ha-bridge-call-ws', requestId: 'ws-bad', wsType: 'auth/sign_path' });
  await new Promise(resolve => setImmediate(resolve));
  const badResp = iframePosted.find(m => m.msg.requestId === 'ws-bad');
  assert.equal(badResp.msg.ok, false);
  assert.equal(wsCalls.length, 0);

  // Allowed WS command and service call succeed
  dispatchFromIframe({ type: 'room3d:ha-bridge-call-ws', requestId: 'ws-ok', wsType: 'config/area_registry/list' });
  dispatchFromIframe({
    type: 'room3d:ha-bridge-call-service',
    requestId: 'svc-ok',
    domain: 'light',
    service: 'turn_on',
    serviceData: { entity_id: 'light.entree_entree' },
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(iframePosted.find(m => m.msg.requestId === 'ws-ok').msg.ok, true);
  assert.equal(iframePosted.find(m => m.msg.requestId === 'svc-ok').msg.ok, true);
  assert.equal(wsCalls.length, 1);
  assert.equal(wsCalls[0].type, 'config/area_registry/list');
  assert.deepEqual(serviceCalls, [{ domain: 'light', service: 'turn_on', data: { entity_id: 'light.entree_entree' } }]);
});
