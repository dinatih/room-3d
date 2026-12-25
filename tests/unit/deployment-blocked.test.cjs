const { it } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../support/load-ts.cjs');

it('déploie le PNJ à l’approche de sa première interaction', () => {
  const { spawn } = load('src/features/scene/sims4/autonomy/agentController.ts', {}, source => {
    const begin = source.indexOf('  const spawnInstruction =');
    const end = source.indexOf('  let state:', begin);
    assert(begin > 0 && end > begin);
    return `export function spawn(scenario) {
      const getRealPosition = () => { throw Error('Unexpected fallback'); };
      const resolveInstructionCoords = instruction => instruction.type === 'MOVE_TO'
        ? { tx:200, ty:0, tz:-80 } : { tx:270, ty:45, tz:-80 };
      ${source.slice(begin, end)}
      return initialPos;
    }`;
  });
  const instruction = { type: 'USE_OBJECT', smartObjectId: 'sofa-garden-east', slotId: 'seat-1' };
  assert.deepEqual(spawn([instruction]), { x:200, y:0, z:-80, rotY:0 });
  assert.equal(instruction.type, 'USE_OBJECT', 'Le scénario conserve son interaction après l’atterrissage');
});
