import { useEffect, useState } from 'react';

interface ResourceSource {
  package: string;
  resource: string;
}

interface ClipSource extends ResourceSource {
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

interface AsmSource extends ResourceSource {
  name: string;
  groups: {
    state: string;
    controllers: { target: string; controller: string }[];
  }[];
}

interface TuningResource extends ResourceSource {
  id: string;
  name: string;
  class: string;
}

interface AnimationElementTuning extends TuningResource {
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

interface InteractionTuning extends TuningResource {
  objects: string[];
}

interface TuningIndex {
  asmAnimations: Record<string, string[] | undefined>;
  animations: Record<string, AnimationElementTuning>;
  interactions: Record<string, InteractionTuning>;
  objects: Record<string, TuningResource>;
}

interface SourceIndex {
  clips: Record<string, ClipSource>;
  asmMatches: Record<string, [asmId: string, group: number][] | undefined>;
  graphs: Record<string, AsmSource>;
}

let indexRequest: Promise<SourceIndex> | undefined;
let asmXmlRequest: Promise<Record<string, string>> | undefined;
let tuningRequest: Promise<TuningIndex> | undefined;

async function loadSourceArchive<T>(filename: string): Promise<T> {
  const response = await fetch(`/animations/sims4/${filename}`);
  if (!response.ok || !response.body) {
    throw new Error(`Catalogue des sources indisponible (${response.status}).`);
  }
  // Vite marks .json.gz as content-encoded, so Fetch has already decoded the response.
  if (response.headers.get('content-encoding') === 'gzip') return await response.json() as T;
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).json() as T;
}

function AsmTuning({ asmId }: { asmId: string }) {
  const [tuning, setTuning] = useState<TuningIndex>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    tuningRequest ??= loadSourceArchive<TuningIndex>('catalog-tuning.json.gz').catch(reason => {
      tuningRequest = undefined;
      throw reason;
    });
    void tuningRequest.then(
      data => { if (active) setTuning(data); },
      reason => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); },
    );
    return () => { active = false; };
  }, []);

  if (error) return <p className="text-danger mb-0 mt-2" role="alert">{error}</p>;
  if (!tuning) return <p className="text-secondary mb-0 mt-2" role="status">Chargement du tuning…</p>;
  const animIds = tuning.asmAnimations[asmId] ?? [];
  if (animIds.length === 0) {
    return <div className="mt-2 text-secondary">Aucun AnimationElement trouvé dans CombinedTuning.</div>;
  }

  return (
    <div className="mt-2 d-flex flex-column gap-2">
      <div className="fw-semibold text-secondary">Tuning natif (CombinedTuning)</div>
      {animIds.map(animId => {
        const anim = tuning.animations[animId];
        const roles = [
          anim.actor_name && `actor_name: ${anim.actor_name}`,
          anim.target_name && `target_name: ${anim.target_name}`,
          anim.carry_target_name && `carry_target_name: ${anim.carry_target_name}`,
          anim.create_target_name && `create_target_name: ${anim.create_target_name}`,
        ].filter(Boolean);
        return (
          <div key={animId} className="bg-light border rounded p-2 font-monospace text-break">
            <div>
              <strong>{anim.name}</strong> <span className="text-secondary">({anim.id})</span>
            </div>
            <div className="text-secondary">{anim.package} · {anim.resource}</div>
            {anim.begin_states && anim.begin_states.length > 0 && (
              <div className="mt-1">begin_states: {anim.begin_states.join(', ')}</div>
            )}
            {roles.length > 0 && <div>{roles.join(' · ')}</div>}
            {anim.objects.length > 0 && (
              <details className="mt-1">
                <summary className="text-secondary">Objets directs ({anim.objects.length})</summary>
                <div className="mt-1 d-flex flex-column gap-1">
                  {anim.objects.map(objId => {
                    const obj = tuning.objects[objId];
                    return <div key={objId}>{obj.name} <span className="text-secondary">({obj.id})</span></div>;
                  })}
                </div>
              </details>
            )}
            {anim.interactions.length > 0 && (
              <details className="mt-1">
                <summary className="text-secondary">Interactions ({anim.interactions.length})</summary>
                <div className="mt-1 d-flex flex-column gap-1">
                  {anim.interactions.map(interId => {
                    const inter = tuning.interactions[interId];
                    return (
                      <div key={interId} className="ps-2 border-start">
                        <div>
                          {inter.name} <span className="text-secondary">({inter.id} · {inter.class})</span>
                        </div>
                        {inter.objects.length > 0 ? (
                          <details className="mt-1">
                            <summary className="text-secondary">Objets ({inter.objects.length})</summary>
                            <div className="mt-1 d-flex flex-column gap-1">
                              {inter.objects.map(objId => {
                                const obj = tuning.objects[objId];
                                return (
                                  <div key={objId}>
                                    {obj.name} <span className="text-secondary">({obj.id})</span>
                                  </div>
                                );
                              })}
                            </div>
                          </details>
                        ) : (
                          <div className="text-secondary">0 objet lié dans CombinedTuning</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}

function AsmCard({
  asmId,
  graph,
  groups,
}: {
  asmId: string;
  graph: AsmSource;
  groups: number[];
}) {
  const [opened, setOpened] = useState(false);
  return (
    <details className="border rounded p-2" onToggle={event => {
      if (event.currentTarget.open) setOpened(true);
    }}>
      <summary className="font-monospace text-break">{graph.name}</summary>
      <div className="mt-2 text-secondary font-monospace text-break">{graph.package} · {graph.resource}</div>
      {groups.map(groupIndex => {
        const group = graph.groups[groupIndex];
        return (
          <div key={groupIndex} className="mt-2 font-monospace text-break">
            <strong>{group.state}</strong>
            {group.controllers.map((controller, index) => (
              <div key={index}>{controller.target} → {controller.controller}</div>
            ))}
          </div>
        );
      })}
      {opened && <AsmTuning asmId={asmId} />}
      <AsmXml asmId={asmId} />
    </details>
  );
}

function AsmXml({ asmId }: { asmId: string }) {
  const [xml, setXml] = useState<string>();
  const [error, setError] = useState<string>();

  return (
    <details className="mt-2" onToggle={event => {
      if (!event.currentTarget.open || xml) return;
      setError(undefined);
      asmXmlRequest ??= loadSourceArchive<Record<string, string>>('catalog-asm-xml.json.gz').catch(reason => {
        asmXmlRequest = undefined;
        throw reason;
      });
      void asmXmlRequest.then(graphs => {
        const source = graphs[asmId];
        if (!source) throw new Error(`Source ASM absente pour ${asmId}.`);
        setXml(source);
      }).catch(reason => setError(reason instanceof Error ? reason.message : String(reason)));
    }}>
      <summary className="text-secondary">XML du graphe</summary>
      {error && <p className="text-danger mb-0" role="alert">{error}</p>}
      {xml && <pre className="bg-light border rounded p-2 mt-1 mb-0 overflow-auto">{xml}</pre>}
      {!error && !xml && <p className="text-secondary mb-0" role="status">Chargement du graphe…</p>}
    </details>
  );
}

export function Sims4NativeClipMetadata({ clipName }: { clipName: string }) {
  const [index, setIndex] = useState<SourceIndex | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    indexRequest ??= loadSourceArchive<SourceIndex>('catalog-sources.json.gz').catch(reason => {
      indexRequest = undefined;
      throw reason;
    });
    void indexRequest.then(
      data => { if (active) setIndex(data); },
      reason => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); },
    );
    return () => { active = false; };
  }, []);

  if (error) return <p className="text-danger mb-0" role="alert">{error}</p>;
  if (!index) return <p className="text-secondary mb-0" role="status">Chargement des sources…</p>;
  const clip = index.clips[clipName];
  if (!clip) return <p className="text-danger mb-0" role="alert">Source CLIP absente pour {clipName}.</p>;

  const matches = new Map<string, number[]>();
  for (const [asmId, group] of index.asmMatches[clipName] ?? []) {
    const groups = matches.get(asmId);
    if (groups) groups.push(group);
    else matches.set(asmId, [group]);
  }

  return (
    <>
      <dl className="row g-1 mb-0">
        <dt className="col-4 text-secondary">Archive CLIP</dt>
        <dd className="col-8 mb-0 font-monospace text-break">{clip.package}</dd>
        <dt className="col-4 text-secondary">Ressource CLIP</dt>
        <dd className="col-8 mb-0 font-monospace text-break">{clip.resource}</dd>
        <dt className="col-4 text-secondary">Durée</dt>
        <dd className="col-8 mb-0 font-monospace">{clip.wrapper.duration.toFixed(2)} s · {clip.header.tick_count} ticks</dd>
        {clip.wrapper.actor_namespace && (
          <>
            <dt className="col-4 text-secondary">Acteur du clip</dt>
            <dd className="col-8 mb-0 font-monospace text-break">{clip.wrapper.actor_namespace}</dd>
          </>
        )}
        {clip.wrapper.namespaces.length > 0 && (
          <>
            <dt className="col-4 text-secondary">Rôles (CLIP)</dt>
            <dd className="col-8 mb-0 font-monospace text-break">{clip.wrapper.namespaces.join(', ')}</dd>
          </>
        )}
      </dl>

      {matches.size > 0 && (
        <div className="d-flex flex-column gap-1">
          <div className="fw-semibold text-secondary">Graphes d’animation (ASM)</div>
          {[...matches].map(([asmId, groups]) => (
            <AsmCard key={asmId} asmId={asmId} graph={index.graphs[asmId]} groups={groups} />
          ))}
        </div>
      )}

      <details>
        <summary className="text-secondary">JSON de la ressource CLIP</summary>
        <pre className="bg-light border rounded p-2 mt-1 mb-0 overflow-auto">{JSON.stringify(clip, null, 2)}</pre>
      </details>
    </>
  );
}
