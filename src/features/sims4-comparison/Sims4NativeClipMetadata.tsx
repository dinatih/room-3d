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

interface SourceIndex {
  clips: Record<string, ClipSource>;
  asmMatches: Record<string, [asmId: string, group: number][] | undefined>;
  graphs: Record<string, AsmSource>;
}

let indexRequest: Promise<SourceIndex> | undefined;
let asmXmlRequest: Promise<Record<string, string>> | undefined;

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
          {[...matches].map(([asmId, groups]) => {
            const graph = index.graphs[asmId];
            return (
              <details key={asmId} className="border rounded p-2">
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
                <AsmXml asmId={asmId} />
              </details>
            );
          })}
        </div>
      )}

      <details>
        <summary className="text-secondary">JSON de la ressource CLIP</summary>
        <pre className="bg-light border rounded p-2 mt-1 mb-0 overflow-auto">{JSON.stringify(clip, null, 2)}</pre>
      </details>
    </>
  );
}
