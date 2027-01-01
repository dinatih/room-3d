import { STORAGE_VERSION, syncStorageVersion } from './storageVersion';

const removed = syncStorageVersion();
if (removed.length > 0) {
  console.info(`[Room-3D] localStorage réinitialisé (v${STORAGE_VERSION}) : ${removed.join(', ')}`);
}
