const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');
const geometry = require('../../src/features/scene/sims4/routing/geometry.ts');

const poses = Array.from({ length: 6 }, (_, index) => ({
    id: `pose-${index}`, path: `pose-${index}.aurig.glb`, duration: 1, tags: ['yoga', `yoga-pose-${index}`],
}));
const corpseClips = ['awake', 'sleep'].flatMap(mode => ['start', 'loop', 'stop'].map(phase => ({
    id: `corpse-${mode}-${phase}`, path: `corpse-${mode}-${phase}.aurig.glb`, duration: 1, tags: ['yoga', `yoga-corpse-${phase}`, `yoga-${mode}`],
})));
const allYogaClips = [...poses, ...corpseClips];
const totalDuration = poses.reduce((sum, pose) => sum + pose.duration, 0);
const { createSimsYogaSession } = load('src/features/scene/sims4/autonomy/yogaSession.ts', {
    '../routing/avoidance': { isSimDestinationFree: () => true }, // Collisions entre Sims désactivées.
    '../routing/geometry': geometry,
    '../routing/groundElevation': { getWalkableGroundY: () => 0 },
    '../../animations/animationResolver': { getAnimationsByTags: tags => allYogaClips.filter(c => tags.every(t => c.tags.includes(t))) },
    '../../environmentData': require('../../src/features/scene/environmentData.ts'),
    '../../store/useSceneStore': { useSceneStore: { getState: () => ({ layers: { neighbors: true } }) } },
    '../../wallData': require('../../src/features/scene/wallData.ts'),
    './autonomousInteractions': { drawWithoutReplacement: (pool, count) => pool.slice(0, count) },
});

const start = { x: 0, z: 0 };
const graph = { obstacles: [], canReach: () => true };

it('garde les places distinctes et respecte la capacité pendant la dernière posture', () => {
    const yoga = createSimsYogaSession();
    const leader = yoga.join('marissa-sim', start, graph);
    yoga.sample('marissa-sim');
    yoga.tick(totalDuration - poses.at(-1).duration);

    const second = yoga.join('delphina-sim', start, graph);
    const third = yoga.join('cha-sim', start, graph);
    assert.equal(new Set([leader, second, third].map(({ spot }) => `${spot.x},${spot.z}`)).size, 3);
    assert.equal(yoga.join('dinatih', start, graph), undefined);

    yoga.leave('delphina-sim');
    assert.deepEqual(yoga.join('dinatih', start, graph).spot, second.spot);
});

it('préserve les réservations des Sims en route quand la séance redémarre', t => {
    t.mock.method(Math, 'random', () => 0); // Savasana sleep : 5 + 8 = 13 s
    const yoga = createSimsYogaSession();
    const leader = yoga.join('marissa-sim', start, graph);
    const second = yoga.join('delphina-sim', start, graph);
    const third = yoga.join('cha-sim', start, graph);
    yoga.sample('marissa-sim');
    yoga.tick(13);

    assert.equal(yoga.sample('delphina-sim'), undefined);
    assert.equal(yoga.join('dinatih', start, graph), undefined);
    assert.deepEqual(yoga.sample('marissa-sim'), { done: true, withOthers: true });
    yoga.leave('marissa-sim');

    assert.equal(yoga.sample('delphina-sim').poseTime, 0);
    assert.deepEqual(yoga.join('dinatih', start, graph).spot, leader.spot);
    assert.equal(yoga.sample('cha-sim').done, false);

    yoga.leave('delphina-sim');
    assert.deepEqual(yoga.join('helena-sim', start, graph).spot, second.spot);
    yoga.leave('cha-sim');
    assert.deepEqual(yoga.join('lucia-sim', start, graph).spot, third.spot);
});

it('notifie les participants et leurs places de tapis lors des entrées et sorties', () => {
    const yoga = createSimsYogaSession();
    const snapshots = [];
    const unsubscribe = yoga.subscribe(() => snapshots.push(yoga.getParticipants()));

    assert.equal(yoga.getParticipants().length, 0);
    const first = yoga.join('marissa-sim', start, graph);
    const second = yoga.join('dinatih', start, graph);
    assert.equal(snapshots.length, 2);
    assert.deepEqual(yoga.getParticipants(), [
        { actorId: 'marissa-sim', spot: first.spot, rotY: first.rotY },
        { actorId: 'dinatih', spot: second.spot, rotY: second.rotY },
    ]);

    // La référence reste stable tant que personne n'entre ni ne sort.
    const stableRef = yoga.getParticipants();
    yoga.sample('marissa-sim');
    yoga.tick(totalDuration);
    assert.equal(yoga.getParticipants(), stableRef);

    // Une sortie inexistante ne déclenche pas de notification.
    yoga.leave('cha-sim');
    assert.equal(snapshots.length, 2);

    yoga.leave('marissa-sim');
    assert.equal(snapshots.length, 3);
    assert.deepEqual(yoga.getParticipants(), [
        { actorId: 'dinatih', spot: second.spot, rotY: second.rotY },
    ]);

    unsubscribe();
    yoga.leave('dinatih');
    assert.equal(snapshots.length, 3);
    assert.equal(yoga.getParticipants().length, 0);
});
