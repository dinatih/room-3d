import { useShallow } from 'zustand/react/shallow';
import { CLOUD_NOISE_PERIOD, createCloudNoise } from './cloudNoise';
import { WeatherAudio } from './WeatherAudio';
import { DEFAULT_WEATHER, WEATHER_SAVE_KEY, parseWeatherSave, type WeatherSave, type WeatherSettings } from './weatherPersistence';
import { advanceWeatherSurface, weatherSurface } from './weatherSurface';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BackSide, Color, MathUtils, ShaderMaterial, Vector2 } from 'three';
import { create } from 'zustand';
import { CategoryLayerGroup } from './sceneLayer';
import { LAYER_ENVIRONMENT } from '@config';
import { SKY_CENTER, SKY_RADIUS } from './skyBounds';
import { simulationClock } from './simulationTime';
import { simulatedHour, daylight } from './astronomy';
import { getUrlParams } from './camera/cameraUrlParams';
import { useSceneStore } from './store/useSceneStore';

let saved: WeatherSave | undefined;
let loadError: string | null = null;
if (typeof window !== 'undefined') {
  try {
    const text = window.localStorage.getItem(WEATHER_SAVE_KEY);
    if (text !== null) saved = parseWeatherSave(text);
  } catch (error) {
    console.error('Chargement météo impossible', error);
    loadError = 'Sauvegarde météo illisible. Elle est conservée ; réinitialisez-la pour reprendre la sauvegarde.';
  }
}
const weatherRuntime: Pick<WeatherSave, 'transition' | 'offset'> = { transition: saved?.transition ?? null, offset: saved?.offset ?? [0, 0] };
if (saved) Object.assign(weatherSurface, saved.surface);
const initialUrlParams = typeof window === 'undefined' ? null : getUrlParams();
const automaticParam = initialUrlParams?.get('weatherAuto') ?? null;
export const useWeather = create(() => ({ ...DEFAULT_WEATHER, ...saved?.settings, enabled: !initialUrlParams || initialUrlParams.get('weather') !== '0', ...(automaticParam === null ? {} : { automatic: automaticParam !== '0' }), saveError: loadError, trial: false }));
if (saved && saved.settings.automatic !== useWeather.getState().automatic) weatherRuntime.transition = null;

function saveWeather() {
  if (loadError || useWeather.getState().trial) return;
  try {
    const state = useWeather.getState();
    const settings = Object.fromEntries(Object.keys(DEFAULT_WEATHER).map(key => [key, state[key as keyof WeatherSettings]])) as WeatherSettings;
    const text = JSON.stringify({ version: 1, settings, surface: weatherSurface, ...weatherRuntime } satisfies WeatherSave);
    if (window.localStorage.getItem(WEATHER_SAVE_KEY) !== text) window.localStorage.setItem(WEATHER_SAVE_KEY, text);
    if (state.saveError) useWeather.setState({ saveError: null });
  } catch (error) {
    if (!useWeather.getState().saveError) console.error('Sauvegarde météo impossible', error);
    useWeather.setState({ saveError: 'La sauvegarde météo a échoué. Vérifiez le stockage du navigateur.' });
  }
}
let saveDebounceTimer: number | undefined;
function scheduleSaveWeather() {
  if (typeof window === 'undefined' || loadError || useWeather.getState().trial) return;
  if (saveDebounceTimer !== undefined) window.clearTimeout(saveDebounceTimer);
  saveDebounceTimer = window.setTimeout(() => {
    saveDebounceTimer = undefined;
    saveWeather();
  }, 2000);
}

