export interface AgentState {
  x: number;
  y: number;
  z: number;
  rotY: number;
  animation: string;
  animationPaused?: boolean;
  animationCycle?: number;
  isSpawned: boolean;
}

export type AgentStatus = 'WAITING' | 'FALLING' | 'LANDING' | 'TRANSITIONING' | 'IDLE' | 'MOVING' | 'INTERACTING' | 'FINISHED' | 'BLOCKED';

export interface ResolvedInstructionCoords {
  approach?: { x: number; z: number };
  entryAnimation?: string;
  exitAnimation?: string;
  owner?: string;
  tx: number;
  ty?: number;
  tz: number;
  label: string;
  rotY?: number;
  anim?: string;
  duration?: number;
  repeatCount?: number;
  repeatVariation?: boolean;
}
