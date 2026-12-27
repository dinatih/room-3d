import { create } from 'zustand';
import { compareTuyaNames, type NameDevice, type NameEntity, type NameArea } from './nameComparison';
import { APPLIANCES, APPLIANCE_ENTITIES, applianceAvailable, applianceCommand, isApplianceAction, type ApplianceAction } from './appliances';
import { callService, createConnection, genClientId, getAuth, getStates, ERR_INVALID_AUTH } from 'home-assistant-js-websocket';
import type { Connection, HassEntity, AuthData, StateChangedEvent } from 'home-assistant-js-websocket';

export const LIGHTS = {
  lampCorridor: { entity: 'light.entree_entree', label: 'Entrée' },
  lampBath: { entity: 'light.douche_douche', label: 'Salle de bain' },
  lampOn: { entity: 'light.porte', label: 'Lumière Séjour' },
  lampKitchen: { entity: 'light.cuisine_barre', label: 'Barre · Cuisine' },
  lampWindow: { entity: 'light.fenetre', label: 'Lumière Fenêtre' },
  socketGarden: { entity: 'switch.jardin_socket_1', label: 'Jardin Socket 1' },
  lampGardenStrip: { entity: 'light.douche_strip_blanc_jardin', label: 'Strip Blanc Jardin' },
  lampSink: { entity: 'switch.interrupteurs_salle_de_bain_switch_1', label: 'Lumière Lavabo' },
} as const;
export type LightKey = keyof typeof LIGHTS;
export const LIGHT_KEYS = Object.keys(LIGHTS) as LightKey[];
export const isHomeAssistantLight = (key: string): key is LightKey => Object.prototype.hasOwnProperty.call(LIGHTS, key);
const TOKEN_KEY = 'room3d.ha.auth';
const ENABLED_KEY = 'room3d.ha.enabled';
const LINKED_KEY = 'room3d.ha.linked';
const OAUTH_STATE_STORAGE_PREFIX = 'hass_oauth_state_';
const POPUP_OAUTH_MESSAGE = 'room3d:ha-oauth-callback';
const POPUP_CALLBACK_PARAM = 'ha_popup';
const POPUP_CLOSE_GRACE_MS = 300;
const POPUP_POLL_MS = 200;
const BRIDGE_READY = 'room3d:ha-bridge-ready';
const BRIDGE_STATE = 'room3d:ha-bridge-state';
const BRIDGE_CALL_SERVICE = 'room3d:ha-bridge-call-service';
const BRIDGE_CALL_WS = 'room3d:ha-bridge-call-ws';
const BRIDGE_RESPONSE = 'room3d:ha-bridge-response';
const BRIDGE_REQUEST_TIMEOUT_MS = 15_000;
const BRIDGE_ENTITY_IDS = [...new Set([...LIGHT_KEYS.map(key => LIGHTS[key].entity), ...APPLIANCE_ENTITIES])];

class HomeAssistantUserError extends Error {}

export function isEmbeddedFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function getReferrerOrigin(): string | null {
  try {
    return document.referrer ? new URL(document.referrer).origin : null;
  } catch {
    return null;
  }
}

function loadStoredTokens(): AuthData | null {
  try {
    return JSON.parse(sessionStorage.getItem(TOKEN_KEY) ?? 'null') as AuthData | null;
  } catch {
    return null;
  }
}

