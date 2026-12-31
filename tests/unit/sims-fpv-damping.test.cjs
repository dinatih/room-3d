const { it } = require('node:test');
const assert = require('node:assert/strict');
const { Vector3 } = require('three');
require('../support/load-ts.cjs');
const { SimsFpvDamper } = require('../../src/features/scene/sims4/fpvDamping.ts');

const forward = new Vector3(0, 0, -1);
const up = new Vector3(0, 1, 0);
const lowered = new Vector3(0, -1, -1).normalize();
const tiltedUp = new Vector3(0, 1, -1).normalize();
const look = damper => forward.clone().applyQuaternion(damper.rotation);

it('atténue une baisse de tête brusque puis rejoint le regard vers le bas', () => {
  const damper = new SimsFpvDamper();
  const anchor = new Vector3();
  const eyes = new Vector3(0, 160, 0);
  damper.update(0, anchor, eyes, forward, up);
  eyes.y = 145;
  damper.update(1 / 60, anchor, eyes, lowered, tiltedUp);
  assert(damper.position.y > eyes.y && damper.position.y < 160);
  assert(look(damper).y > lowered.y && look(damper).y < 0);
  for (let frame = 0; frame < 60; frame++) {
    damper.update(1 / 60, anchor, eyes, lowered, tiltedUp);
  }
  assert(damper.position.distanceTo(eyes) < 0.001);
  assert(look(damper).distanceTo(lowered) < 0.001);
});

it('amortit sur la même durée indépendamment de la cadence de rendu', () => {
  const sample = fps => {
    const damper = new SimsFpvDamper();
    const anchor = new Vector3();
    const eyes = new Vector3(0, 160, 0);
    damper.update(0, anchor, eyes, forward, up);
    eyes.y = 145;
    for (let frame = 0; frame < fps / 5; frame++) {
      damper.update(1 / fps, anchor, eyes, lowered, tiltedUp);
    }
    return damper;
  };
  const at30 = sample(30);
  const at120 = sample(120);
  assert(at30.position.distanceTo(at120.position) < 1e-8);
  assert(look(at30).distanceTo(look(at120)) < 1e-8);
});

it('accompagne un déplacement du Sim et repart de la nouvelle pose après réinitialisation', () => {
  const damper = new SimsFpvDamper();
  const anchor = new Vector3();
  const eyes = new Vector3(0, 160, 0);
  damper.update(0, anchor, eyes, forward, up);
  anchor.set(300, 0, 150);
  eyes.add(anchor);
  damper.update(1 / 60, anchor, eyes, forward, up);
  assert(damper.position.equals(eyes));

  damper.reset();
  eyes.y = 120;
  damper.update(0, anchor, eyes, lowered, tiltedUp);
  assert(damper.position.equals(eyes));
  assert(look(damper).distanceTo(lowered) < 1e-8);

  eyes.y = 160;
  damper.update(0, anchor, eyes, forward, up, 0);
  assert(damper.position.equals(eyes));
  assert(look(damper).equals(forward));
});