if (typeof window !== 'undefined') {
  useWeather.subscribe((state, previous) => {
    if (state.trial || previous.trial) return;
    if (state.enabled !== previous.enabled) {
      const url = new URL(window.location.href);
      url.searchParams.set('weather', state.enabled ? '1' : '0');
      window.history.replaceState(window.history.state, '', url);
    }
    if (state.automatic !== previous.automatic) {
      weatherRuntime.transition = null;
      const url = new URL(window.location.href);
      url.searchParams.set('weatherAuto', state.automatic ? '1' : '0');
      window.history.replaceState(window.history.state, '', url);
    }
    scheduleSaveWeather();
  });
  window.addEventListener('popstate', () => {
    if (useWeather.getState().trial) return;
    const params = getUrlParams();
    useWeather.setState({ enabled: params.get('weather') !== '0', automatic: params.get('weatherAuto') !== '0' });
  });
}
// Artistic cycle: six simulated hours per condition, thirty-minute transitions.
export const WEATHER_PERIOD = 6 * 60;
const TRANSITION = 30;
const CLOUD_NIGHT_COLOR = new Color('#182338');
const CLOUD_DAY_COLOR = new Color('#edf1f5');
export const WEATHER_PHASES = [
  { icon: 'bi-sun-fill', label: 'Beau temps', weather: { coverage: 0.05, rain: 0, snow: 0, windSpeed: 1, windDirection: 90 } },
  { icon: 'bi-cloud-fill', label: 'Nuages', weather: { coverage: 0.8, rain: 0, snow: 0, windSpeed: 4, windDirection: 120 } },
  { icon: 'bi-cloud-rain-fill', label: 'Pluie', weather: { coverage: 1, rain: 0.8, snow: 0, windSpeed: 7, windDirection: 150 } },
  { icon: 'bi-snow', label: 'Neige', weather: { coverage: 0.9, rain: 0, snow: 0.8, windSpeed: 2, windDirection: 90 } },
];
let previousTrialWeather: {
  state: ReturnType<typeof useWeather.getState>;
  surface: typeof weatherSurface;
  runtime: typeof weatherRuntime;
} | undefined;
let trialWeatherRevision = -1;

export function setSimsTrialWeather(mode?: 'dry' | 'rain') {
  if (mode) {
    previousTrialWeather ??= {
      state: useWeather.getState(), surface: { ...weatherSurface }, runtime: structuredClone(weatherRuntime),
    };
    Object.assign(weatherSurface, { snow: 0, water: 0 });
    Object.assign(weatherRuntime, { transition: null, offset: [0, 0] });
    useWeather.setState({ ...WEATHER_PHASES[mode === 'dry' ? 0 : 2].weather, automatic: false, enabled: true, trial: true });
  } else if (previousTrialWeather) {
    Object.assign(weatherSurface, previousTrialWeather.surface);
    Object.assign(weatherRuntime, previousTrialWeather.runtime);
    useWeather.setState(previousTrialWeather.state);
    previousTrialWeather = undefined;
  }
  trialWeatherRevision = simulationClock.restoreRevision;
}

const weatherKeys = Object.keys(WEATHER_PHASES[0].weather) as (keyof typeof WEATHER_PHASES[number]['weather'])[];
export function automaticWeather(minutes: number) {
  if (!Number.isFinite(minutes) || minutes < 0) throw new Error('Invalid weather time');
  const phase = Math.floor(minutes / WEATHER_PERIOD) % WEATHER_PHASES.length;
  const from = WEATHER_PHASES[(phase + WEATHER_PHASES.length - 1) % WEATHER_PHASES.length].weather, to = WEATHER_PHASES[phase].weather;
  const blend = MathUtils.smoothstep(minutes % WEATHER_PERIOD, 0, TRANSITION);
  if (blend === 1) return to;
  return Object.fromEntries(weatherKeys.map(key => [key, MathUtils.lerp(from[key], to[key], blend)])) as typeof to;
}
const settings = [
  { key: 'snow', label: 'Neige', max: 1, step: 0.01, unit: '' },
  { key: 'rain', label: 'Pluie', max: 1, step: 0.01, unit: '' },
  { key: 'rainVolume', label: 'Volume pluie et vent', max: 1, step: 0.01, unit: '' },
  { key: 'coverage', label: 'Couverture nuageuse', max: 1, step: 0.01, unit: '' },
  { key: 'windSpeed', label: 'Vent', max: 20, step: 0.5, unit: ' m/s' },
  { key: 'windDirection', label: 'Direction du vent', max: 360, step: 1, unit: '°' },
] as const;