function base64UrlEncode(value: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < value.length; i += 1) binary += String.fromCharCode(value[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function supportsPkce(hassUrl: string): Promise<boolean> {
  if (!window.crypto?.subtle) return false;
  try {
    const response = await fetch(`${hassUrl}/.well-known/oauth-authorization-server`);
    if (!response.ok) return false;
    const metadata = await response.json() as { code_challenge_methods_supported?: unknown };
    return Array.isArray(metadata.code_challenge_methods_supported) && metadata.code_challenge_methods_supported.includes('S256');
  } catch {
    return false;
  }
}

async function buildAuthorizeRequest(hassUrl: string): Promise<{ url: string; state: string; storageKey: string | null }> {
  const clientId = genClientId();
  const redirect = new URL(window.location.href);
  redirect.hash = '';
  redirect.searchParams.delete('code');
  redirect.searchParams.delete('state');
  redirect.searchParams.set('auth_callback', '1');
  redirect.searchParams.set(POPUP_CALLBACK_PARAM, '1');
  const redirectUrl = redirect.toString();

  const baseState: Record<string, string> = { hassUrl, clientId };
  let authorizationState = btoa(JSON.stringify(baseState));
  let codeChallenge: string | undefined;
  let storageKey: string | null = null;

  if (await supportsPkce(hassUrl)) {
    const codeVerifier = base64UrlEncode(crypto.getRandomValues(new Uint8Array(64)));
    const nonce = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
    codeChallenge = base64UrlEncode(new Uint8Array(digest));
    authorizationState = btoa(JSON.stringify({ ...baseState, nonce }));
    storageKey = `${OAUTH_STATE_STORAGE_PREFIX}${nonce}`;
    sessionStorage.setItem(storageKey, JSON.stringify({ codeVerifier, state: authorizationState }));
  }

  let authorizeUrl = `${hassUrl}/auth/authorize?response_type=code&redirect_uri=${encodeURIComponent(redirectUrl)}&client_id=${encodeURIComponent(clientId)}&state=${encodeURIComponent(authorizationState)}`;
  if (codeChallenge) authorizeUrl += `&code_challenge=${encodeURIComponent(codeChallenge)}&code_challenge_method=S256`;
  return { url: authorizeUrl, state: authorizationState, storageKey };
}

/**
 * Authenticates via a top-level popup when running inside an iframe so Home Assistant's
 * `/auth/authorize` reads query params from the popup instead of an empty parent window.
 */
async function authorizeViaPopup(
  hassUrl: string,
  popup: Window,
  isActiveRun: () => boolean,
): Promise<{ code: string; state: string }> {
  let storageKey: string | null = null;
  try {
    const request = await buildAuthorizeRequest(hassUrl);
    storageKey = request.storageKey;
    if (!isActiveRun()) {
      popup.close();
      throw new HomeAssistantUserError('Connexion Home Assistant annulée.');
    }

    return await new Promise<{ code: string; state: string }>((resolve, reject) => {
      let settled = false;
      let closeDeadline: number | null = null;

      const cleanup = () => {
        window.removeEventListener('message', onMessage);
        window.clearInterval(pollTimer);
      };
      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };
      const onMessage = (event: MessageEvent) => {
        if (event.origin !== window.location.origin || event.source !== popup) return;
        const payload = event.data as { type?: unknown; code?: unknown; state?: unknown; error?: unknown } | null;
        if (payload?.type !== POPUP_OAUTH_MESSAGE) return;
        if (typeof payload.error === 'string' && payload.error) {
          finishReject(new HomeAssistantUserError('Autorisation Home Assistant refusée.'));
          return;
        }
        if (typeof payload.code !== 'string' || typeof payload.state !== 'string') return;
        if (payload.state !== request.state) {
          finishReject(new HomeAssistantUserError('État d’autorisation Home Assistant invalide.'));
          return;
        }
        settled = true;
        cleanup();
        resolve({ code: payload.code, state: payload.state });
      };

      window.addEventListener('message', onMessage);
      const pollTimer = window.setInterval(() => {
        if (!isActiveRun()) {
          if (!popup.closed) popup.close();
          finishReject(new HomeAssistantUserError('Connexion Home Assistant annulée.'));
          return;
        }
        if (popup.closed) {
          closeDeadline ??= Date.now() + POPUP_CLOSE_GRACE_MS;
          if (Date.now() >= closeDeadline) {
            finishReject(new HomeAssistantUserError('Fenêtre de connexion Home Assistant fermée avant la fin de l’autorisation.'));
          }
        }
      }, POPUP_POLL_MS);

      popup.location.href = request.url;
    });
  } catch (error) {
    if (storageKey) sessionStorage.removeItem(storageKey);
    throw error;
  }
}

/**
 * Relays the OAuth callback from an auth popup back to its embedded opener frame and closes the popup.
 * Returns 'orphaned' when a popup callback opens without window.opener (e.g. mobile WebView opening Chrome).
 */
export function completeHomeAssistantPopupCallback(): 'relayed' | 'orphaned' | null {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('auth_callback')) return null;
  if (!window.opener || window.opener === window) {
    if (!params.has(POPUP_CALLBACK_PARAM)) return null;
    clearAuthCallback();
    return 'orphaned';
  }
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');
  if (!error && (!code || !state)) return null;
  window.opener.postMessage(
    error ? { type: POPUP_OAUTH_MESSAGE, error } : { type: POPUP_OAUTH_MESSAGE, code, state },
    window.location.origin,
  );
  window.close();
  return 'relayed';
}

