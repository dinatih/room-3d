import * as THREE from 'three';
import { EXTERIOR_CORRIDOR, RUNNING_TRACK } from './environmentData';

const trackHalfWidth = EXTERIOR_CORRIDOR.width / 2;
const trackTurnRadius = EXTERIOR_CORRIDOR.width;
function createRunningTrackShape() {
  const corners = RUNNING_TRACK.corners.map(([x, z]) => new THREE.Vector2(x, -z));
  if (THREE.ShapeUtils.isClockWise(corners)) corners.reverse();

  const turns = corners.map((corner, index) => {
    const previous = corners[(index + corners.length - 1) % corners.length];
    const next = corners[(index + 1) % corners.length];
    const incoming = corner.clone().sub(previous).normalize();
    const outgoing = next.clone().sub(corner).normalize();
    const startNormal = new THREE.Vector2(incoming.y, -incoming.x);
    const endNormal = new THREE.Vector2(outgoing.y, -outgoing.x);
    // Both track edges share each turn's arc center, keeping the lane width constant.
    const center = corner.clone().addScaledVector(
      startNormal.clone().add(endNormal),
      -trackTurnRadius / (1 + startNormal.dot(endNormal)),
    );
    return { center, startAngle: startNormal.angle(), endAngle: endNormal.angle() };
  });

  function traceEdge(path: THREE.Path, radius: number) {
    for (const { center, startAngle, endAngle } of turns) {
      path.absarc(center.x, center.y, radius, startAngle, endAngle, false);
    }
    path.closePath();
  }

  const shape = new THREE.Shape();
  const hole = new THREE.Path();
  traceEdge(shape, trackTurnRadius + trackHalfWidth);
  traceEdge(hole, trackTurnRadius - trackHalfWidth);
  shape.holes.push(hole);

  return shape;
}

export const runningTrackShape = createRunningTrackShape();
