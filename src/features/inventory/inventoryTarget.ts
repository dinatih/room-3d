import type { AppLogAnimationRef, AppLogObjectRef } from '@/appLog';

export type OpenInventoryTargetDetail =
  | { type: 'animation'; animation: AppLogAnimationRef }
  | { type: 'object'; object: AppLogObjectRef };

let pendingInventoryTarget: OpenInventoryTargetDetail | null = null;

export function consumePendingInventoryTarget(): OpenInventoryTargetDetail | null {
  const target = pendingInventoryTarget;
  pendingInventoryTarget = null;
  return target;
}

export function openInventoryTarget(detail: OpenInventoryTargetDetail): void {
  pendingInventoryTarget = detail;
  document.dispatchEvent(new CustomEvent<OpenInventoryTargetDetail>('open-inventory-target', { detail }));
}