export interface LightState {
  name: string | null;
  on: boolean | null;
  available: boolean;
  pending: boolean;
  error: string | null;
  brightness: number;
  rgb: [number, number, number] | null;
}
interface HomeAssistantState {
  enabled: boolean;
  linked: boolean;
  status: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';
  hassUrl: string | null;
  lights: Record<LightKey, LightState>;
  entities: Record<string, HassEntity>;
  applianceCommands: Partial<Record<ApplianceAction, { pending: boolean; error: string | null }>>;
  error: string | null;
}
const isTrackedEntity = (entityId: string) => APPLIANCE_ENTITIES.includes(entityId) || entityId.startsWith('camera.');
const emptyLights = () => Object.fromEntries(LIGHT_KEYS.map(key => [key, {
  name: null, on: null, brightness: 1, rgb: null, available: false, pending: false, error: null,
}])) as Record<LightKey, LightState>;
export const useHomeAssistant = create<HomeAssistantState>(() => ({
  enabled: false, linked: sessionStorage.getItem(LINKED_KEY) !== '0', status: 'disconnected', hassUrl: null, lights: emptyLights(), entities: {}, applianceCommands: {}, error: null,
}));
export const isHomeAssistantLinked = (state: HomeAssistantState) => state.enabled && state.linked;
export function setHomeAssistantLinked(linked: boolean) {
  sessionStorage.setItem(LINKED_KEY, linked ? '1' : '0');
  useHomeAssistant.setState({ linked });
}
export const isHomeAssistantAction = (key: string): key is LightKey | ApplianceAction => isHomeAssistantLight(key) || isApplianceAction(key);
export function isHomeAssistantControlDisabled(key: string, state: HomeAssistantState) {
  if (!isHomeAssistantLinked(state)) return false;
  if (isHomeAssistantLight(key)) return state.status !== 'connected' || !state.lights[key].available || state.lights[key].pending;
  if (isApplianceAction(key)) return state.status !== 'connected' || !!state.applianceCommands[key]?.pending || !applianceAvailable(key, state.entities[APPLIANCES[key].entity]);
  return false;
}
function updateLight(key: LightKey, patch: Partial<LightState>) {
  useHomeAssistant.setState(state => ({ lights: { ...state.lights, [key]: { ...state.lights[key], ...patch } } }));
}
let connection: Connection | undefined;
let dispose: (() => void) | undefined;
let generation = 0;

interface BridgeStatePayload {
  hassUrl: string;
  connected: boolean;
  entities: Record<string, HassEntity>;
}
interface PendingBridgeRequest {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}
let bridgeListener: ((event: MessageEvent) => void) | undefined;
let bridgeOrigin: string | null = null;
let bridgeAvailable = false;
let bridgeActive = false;
let bridgeDisconnected = false;
let lastBridgeState: BridgeStatePayload | null = null;
let bridgeRequestSeq = 0;
const pendingBridgeRequests = new Map<string, PendingBridgeRequest>();

function clearPendingBridgeRequests(reason: string) {
  for (const request of pendingBridgeRequests.values()) {
    clearTimeout(request.timer);
    request.reject(new Error(reason));
  }
  pendingBridgeRequests.clear();
}