export function WeatherControls() {
  const weather = useWeather(useShallow(state => ({ ...state, ...Object.fromEntries(settings.map(({ key, step }) => [key, Math.round(state[key] / step) * step])) })));
  return <fieldset disabled={weather.trial} className="p-2 border-bottom" onKeyDown={event => event.stopPropagation()}>
    <legend className="small fw-semibold mb-1">Météo</legend>
    <div className="form-check form-switch small">
      <input id="weather-enabled" type="checkbox" className="form-check-input" checked={weather.enabled} onChange={event => useWeather.setState({ enabled: event.target.checked })} />
      <label htmlFor="weather-enabled" className="form-check-label">Activer les effets météo</label>
    </div>
    {!weather.enabled && <p className="small text-muted mb-1">Effets et audio météo désactivés. Le cycle jour/nuit et l’horloge continuent.</p>}
    <fieldset disabled={!weather.enabled}>
      <div className="form-check form-switch small">
        <input id="weather-auto" type="checkbox" className="form-check-input" checked={weather.automatic} onChange={event => useWeather.setState({ automatic: event.target.checked })} />
        <label htmlFor="weather-auto" className="form-check-label">Météo automatique</label>
      </div>
      {weather.automatic && <p className="small text-muted mb-1">Cycle : beau temps → nuages → pluie → neige. Chaque phase dure 6 h simulées (3 min à ×1), avec une transition de 30 min simulées (15 s à ×1).</p>}
      {weather.saveError && <div className="alert alert-warning small p-2" role="alert">
        {weather.saveError}
        <button className="btn btn-sm btn-outline-secondary mt-1" onClick={() => { window.localStorage.removeItem(WEATHER_SAVE_KEY); window.location.reload(); }}>Réinitialiser la météo</button>
      </div>}
      {settings.map(({ key, label, max, step, unit }) => <div key={key}>
        <label className="small form-label mb-0" htmlFor={`weather-${key}`}>{label} : {key === 'coverage' ? `${Math.round(weather[key] * 100)} %` : `${Math.round(weather[key] * 100) / 100}${unit}`}</label>
        <input id={`weather-${key}`} className="form-range" type="range" min={0} max={max} step={step} value={weather[key]} onChange={event => useWeather.setState({ [key]: Number(event.target.value), ...(key === 'rainVolume' ? {} : { automatic: false }) })} />
      </div>)}
    </fieldset>
  </fieldset>;
}

