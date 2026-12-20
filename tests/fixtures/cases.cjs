require('../support/load-ts.cjs');
const { CHARACTERS } = require('../../src/features/scene/characterConfig.ts');
const apartment = {
    seed: 20261019, count: 0, preset: 'high', camera: 'top',
    viewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
    collisions: true, cache: { browser: 'cold-new-profile', vite: 'cold-temporary-isolated', os: 'uncontrolled-shared' }, readinessTimeoutMs: 180000,
    heartbeatTimeoutMs: 30000, travelCmPerFrame: 3, dt: 1 / 30, turnSpeed: Math.PI,
    startZone: 'garden', arrivalOffsets: [{ x: 50, z: 0 }, { x: -50, z: 0 }, { x: 0, z: 50 }, { x: 0, z: -50 }],
    doorDistances: { before: 60, after: 100 },
    interaction: { objectId: 'sofa-garden-east', slotId: 'seat-1', exit: { x: 180, y: 0, z: -80 }, initialWaitSeconds: .1, useSeconds: .3, delayedPlaybackFrames: 100 },
    profile: { radius: 13.3, height: 170 },
};
exports.navigation = [
    { id: 'sabira-door-loop', behavior: 'dégage Sabira du battant réel sans y revenir avant son ouverture', activity: 'doorEscapeLoop', layers: { animals: false }, timeoutMs: 60000 },
    { id: 'solo-xbot-doors', behavior: 'termine seul le trajet séjour, entrée et couloir bâtiment avec le gabarit du Xbot', activity: 'soloDoors', layers: { animals: false }, profile: { radius: 15, height: 170 }, timeoutMs: 60000 },
    { id: 'full-living-transit', behavior: 'rejoint les WC par le jardin et la porte d’entrée sans traverser un séjour plein', activity: 'fullLivingTransit', layers: { animals: false }, travelCmPerFrame: 12, timeoutMs: 60000 },
    { id: 'occupied-target', behavior: 'atteint une destination occupée avec une empreinte PNJ à zéro', activity: 'arrival', actors: 1, occupied: true, maxTurnRadians: Math.PI, timeoutMs: 30000 },
    { id: 'garden-fifteen', behavior: 'termine quinze trajets simultanés dans le jardin sans rotation en boucle', activity: 'arrival', actors: 15, occupied: true, maxTurnRadians: Math.PI, timeoutMs: 30000 },
    { id: 'locomotion-twenty-seven', behavior: 'poursuit les trajets libres de 27 contrôleurs pendant un recalcul distant et initialise leurs interactions', activity: 'locomotion', actors: 27, timeoutMs: 60000 },
    { id: 'open-crossing', behavior: 'croise un autre trajet en espace libre', activity: 'arrival', actors: 2, crossing: true, maxTurnRadians: Math.PI, timeoutMs: 30000 },
    { id: 'living-kallax', behavior: 'traverse la porte du séjour pendant une interaction Kallax', activity: 'door', objectId: 'drona-se-linen', timeoutMs: 60000 },
    { id: 'living-kallax-hidden', behavior: 'continue la navigation et ouvre la porte du séjour avec tout le décor masqué', activity: 'door', objectId: 'drona-se-linen', query: { debug: 'characters-only' }, timeoutMs: 60000 },
    { id: 'double-kallax', behavior: 'traverse la double porte pendant une interaction Kallax', activity: 'door', objectId: 'drona-ne-catchall', timeoutMs: 60000 },
    { id: 'duo-fence-placement', behavior: 'place Sara hors de la clôture après le duo Inter-X puis lui permet de repartir', activity: 'duoFencePlacement', layers: { animals: false }, timeoutMs: 60000 },
    { id: 'closed-door', behavior: 'explique l’attente devant un battant infranchissable puis reprend', activity: 'closed-door', timeoutMs: 30000 },
    { id: 'unreachable', behavior: 'signale une destination inaccessible sans recalcul permanent', activity: 'unreachable', timeoutMs: 30000 },
    { id: 'approach-reachability', behavior: 'préserve l’accessibilité des approches et mesure leur coût sur la géométrie réelle', activity: 'reachability',
        objects: ['drona-se-linen', 'drona-ne-catchall', 'sofa-garden-east'], timeoutMs: 60000 },
].map(c => ({ ...apartment, ...c }));
exports.interactions = [
    { id: 'kitchen-access', behavior: 'approche le rangement avant de déplacer la poubelle, agit puis restitue le mobilier', activity: 'kitchen-access', objectId: 'drona-kitchen-diy', layers: { animals: false }, timeoutMs: 60000 },
    { id: 'posture-exit', behavior: 'approche, agit, termine son relèvement réel et sort complètement', activity: 'posture', timeoutMs: 60000 },
    { id: 'failed-action', behavior: 'libère les réservations d’une action devenue inaccessible', activity: 'failed-action', objectId: 'sofa-garden-east', timeoutMs: 60000 },
    { id: 'interruption', behavior: 'libère ses réservations après interruption et échec', activity: 'interruption', timeoutMs: 60000 },
].map(c => ({ ...apartment, ...c }));
exports.performance = Object.fromEntries([0, CHARACTERS.length].map(count => {
    const preset = 'high';
    const id = `${count}-${preset}`;
    return [id, { ...apartment, id, count, preset, camera: 'orbit', activity: 'seeded-autonomous',
            behavior: `mesure ${count} personnages en ${preset}`, timeoutMs: 480000,
            stableMs: 15000, sessionMs: 300000 }];
}));

for (const [period, hour] of [['day', 12], ['night', 0]]) {
    const id = `studio-${CHARACTERS.length}-high-${period}`;
    exports.performance[id] = { ...apartment, id, count: CHARACTERS.length, preset: 'high', camera: 'orbit',
        activity: 'fixed-studio', localResourcesOnly: true, behavior: `studio par défaut, ${CHARACTERS.length} Sims, High, ${period}`,
        viewport: { width: 1362, height: 810, deviceScaleFactor: 1 },
        fixedEnvironment: { date: '2026-11-09T12:00:00Z', hour, weather: 'clear' },
        query: { target: 'studio', weatherAuto: '0' }, stableMs: 15000, sessionMs: 60000, timeoutMs: 150000 };
    exports.performance[`studio-only-high-${period}`] = { ...exports.performance[id], id: `studio-only-high-${period}`, count: 0,
        query: { ...exports.performance[id].query, debug: 'studio-only' }, behavior: `studio seul, décor sans acteurs, High, ${period}` };
    exports.performance[`${id}-presentation`] = { ...exports.performance[id], id: `${id}-presentation`,
        robotSubjects: ['black-hornet-drone', 'ring-drone-cam'], behavior: `studio présentation, foyer Sims, animaux et drones, High, ${period}` };
    for (const [suffix, overrides] of Object.entries({ 'original-light-shader': { originalLightShader: true }, 'refractive-glass': { originalSceneGlass: true }, 'original-textures': { sceneModels: 'original' }, 'no-shadows': { layers: { shadows: false } }, 'no-mirrors': { layers: { mirrors: false } }, 'no-environment': { layers: { environment: false } }, 'no-characters': { count: 0 } })) {
        const diagnosticId = `${id}-${suffix}`;
        exports.performance[diagnosticId] = { ...exports.performance[id], ...overrides, id: diagnosticId, behavior: `${exports.performance[id].behavior}, diagnostic ${suffix}` };
    }
}