function sendBridgeRequest(payload: Record<string, unknown>): Promise<unknown> {
  if (!bridgeActive || !bridgeOrigin || !isEmbeddedFrame()) {
    return Promise.reject(new Error('Connexion Home Assistant indisponible : aucune commande envoyée.'));
  }
  const requestId = `room3d-ha-${++bridgeRequestSeq}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingBridgeRequests.delete(requestId);
      reject(new Error('Délai dépassé lors de la communication avec Home Assistant.'));
    }, BRIDGE_REQUEST_TIMEOUT_MS);
    pendingBridgeRequests.set(requestId, { resolve, reject, timer });
    window.parent.postMessage({ ...payload, requestId }, bridgeOrigin!);
  });
}

function applyBridgeState(payload: BridgeStatePayload) {
  bridgeAvailable = true;
  lastBridgeState = payload;
  if (bridgeDisconnected) return;

  // Switching from OAuth websocket (if any) to the parent HA host bridge.
  if (connection) {
    ++generation;
    dispose?.();
    dispose = undefined;
    connection.close();
    connection = undefined;
  }

  bridgeActive = true;
  const entities = payload.entities ?? {};
  for (const key of LIGHT_KEYS) receiveLight(key, entities[LIGHTS[key].entity]);
  const trackedEntities = Object.fromEntries(
    Object.entries(entities).filter(([entityId]) => isTrackedEntity(entityId)),
  );
  useHomeAssistant.setState({
    enabled: true,
    status: payload.connected ? 'connected' : 'reconnecting',
    hassUrl: payload.hassUrl.replace(/\/+$/, ''),
    entities: trackedEntities,
    error: payload.connected ? null : 'Connexion perdue : dernier état périmé.',
  });
}

function startParentBridge() {
  if (!isEmbeddedFrame() || bridgeListener) return;
  const referrerOrigin = getReferrerOrigin();
  bridgeOrigin = referrerOrigin;

  bridgeListener = (event: MessageEvent) => {
    if (event.source !== window.parent) return;
    if (bridgeOrigin && event.origin !== bridgeOrigin) return;
    const data = event.data as Record<string, unknown> | null;
    if (!data || typeof data !== 'object') return;

    if (data.type === BRIDGE_STATE) {
      if (typeof data.hassUrl !== 'string' || typeof data.connected !== 'boolean' || !data.entities || typeof data.entities !== 'object') {
        return;
      }
      if (!bridgeOrigin) bridgeOrigin = event.origin;
      applyBridgeState({
        hassUrl: data.hassUrl,
        connected: data.connected,
        entities: data.entities as Record<string, HassEntity>,
      });
      return;
    }

    if (data.type === BRIDGE_RESPONSE && typeof data.requestId === 'string') {
      const pending = pendingBridgeRequests.get(data.requestId);
      if (!pending) return;
      pendingBridgeRequests.delete(data.requestId);
      clearTimeout(pending.timer);
      if (data.ok === true) pending.resolve(data.result);
      else pending.reject(new Error(typeof data.error === 'string' ? data.error : 'La commande Home Assistant a échoué.'));
    }
  };

  window.addEventListener('message', bridgeListener);
  window.parent.postMessage(
    { type: BRIDGE_READY, entityIds: BRIDGE_ENTITY_IDS },
    referrerOrigin ?? '*',
  );
}

function stopParentBridge() {
  if (bridgeListener) {
    window.removeEventListener('message', bridgeListener);
    bridgeListener = undefined;
  }
  clearPendingBridgeRequests('Connexion Home Assistant interrompue.');
  bridgeActive = false;
  bridgeAvailable = false;
  bridgeDisconnected = false;
  bridgeOrigin = null;
  lastBridgeState = null;
}

function clearAuthCallback() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('auth_callback') && !url.searchParams.has(POPUP_CALLBACK_PARAM)) return;
  for (const key of ['auth_callback', POPUP_CALLBACK_PARAM, 'code', 'state']) url.searchParams.delete(key);
  window.history.replaceState(window.history.state, '', url);
}

function receiveLight(key: LightKey, entity: HassEntity | undefined) {
  if (entity?.state !== 'on' && entity?.state !== 'off') {
    updateLight(key, { available: false, error: `${LIGHTS[key].label} : ${entity?.state ?? 'entité absente'}.` });
    return;
  }
  const previous = useHomeAssistant.getState().lights[key];
  const light: LightState = { ...previous,
    on: entity.state === 'on', name: entity.attributes.friendly_name ?? null, available: true, error: null,
    brightness: entity.attributes.brightness == null ? 1 : entity.attributes.brightness / 255,
    rgb: entity.attributes.rgb_color ?? null,
  };
  if (JSON.stringify(previous) !== JSON.stringify(light)) updateLight(key, light);
}

export async function connectHomeAssistant(url?: string) {
  if (useHomeAssistant.getState().enabled) return;
  if (bridgeAvailable && lastBridgeState) {
    bridgeDisconnected = false;
    applyBridgeState(lastBridgeState);
    return;
  }
  const hassUrl = url?.trim().replace(/\/+$/, '');
  const hasAuthCallback = new URL(window.location.href).searchParams.has('auth_callback');
  const needsInteractiveAuth = Boolean(hassUrl && !hasAuthCallback && loadStoredTokens()?.hassUrl !== hassUrl);
  // Open the OAuth popup synchronously inside the user gesture before awaiting PKCE discovery.
  const popup = needsInteractiveAuth && isEmbeddedFrame()
    ? window.open('', 'room3d-ha-auth', 'popup,width=520,height=720')
    : null;
  if (needsInteractiveAuth && isEmbeddedFrame() && !popup) {
    sessionStorage.removeItem(ENABLED_KEY);
    useHomeAssistant.setState({
      enabled: true,
      status: 'error',
      hassUrl: null,
      error: 'Fenêtre de connexion bloquée par le navigateur. Autorise les popups pour connecter Home Assistant.',
    });
    return;
  }

  const run = ++generation;
  useHomeAssistant.setState({ enabled: true, status: 'connecting', error: null });
  sessionStorage.setItem(ENABLED_KEY, '1');
  try {
    if (sessionStorage.getItem(TOKEN_KEY)) clearAuthCallback();
    let auth;
    if (popup && hassUrl) {
      const callback = await authorizeViaPopup(hassUrl, popup, () => run === generation);
      if (run !== generation) return;
      const callbackUrl = new URL(window.location.href);
      callbackUrl.searchParams.set('auth_callback', '1');
      callbackUrl.searchParams.set('code', callback.code);
      callbackUrl.searchParams.set('state', callback.state);
      window.history.replaceState(window.history.state, '', callbackUrl);
    }
    try {
      auth = await getAuth({
        hassUrl,
        loadTokens: async () => loadStoredTokens(),
        saveTokens: data => {
          if (run !== generation) return;
          if (data) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(data));
          else sessionStorage.removeItem(TOKEN_KEY);
        },
      });
    } finally {
      clearAuthCallback();
    }
    const next = await createConnection({ auth });
    if (run !== generation) { next.close(); return; }
    connection = next;
    let synchronized = false;
    let synchronization = 0;
    const ready = async () => {
      const snapshot = ++synchronization;
      synchronized = false;
      try {
        const entities = await getStates(next);
        if (run !== generation || snapshot !== synchronization || !next.connected) return;
        synchronized = true;
        for (const key of LIGHT_KEYS) receiveLight(key, entities.find(entity => entity.entity_id === LIGHTS[key].entity));
        useHomeAssistant.setState({
          status: 'connected',
          hassUrl: auth.data.hassUrl.replace(/\/$/, ''),
          error: null,
          entities: Object.fromEntries(entities.filter(entity => isTrackedEntity(entity.entity_id)).map(entity => [entity.entity_id, entity])),
        });
      } catch {
        if (run === generation && snapshot === synchronization) useHomeAssistant.setState({ status: 'error', error: 'Lecture des états Home Assistant impossible.' });
      }
    };
    const disconnected = () => {
      ++synchronization;
      synchronized = false;
      useHomeAssistant.setState({ status: 'reconnecting', error: 'Connexion perdue : dernier état périmé.' });
    };
    const reconnectError = () => {
      sessionStorage.removeItem(TOKEN_KEY);
      useHomeAssistant.setState({ status: 'error', error: 'Autorisation expirée. Déconnecte puis reconnecte Home Assistant.' });
    };
    next.addEventListener('ready', ready);
    next.addEventListener('disconnected', disconnected);
    next.addEventListener('reconnect-error', reconnectError);
    dispose = () => {
      next.removeEventListener('ready', ready);
      next.removeEventListener('disconnected', disconnected);
      next.removeEventListener('reconnect-error', reconnectError);
    };
    await next.subscribeEvents<StateChangedEvent>(event => {
      if (run !== generation || !synchronized || !next.connected) return;
      const key = LIGHT_KEYS.find(key => LIGHTS[key].entity === event.data.entity_id);
      if (key) receiveLight(key, event.data.new_state ?? undefined);
      if (isTrackedEntity(event.data.entity_id)) {
        useHomeAssistant.setState(state => {
          const entities = { ...state.entities };
          if (event.data.new_state) entities[event.data.entity_id] = event.data.new_state;
          else delete entities[event.data.entity_id];
          return { entities };
        });
      }
    }, 'state_changed');
    if (run !== generation) return;
    await ready();
  } catch (error) {
    if (run !== generation) return;
    clearAuthCallback();
    dispose?.();
    dispose = undefined;
    connection?.close();
    connection = undefined;
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(ENABLED_KEY);
    const errorMessage = error instanceof HomeAssistantUserError
      ? error.message
      : error === ERR_INVALID_AUTH
        ? 'Autorisation Home Assistant refusée ou expirée.'
        : 'Connexion Home Assistant impossible. Vérifie l’adresse et son accès depuis ce navigateur.';
    useHomeAssistant.setState({ status: 'error', error: errorMessage });
  }
}

export function stopHomeAssistant() {
  ++generation;
  dispose?.();
  dispose = undefined;
  stopParentBridge();
  // HA cancels the socket's subscriptions when it closes.
  connection?.close();
  connection = undefined;
  useHomeAssistant.setState({ enabled: false, status: 'disconnected', hassUrl: null, lights: emptyLights(), entities: {}, applianceCommands: {}, error: null });
}

export function disconnectHomeAssistant() {
  ++generation;
  dispose?.();
  dispose = undefined;
  connection?.close();
  connection = undefined;
  clearPendingBridgeRequests('Connexion Home Assistant fermée.');
  if (bridgeAvailable) {
    bridgeActive = false;
    bridgeDisconnected = true;
  }
  useHomeAssistant.setState({ enabled: false, status: 'disconnected', hassUrl: null, lights: emptyLights(), entities: {}, applianceCommands: {}, error: null });
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(ENABLED_KEY);
}

export function resumeHomeAssistant() {
  startParentBridge();
  if (!sessionStorage.getItem(ENABLED_KEY)) return;
  const hasAuthCallback = new URL(window.location.href).searchParams.has('auth_callback');
  // An interrupted redirect leaves ENABLED_KEY without tokens or callback; avoid triggering ERR_HASS_HOST_REQUIRED on reload.
  if (!loadStoredTokens() && !hasAuthCallback) {
    sessionStorage.removeItem(ENABLED_KEY);
    return;
  }
  void connectHomeAssistant();
}

export async function setHomeAssistantLight(key: LightKey, on?: boolean) {
  const state = useHomeAssistant.getState();
  if (!isHomeAssistantLinked(state)) return;
  const light = state.lights[key];
  if (light.pending) return;
  if ((!bridgeActive && !connection?.connected) || state.status !== 'connected' || !light.available || light.on === null) {
    updateLight(key, { error: `${LIGHTS[key].label} indisponible : aucune commande envoyée.` });
    return;
  }
  const run = generation;
  updateLight(key, { pending: true, error: null });
  try {
    const domain = LIGHTS[key].entity.split('.')[0];
    const service = (on ?? !light.on) ? 'turn_on' : 'turn_off';
    const data = { entity_id: LIGHTS[key].entity };
    if (bridgeActive) {
      await sendBridgeRequest({ type: BRIDGE_CALL_SERVICE, domain, service, serviceData: data });
    } else {
      await callService(connection!, domain, service, data);
    }
  } catch {
    if (run === generation) updateLight(key, { error: `La commande de ${LIGHTS[key].label} a échoué.` });
  } finally {
    if (run === generation) updateLight(key, { pending: false });
  }
}

export async function requestHomeAssistantAction(key: LightKey | ApplianceAction, value?: boolean | number | string) {
  if (!isHomeAssistantLinked(useHomeAssistant.getState())) return;
  if (isHomeAssistantLight(key)) {
    if (value !== undefined && typeof value !== 'boolean') throw new Error('Commande de lumière invalide.');
    return setHomeAssistantLight(key, value);
  }
  const state = useHomeAssistant.getState();
  const update = (pending: boolean, error: string | null) => useHomeAssistant.setState(state => ({
    applianceCommands: { ...state.applianceCommands, [key]: { pending, error } },
  }));
  if (state.applianceCommands[key]?.pending) return;
  const run = generation;
  try {
    if ((!bridgeActive && !connection?.connected) || state.status !== 'connected') {
      throw new Error('Connexion Home Assistant indisponible : aucune commande envoyée.');
    }
    const entity = state.entities[APPLIANCES[key].entity];
    if (!entity) throw new Error(`${APPLIANCES[key].label} : entité absente.`);
    const command = applianceCommand(key, entity, value);
    update(true, null);
    if (bridgeActive) {
      await sendBridgeRequest({
        type: BRIDGE_CALL_SERVICE,
        domain: command.domain,
        service: command.service,
        serviceData: command.data,
      });
    } else {
      await callService(connection!, command.domain, command.service, command.data);
    }
    if (run === generation) update(false, null);
  } catch (error) {
    if (run === generation) update(false, error instanceof Error ? error.message : `La commande de ${APPLIANCES[key].label} a échoué.`);
  }
}

export interface HomeAssistantRegistries {
  devices: NameDevice[];
  entities: NameEntity[];
  areas: NameArea[];
}

export async function loadHomeAssistantRegistries(): Promise<HomeAssistantRegistries> {
  if (bridgeActive) {
    if (useHomeAssistant.getState().status !== 'connected') {
      throw new Error('Connexion HA requise pour lire les registres.');
    }
    const [devices, entities, areas] = await Promise.all([
      sendBridgeRequest({ type: BRIDGE_CALL_WS, wsType: 'config/device_registry/list' }) as Promise<NameDevice[]>,
      sendBridgeRequest({ type: BRIDGE_CALL_WS, wsType: 'config/entity_registry/list' }) as Promise<NameEntity[]>,
      sendBridgeRequest({ type: BRIDGE_CALL_WS, wsType: 'config/area_registry/list' }) as Promise<NameArea[]>,
    ]);
    if (!bridgeActive || useHomeAssistant.getState().status !== 'connected') {
      throw new Error('Connexion HA interrompue pendant la lecture des registres.');
    }
    return { devices, entities, areas };
  }
  const current = connection;
  if (!current?.connected || useHomeAssistant.getState().status !== 'connected') {
    throw new Error('Connexion HA requise pour lire les registres.');
  }
  const [devices, entities, areas] = await Promise.all([
    current.sendMessagePromise<NameDevice[]>({ type: 'config/device_registry/list' }),
    current.sendMessagePromise<NameEntity[]>({ type: 'config/entity_registry/list' }),
    current.sendMessagePromise<NameArea[]>({ type: 'config/area_registry/list' }),
  ]);
  if (current !== connection || !current.connected) {
    throw new Error('Connexion HA interrompue pendant la lecture des registres.');
  }
  return { devices, entities, areas };
}

export async function loadTuyaNameComparison() {
  const { devices, entities, areas } = await loadHomeAssistantRegistries();
  return compareTuyaNames(devices, entities, areas);
}

if (import.meta.hot) import.meta.hot.dispose(stopHomeAssistant);
