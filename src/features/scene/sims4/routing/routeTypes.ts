export interface AgentState {
  x: number;
  y: number;
  z: number;
  rotY: number;
  animation: string;
  animationPaused?: boolean;
  animationCycle?: number;
  seatOffset?: { x: number; z: number };
  isSpawned: boolean;
}

export type AgentStatus = 'TRANSITIONING' | 'IDLE' | 'MOVING' | 'INTERACTING' | 'FINISHED' | 'BLOCKED';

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
