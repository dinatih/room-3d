import { readFileSync, writeFileSync } from 'node:fs';

// Chrome exposes XRWebGLBinding even when the session has not granted layers.
// Three r185/r186 otherwise selects an XRProjectionLayer with no color texture on Cardboard.
const replacements = [
  [
    "const supportsLayers = supportsGlBinding && 'createProjectionLayer' in XRWebGLBinding.prototype;",
    "const supportsLayers = session.enabledFeatures.includes( 'layers' ) && supportsGlBinding && 'createProjectionLayer' in XRWebGLBinding.prototype;",
  ],
  // The lens projection is in metres, but the camera rig maps the tracked positions to centimetres.
  [
    'const ipd = cameraLPos.distanceTo( cameraRPos );',
    'const worldIPD = cameraLPos.distanceTo( cameraRPos );\n\t\t\tconst worldScale = cameraLPos.setFromMatrixScale( cameraL.matrixWorld ).x;\n\t\t\tconst ipd = worldIPD / worldScale;',
  ],
  [
    'camera.translateX( xOffset );\n\t\t\tcamera.translateZ( zOffset );',
    'camera.translateX( xOffset * worldScale );\n\t\t\tcamera.translateZ( zOffset * worldScale );',
  ],
];
for (const file of ['src/renderers/webxr/WebXRManager.js', 'build/three.module.js']) {
  const path = new URL(`../node_modules/three/${file}`, import.meta.url);
  const original = readFileSync(path, 'utf8');
  let patched = original;
  for (const [source, replacement] of replacements) {
    if (patched.includes(source)) patched = patched.replace(source, replacement);
    else if (!patched.includes(replacement)) throw new Error(`WebXR patch incompatible with three/${file}: ${source}`);
  }
  if (patched !== original) writeFileSync(path, patched);
}