export function Weather() {
  useEffect(() => {
    const visibility = () => { if (document.hidden) saveWeather(); };
    window.addEventListener('pagehide', saveWeather);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      saveWeather();
      window.removeEventListener('pagehide', saveWeather);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
  const noiseTexture = useMemo(createCloudNoise, []);
  useEffect(() => () => noiseTexture.dispose(), [noiseTexture]);
  const previousMinutes = useRef(simulationClock.minutes);
  const previousRestore = useRef(simulationClock.restoreRevision);
  const lastSyncMs = useRef(0);
  const material = useRef<ShaderMaterial>(null!);
  const uniforms = useMemo(() => ({ cloudNoise: { value: noiseTexture }, offset: { value: new Vector2(...weatherRuntime.offset) }, coverage: { value: 0 }, tint: { value: new Color() } }), [noiseTexture]);
  useFrame((_, delta) => {
    const state = useWeather.getState();
    const minutes = simulationClock.minutes;
    const restored = previousRestore.current !== simulationClock.restoreRevision;
    const elapsed = restored ? 0 : minutes - previousMinutes.current;
    previousMinutes.current = minutes;
    previousRestore.current = simulationClock.restoreRevision;
    if (restored) {
      if (trialWeatherRevision === simulationClock.restoreRevision) material.current.uniforms.offset.value.set(...weatherRuntime.offset);
      else weatherRuntime.transition = null;
    }
    let coverage = state.coverage;
    let rain = state.rain;
    let snow = state.snow;
    let windSpeed = state.windSpeed;
    let windDirection = state.windDirection;
    if (state.automatic) {
      weatherRuntime.transition ??= { at: minutes, weather: state };
      const transElapsed = Math.max(0, minutes - weatherRuntime.transition.at);
      const target = automaticWeather(minutes);
      const blend = MathUtils.smoothstep(transElapsed, 0, TRANSITION);
      const base = weatherRuntime.transition.weather;
      coverage = blend === 1 ? target.coverage : MathUtils.lerp(base.coverage, target.coverage, blend);
      rain = blend === 1 ? target.rain : MathUtils.lerp(base.rain, target.rain, blend);
      snow = blend === 1 ? target.snow : MathUtils.lerp(base.snow, target.snow, blend);
      windSpeed = blend === 1 ? target.windSpeed : MathUtils.lerp(base.windSpeed, target.windSpeed, blend);
      windDirection = blend === 1 ? target.windDirection : MathUtils.lerp(base.windDirection, target.windDirection, blend);
      const now = performance.now();
      const changed = state.coverage !== coverage || state.rain !== rain || state.snow !== snow
        || state.windSpeed !== windSpeed || state.windDirection !== windDirection;
      if (changed && (blend === 1 || now - lastSyncMs.current >= 250)) {
        lastSyncMs.current = now;
        useWeather.setState({ coverage, rain, snow, windSpeed, windDirection });
      }
    } else weatherRuntime.transition = null;
    Object.assign(weatherSurface, advanceWeatherSurface(weatherSurface, rain, snow, elapsed));
    const direction = windDirection * Math.PI / 180;
    // m/s to scene centimetres; drift stays continuous when wind settings change.
    const active = material.current.uniforms;
    active.offset.value.x += Math.cos(direction) * windSpeed * 100 * delta;
    active.offset.value.y += Math.sin(direction) * windSpeed * 100 * delta;
    weatherRuntime.offset[0] = active.offset.value.x;
    weatherRuntime.offset[1] = active.offset.value.y;
    material.current.visible = coverage > 0 && useSceneStore.getState().layers.environment !== false;
    active.coverage.value = coverage;
    active.tint.value.copy(CLOUD_NIGHT_COLOR).lerp(CLOUD_DAY_COLOR, daylight(simulatedHour()));
  });
  return <CategoryLayerGroup layer={LAYER_ENVIRONMENT} register={false}>
    <WeatherAudio />
    {/* Après le panorama, avant les vitrages qui n'écrivent pas la profondeur. */}
    <mesh position={SKY_CENTER} renderOrder={-1} userData={{ isSky: true }}>
      <sphereGeometry args={[SKY_RADIUS * 0.75, 48, 32]} />
      <shaderMaterial ref={material} uniforms={uniforms} side={BackSide} transparent depthWrite={false}
        vertexShader={`varying vec3 direction; void main() { direction = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`}
        fragmentShader={`
          varying vec3 direction; uniform vec2 offset; uniform float coverage; uniform vec3 tint; uniform sampler2D cloudNoise;
          void main() {
            vec3 ray = normalize(direction);
            if (ray.y <= 0.0) discard;
            vec2 p = ray.xz / max(ray.y, 0.05) * 3.0 - offset / 3000.0;
            float density = texture2D(cloudNoise, p / ${CLOUD_NOISE_PERIOD.toFixed(1)}).r;
            float alpha = smoothstep(1.0-coverage, 1.15-coverage, density) * smoothstep(0.0, 0.2, ray.y) * coverage;
            gl_FragColor = vec4(tint, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`} />
    </mesh>
  </CategoryLayerGroup>;
}
