export interface ResourceSource {
  package: string;
  resource: string;
}

export interface ClipSource extends ResourceSource {
  header_resource: ResourceSource;
  header: {
    name: string;
    source_name: string;
    tick_duration: number;
    tick_count: number;
    channel_count: number;
  };
  wrapper: {
    actor_namespace: string;
    namespaces: string[];
    ik_targets: [chain: number, slot: number, namespace: string, bone: string][];
    duration: number;
  };
  events: { type: number; payload_hex: string }[];
}

export interface AsmSource extends ResourceSource {
  name: string;
  groups: {
    state: string;
    controllers: { target: string; controller: string }[];
  }[];
}

export interface SourceIndex {
  clips: Record<string, ClipSource>;
  asmMatches: Record<string, [asmId: string, group: number][] | undefined>;
  graphs: Record<string, AsmSource>;
}

export interface TuningResource extends ResourceSource {
  id: string;
  name: string;
  class: string;
}

export interface AnimationElementTuning extends TuningResource {
  asm: string;
  asm_key: string;
  actor_name?: string;
  target_name?: string;
  carry_target_name?: string;
  create_target_name?: string;
  begin_states?: string[];
  interactions: string[];
  objects: string[];
}

export interface InteractionTuning extends TuningResource {
  objects: string[];
}

export interface TuningIndex {
  asmAnimations: Record<string, string[] | undefined>;
  animations: Record<string, AnimationElementTuning>;
  interactions: Record<string, InteractionTuning>;
  objects: Record<string, TuningResource>;
}

export interface TuningObjectEntry {
  name: string;
  tuning?: string;
  inst: string;
  pkg: string;
  offset: number;
  fileSize: number;
  compression: number;
  rig?: {
    inst: string;
    pkg: string;
    offset: number;
    fileSize: number;
    compression: number;
  };
}

export interface TuningObjectsIndex {
  schemaVersion: number;
  totalObjects: number;
  objects: Record<string, TuningObjectEntry>;
}

export interface AsmObjectBinding {
  asmId: string;
  role: string;
  objectClip: string;
  matchedBones: number;
  totalBones: number;
  objects: string[];
}

export interface AsmObjectsIndex {
  schemaVersion: number;
  totalBindings: number;
  bindings: Record<string, AsmObjectBinding>;
}

export interface ResolvedNativeObject {
  role: string;
  objectClip: string;
  asmId: string;
  asmName: string;
  matchedBones: number;
  totalBones: number;
  objects: Array<{ tuningId: string; key: string; entry: TuningObjectEntry }>;
}

const CLIP_CONTROLLER_RE = /@ClipController\(clip=([^,\)]+)/;

let sourcesRequest: Promise<SourceIndex> | undefined;
let asmXmlRequest: Promise<Record<string, string>> | undefined;
let tuningRequest: Promise<TuningIndex> | undefined;
let tuningObjectsRequest: Promise<TuningObjectsIndex> | undefined;
let asmObjectsRequest: Promise<AsmObjectsIndex> | undefined;

export async function loadSourceArchive<T>(filename: string): Promise<T> {
  const response = await fetch(`/animations/sims4/${filename}`);
  if (!response.ok || !response.body) {
    throw new Error(`Catalogue des sources indisponible (${response.status}).`);
  }
  // Vite marks .json.gz as content-encoded, so Fetch has already decoded the response.
  if (response.headers.get('content-encoding') === 'gzip') return await response.json() as T;
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).json() as T;
}

export function loadSims4SourceIndex(): Promise<SourceIndex> {
  sourcesRequest ??= loadSourceArchive<SourceIndex>('catalog-sources.json.gz').catch(reason => {
    sourcesRequest = undefined;
    throw reason;
  });
  return sourcesRequest;
}

export function loadSims4AsmXml(): Promise<Record<string, string>> {
  asmXmlRequest ??= loadSourceArchive<Record<string, string>>('catalog-asm-xml.json.gz').catch(reason => {
    asmXmlRequest = undefined;
    throw reason;
  });
  return asmXmlRequest;
}

export function loadSims4TuningIndex(): Promise<TuningIndex> {
  tuningRequest ??= loadSourceArchive<TuningIndex>('catalog-tuning.json.gz').catch(reason => {
    tuningRequest = undefined;
    throw reason;
  });
  return tuningRequest;
}

export function loadSims4TuningObjectsIndex(): Promise<TuningObjectsIndex> {
  tuningObjectsRequest ??= loadSourceArchive<TuningObjectsIndex>('objects_by_tuning.json.gz').catch(reason => {
    tuningObjectsRequest = undefined;
    throw reason;
  });
  return tuningObjectsRequest;
}

export function loadSims4AsmObjectsIndex(): Promise<AsmObjectsIndex> {
  asmObjectsRequest ??= loadSourceArchive<AsmObjectsIndex>('asm_objects.json.gz').catch(reason => {
    asmObjectsRequest = undefined;
    throw reason;
  });
  return asmObjectsRequest;
}

export function isSims4TuningObjectKey(key: string | null | undefined): boolean {
  return Boolean(key && key.startsWith('tuning-'));
}

export function resolveSims4NativeObject(
  clipName: string,
  sources: SourceIndex | null,
  asmObjects: AsmObjectsIndex | null,
  tuningObjects: TuningObjectsIndex | null,
): ResolvedNativeObject | null {
  if (!sources || !asmObjects || !tuningObjects) return null;
  const matches = sources.asmMatches[clipName];
  if (!matches?.length) return null;

  for (const [asmId, groupIndex] of matches) {
    const graph = sources.graphs[asmId];
    const group = graph?.groups[groupIndex];
    if (!graph || !group) continue;

    for (const ctrl of group.controllers) {
      const roleLow = ctrl.target.trim().toLowerCase();
      if (!roleLow) continue;
      const clipMatch = CLIP_CONTROLLER_RE.exec(ctrl.controller);
      const objectClip = clipMatch?.[1]?.trim() ?? '';
      if (!objectClip || objectClip.includes('{')) continue;

      const binding = asmObjects.bindings[`${asmId}:${roleLow}:${objectClip}`];
      if (!binding) continue;
      const objects = binding.objects
        .filter(oid => Boolean(tuningObjects.objects[oid]))
        .map(oid => ({ tuningId: oid, key: `tuning-${oid}`, entry: tuningObjects.objects[oid] }));
      if (objects.length > 0) {
        return {
          role: binding.role,
          objectClip: binding.objectClip,
          asmId,
          asmName: graph.name,
          matchedBones: binding.matchedBones,
          totalBones: binding.totalBones,
          objects,
        };
      }
    }
  }
  return null;
}
