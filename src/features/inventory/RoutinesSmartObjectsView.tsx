import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { SMART_OBJECTS } from '@features/scene/ai/smartObjectRegistry';
import type { SmartObjectCategory, SmartObjectDef } from '@features/scene/ai/aiTypes';
import {
  ROUTINE_BLOCKS,
  SIMS_ROUTINES,
  resolveRoutineSteps,
  type RoutineBlock,
  type RoutineDef,
} from '@features/scene/character/simsRoutines';
import { OUTFIT_LABELS, type AsmStateMachine, type AsmStateNode, type SuperInteraction } from '@features/scene/character/sims4Tuning';
import { INVENTORY } from './inventoryData';
import { getInventorySmartObjects } from './InventorySmartActions';
import { findAppAnimation } from './appAnimationsCatalog';
import { AVAILABILITY_META, CATEGORY_LABELS } from './CharacterRoutinesSection';

type EntryKind = 'all' | 'routine' | 'block' | 'smartObject';

type ListEntry =
  | { key: string; kind: 'routine'; id: string; title: string; subtitle: string; searchText: string; data: RoutineDef }
  | { key: string; kind: 'block'; id: string; title: string; subtitle: string; searchText: string; data: RoutineBlock }
  | { key: string; kind: 'smartObject'; id: string; title: string; subtitle: string; searchText: string; data: SmartObjectDef };

const SMART_OBJECT_CATEGORY_LABELS: Record<SmartObjectCategory, string> = {
  seating: 'Assise',
  bed: 'Lit',
  hygiene: 'Hygiène',
  surface: 'Surface',
  appliance: 'Électroménager',
  storage: 'Rangement',
  door: 'Porte',
  outdoor: 'Extérieur',
  decor: 'Déco',
  dance: 'Danse',
};

const KIND_LABELS: Record<Exclude<EntryKind, 'all'>, string> = {
  routine: 'Routine',
  block: 'Bloc',
  smartObject: 'SmartObject',
};

const KIND_BADGE_CLASS: Record<Exclude<EntryKind, 'all'>, string> = {
  routine: 'bg-danger-subtle text-danger-emphasis border border-danger-subtle',
  block: 'bg-primary-subtle text-primary-emphasis border border-primary-subtle',
  smartObject: 'bg-info-subtle text-info-emphasis border border-info-subtle',
};

function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function listAsmNodes(asm: AsmStateMachine<string>): AsmStateNode<string>[] {
  const nodes: AsmStateNode<string>[] = [];
  const visited = new Set<string>();
  let currentId: string | undefined = asm.initialState;
  while (currentId !== undefined && !visited.has(currentId)) {
    const node: AsmStateNode<string> | undefined = asm.states[currentId];
    if (!node) break;
    visited.add(currentId);
    nodes.push(node);
    currentId = node.next;
  }
  return nodes;
}

function findLinkedInventoryItem(obj: SmartObjectDef) {
  const directId = obj.itemId ?? obj.id;
  return INVENTORY.find(item => item.id === directId)
    ?? INVENTORY.find(item => getInventorySmartObjects(item.id).some(so => so.id === obj.id));
}

function comparatorClipUrl(clip: string) {
  return `${import.meta.env.BASE_URL}sims4-comparison.html?clip=${encodeURIComponent(clip)}`;
}

function StepCard({
  step,
  index,
  showBlock,
  onSelectSmartObject,
  onSelectAnimation,
}: {
  step: SuperInteraction & { blockLabel?: string };
  index: number;
  showBlock?: boolean;
  onSelectSmartObject: (id: string) => void;
  onSelectAnimation?: (animId: string) => void;
}) {
  const status = AVAILABILITY_META[step.availability];
  const asmNodes = step.asm ? listAsmNodes(step.asm) : [];
  const targetObject = step.smartObjectId ? SMART_OBJECTS[step.smartObjectId] : undefined;

  return (
    <li className="list-group-item bg-transparent py-2 px-3 small">
      {showBlock && step.blockLabel && (
        <div className="text-uppercase text-muted fw-semibold mb-1">{step.blockLabel}</div>
      )}
      <div className="d-flex flex-wrap align-items-start justify-content-between gap-2">
        <span className="fw-semibold text-dark">{index + 1}. {step.label}</span>
        <span className={`badge ${status.className}`}>{status.label}</span>
      </div>

      <div className="d-flex flex-wrap gap-1 mt-1">
        {step.smartObjectId && (
          targetObject ? (
            <button
              type="button"
              className="btn btn-sm btn-outline-info py-0 px-2"
              onClick={() => onSelectSmartObject(targetObject.id)}
              title="Inspecter ce SmartObject"
            >
              {step.smartObjectId}{step.slotId ? ` / ${step.slotId}` : ''}
            </button>
          ) : (
            <span className="badge bg-light text-dark border">
              {step.smartObjectId}{step.slotId ? ` / ${step.slotId}` : ''}
            </span>
          )
        )}
        {step.asmState && (
          <span className="badge bg-light text-secondary border">ASM : {step.asmState}</span>
        )}
        {step.outfitChange && (
          <span className="badge bg-primary-subtle text-primary-emphasis border border-primary-subtle">
            Tenue → {OUTFIT_LABELS[step.outfitChange]} ({step.outfitChange})
          </span>
        )}
        {step.durationMinutes !== undefined && (
          <span className="badge bg-light text-dark border">{step.durationMinutes} min</span>
        )}
      </div>

      {step.note && (
        <div className="text-muted mt-1">{step.note}</div>
      )}

      {asmNodes.length > 0 && (
        <details className="mt-2">
          <summary className="text-primary fw-semibold user-select-none">
            Clips ASM ({asmNodes.length})
          </summary>
          <div className="list-group list-group-flush border rounded mt-1 bg-white">
            {asmNodes.map(node => {
              const clip = node.roles.actor?.clip ?? Object.values(node.roles)[0]?.clip;
              const appAnim = clip ? findAppAnimation(clip) : undefined;
              return (
                <div key={node.id} className="list-group-item py-1 px-2 d-flex flex-wrap align-items-center justify-content-between gap-2">
                  <div className="d-flex flex-wrap align-items-center gap-1 min-w-0">
                    <span className="badge bg-light text-dark border">{node.id}</span>
                    {clip && <code className="text-break text-dark">{clip}</code>}
                    <span className="badge bg-secondary-subtle text-secondary-emphasis">{node.durationSeconds} s</span>
                    {node.loop && <span className="badge bg-info-subtle text-info-emphasis">loop</span>}
                  </div>
                  {clip && (
                    <div className="d-flex align-items-center gap-1 flex-shrink-0">
                      {appAnim && onSelectAnimation && (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger py-0 px-2"
                          onClick={() => onSelectAnimation(appAnim.id)}
                        >
                          Studio
                        </button>
                      )}
                      {import.meta.env.MODE !== 'pages' && <a
                        className="btn btn-sm btn-outline-dark py-0 px-2"
                        href={comparatorClipUrl(clip)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Comparateur
                      </a>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </details>
      )}
    </li>
  );
}

export function RoutinesSmartObjectsView({
  isMobile = false,
  listWidth = 380,
  onResizeStart,
  onCountChange,
  onSelectItemId,
  onSelectAnimation,
}: {
  isMobile?: boolean;
  listWidth?: number;
  onResizeStart?: (event: MouseEvent) => void;
  onCountChange?: (count: number) => void;
  onSelectItemId?: (itemId: string) => void;
  onSelectAnimation?: (animId: string) => void;
}) {
  const [kindFilter, setKindFilter] = useState<EntryKind>('all');
  const [search, setSearch] = useState('');
  const [showMobileDetail, setShowMobileDetail] = useState(false);

  const allEntries = useMemo<ListEntry[]>(() => {
    const routineEntries: ListEntry[] = SIMS_ROUTINES.map(routine => {
      const steps = resolveRoutineSteps(routine);
      return {
        key: `routine:${routine.id}`,
        kind: 'routine',
        id: routine.id,
        title: routine.label,
        subtitle: `${CATEGORY_LABELS[routine.category]} · ${routine.actor} · ${steps.length} étape${steps.length > 1 ? 's' : ''}`,
        searchText: normalizeText([
          routine.id,
          routine.label,
          routine.actor,
          CATEGORY_LABELS[routine.category],
          routine.scheduleTime ?? '',
          ...steps.flatMap(s => [s.id, s.label, s.smartObjectId ?? '', s.slotId ?? '', s.asmState ?? '']),
        ].join(' ')),
        data: routine,
      };
    });

    const blockEntries: ListEntry[] = Object.values(ROUTINE_BLOCKS).map(block => ({
      key: `block:${block.id}`,
      kind: 'block',
      id: block.id,
      title: block.label,
      subtitle: `${block.id} · ${block.steps.length} étape${block.steps.length > 1 ? 's' : ''}`,
      searchText: normalizeText([
        block.id,
        block.label,
        ...block.steps.flatMap(s => [s.id, s.label, s.smartObjectId ?? '', s.slotId ?? '', s.asmState ?? '']),
      ].join(' ')),
      data: block,
    }));

    const smartObjectEntries: ListEntry[] = Object.values(SMART_OBJECTS)
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
      .map(obj => ({
        key: `smartObject:${obj.id}`,
        kind: 'smartObject',
        id: obj.id,
        title: obj.name,
        subtitle: `${SMART_OBJECT_CATEGORY_LABELS[obj.category]} · ${obj.id} · ${obj.slots.length} slot${obj.slots.length > 1 ? 's' : ''}`,
        searchText: normalizeText([
          obj.id,
          obj.name,
          obj.itemId ?? '',
          obj.category,
          SMART_OBJECT_CATEGORY_LABELS[obj.category],
          obj.exclusiveGroup ?? '',
          ...obj.slots.flatMap(slot => [slot.slotId, slot.name, slot.animation ?? '', ...(slot.duoPool ?? [])]),
        ].join(' ')),
        data: obj,
      }));

    return [...routineEntries, ...blockEntries, ...smartObjectEntries];
  }, []);

  const counts = useMemo(() => ({
    all: allEntries.length,
    routine: allEntries.filter(e => e.kind === 'routine').length,
    block: allEntries.filter(e => e.kind === 'block').length,
    smartObject: allEntries.filter(e => e.kind === 'smartObject').length,
  }), [allEntries]);

  const filtered = useMemo(() => {
    const q = normalizeText(search);
    return allEntries.filter(entry => {
      if (kindFilter !== 'all' && entry.kind !== kindFilter) return false;
      if (q && !entry.searchText.includes(q)) return false;
      return true;
    });
  }, [allEntries, kindFilter, search]);

  const [selectedKey, setSelectedKey] = useState<string>(allEntries[0]?.key ?? '');

  useEffect(() => {
    onCountChange?.(filtered.length);
  }, [filtered.length, onCountChange]);

  const active = filtered.find(entry => entry.key === selectedKey) ?? filtered[0];

  const selectEntry = (key: string) => {
    setKindFilter(prev => {
      const target = allEntries.find(e => e.key === key);
      if (target && prev !== 'all' && prev !== target.kind) return 'all';
      return prev;
    });
    setSearch('');
    setSelectedKey(key);
    if (isMobile) setShowMobileDetail(true);
  };

  const selectSmartObject = (smartObjectId: string) => {
    selectEntry(`smartObject:${smartObjectId}`);
  };

  const renderDetail = (entry: ListEntry) => {
    if (entry.kind === 'routine') {
      const routine = entry.data;
      const steps = resolveRoutineSteps(routine);
      const readyCount = steps.filter(s => s.availability === 'ready').length;
      const blockRefs = routine.steps.filter((s): s is { refBlock: string; label?: string } => 'refBlock' in s);

      return (
        <div className="p-3 d-flex flex-column gap-3">
          <div>
            <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
              <span className={`badge ${KIND_BADGE_CLASS.routine}`}>Routine</span>
              <span className="badge bg-light text-secondary border">{CATEGORY_LABELS[routine.category]}</span>
              <span className="badge bg-secondary-subtle text-secondary-emphasis">{routine.actor}</span>
              {routine.scheduleTime && <span className="badge bg-dark text-white">{routine.scheduleTime}</span>}
              <span className="badge bg-success-subtle text-success-emphasis border border-success-subtle">
                {readyCount}/{steps.length} prêt{readyCount > 1 ? 's' : ''}
              </span>
            </div>
            <h3 className="fs-5 fw-bold text-dark mb-1">{routine.label}</h3>
            <div className="small text-muted">ID : <code>{routine.id}</code></div>
          </div>

          {blockRefs.length > 0 && (
            <div className="d-flex flex-wrap align-items-center gap-1">
              <span className="small text-muted me-1">Blocs utilisés :</span>
              {blockRefs.map(ref => (
                <button
                  key={ref.refBlock}
                  type="button"
                  className="btn btn-sm btn-outline-primary py-0 px-2"
                  onClick={() => selectEntry(`block:${ref.refBlock}`)}
                >
                  {ref.refBlock}
                </button>
              ))}
            </div>
          )}

          <div className="card bg-white border">
            <div className="card-header py-2 px-3 fw-semibold small">Étapes ({steps.length})</div>
            <ol className="list-group list-group-flush mb-0">
              {steps.map((step, index) => (
                <StepCard
                  key={`${routine.id}-${step.id}-${index}`}
                  step={step}
                  index={index}
                  showBlock={Boolean(step.blockLabel && (index === 0 || steps[index - 1].blockLabel !== step.blockLabel))}
                  onSelectSmartObject={selectSmartObject}
                  onSelectAnimation={onSelectAnimation}
                />
              ))}
            </ol>
          </div>
        </div>
      );
    }

    if (entry.kind === 'block') {
      const block = entry.data;
      const usedBy = SIMS_ROUTINES.filter(routine =>
        routine.steps.some(step => 'refBlock' in step && step.refBlock === block.id),
      );
      return (
        <div className="p-3 d-flex flex-column gap-3">
          <div>
            <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
              <span className={`badge ${KIND_BADGE_CLASS.block}`}>Bloc</span>
              <span className="badge bg-light text-dark border">
                {block.steps.length} étape{block.steps.length > 1 ? 's' : ''}
              </span>
            </div>
            <h3 className="fs-5 fw-bold text-dark mb-1">{block.label}</h3>
            <div className="small text-muted">ID : <code>{block.id}</code></div>
          </div>

          <div className="d-flex flex-wrap align-items-center gap-1">
            <span className="small text-muted me-1">Utilisé par :</span>
            {usedBy.length === 0 ? (
              <span className="small text-muted">aucune routine</span>
            ) : (
              usedBy.map(routine => (
                <button
                  key={routine.id}
                  type="button"
                  className="btn btn-sm btn-outline-danger py-0 px-2"
                  onClick={() => selectEntry(`routine:${routine.id}`)}
                >
                  {routine.label}
                </button>
              ))
            )}
          </div>

          <div className="card bg-white border">
            <div className="card-header py-2 px-3 fw-semibold small">Étapes du bloc ({block.steps.length})</div>
            <ol className="list-group list-group-flush mb-0">
              {block.steps.map((step, index) => (
                <StepCard
                  key={`${block.id}-${step.id}`}
                  step={step}
                  index={index}
                  onSelectSmartObject={selectSmartObject}
                  onSelectAnimation={onSelectAnimation}
                />
              ))}
            </ol>
          </div>
        </div>
      );
    }

    const obj = entry.data;
    const linkedItem = findLinkedInventoryItem(obj);
    const linkedRoutines = SIMS_ROUTINES.filter(routine =>
      resolveRoutineSteps(routine).some(step => step.smartObjectId === obj.id),
    );
    const linkedBlocks = Object.values(ROUTINE_BLOCKS).filter(block =>
      block.steps.some(step => step.smartObjectId === obj.id),
    );

    return (
      <div className="p-3 d-flex flex-column gap-3">
        <div className="d-flex flex-wrap align-items-start justify-content-between gap-2">
          <div>
            <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
              <span className={`badge ${KIND_BADGE_CLASS.smartObject}`}>SmartObject</span>
              <span className="badge bg-light text-secondary border">{SMART_OBJECT_CATEGORY_LABELS[obj.category]}</span>
              {obj.exclusive && <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">Exclusif</span>}
              {obj.exclusiveGroup && <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">Groupe : {obj.exclusiveGroup}</span>}
              {obj.ownerCharacterId && <span className="badge bg-secondary-subtle text-secondary-emphasis">Proprio : {obj.ownerCharacterId}</span>}
            </div>
            <h3 className="fs-5 fw-bold text-dark mb-1">{obj.name}</h3>
            <div className="small text-muted">
              ID : <code>{obj.id}</code>
              {obj.itemId && obj.itemId !== obj.id && (
                <> · Item : <code>{obj.itemId}</code></>
              )}
              {obj.approachDoor && (
                <> · Porte : <code>{obj.approachDoor}</code></>
              )}
            </div>
          </div>

          {linkedItem && onSelectItemId && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => onSelectItemId(linkedItem.id)}
            >
              Tester la fiche 3D &amp; slots
            </button>
          )}
        </div>

        {(obj.position || obj.rotationY !== undefined) && (
          <div className="d-flex flex-wrap gap-2 small">
            {obj.position && (
              <span className="badge bg-light text-dark border">
                Position : [{obj.position.map(v => Math.round(v)).join(', ')}] cm
              </span>
            )}
            {obj.rotationY !== undefined && (
              <span className="badge bg-light text-dark border">
                Rotation Y : {Math.round((obj.rotationY * 180) / Math.PI)}°
              </span>
            )}
          </div>
        )}

        {(linkedRoutines.length > 0 || linkedBlocks.length > 0) && (
          <div className="card bg-white border p-2 d-flex flex-column gap-2">
            <div className="small fw-semibold text-muted text-uppercase">Référencé par</div>
            <div className="d-flex flex-wrap gap-1">
              {linkedRoutines.map(routine => (
                <button
                  key={routine.id}
                  type="button"
                  className="btn btn-sm btn-outline-danger py-0 px-2"
                  onClick={() => selectEntry(`routine:${routine.id}`)}
                >
                  {routine.label}
                </button>
              ))}
              {linkedBlocks.map(block => (
                <button
                  key={block.id}
                  type="button"
                  className="btn btn-sm btn-outline-primary py-0 px-2"
                  onClick={() => selectEntry(`block:${block.id}`)}
                >
                  {block.id}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="card bg-white border">
          <div className="card-header py-2 px-3 fw-semibold small">Slots ({obj.slots.length})</div>
          {obj.slots.length === 0 ? (
            <div className="p-3 small text-muted">Aucun slot déclaré.</div>
          ) : (
            <div className="list-group list-group-flush">
              {obj.slots.map(slot => {
                const anims = slot.availableAnims ?? [];
                const randomTags = Array.isArray(slot.animationsRandom)
                  ? slot.animationsRandom
                  : slot.animationsRandom ? [slot.animationsRandom] : [];
                return (
                  <div key={slot.slotId} className="list-group-item py-2 px-3 small">
                    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
                      <div>
                        <span className="fw-semibold text-dark">{slot.name}</span>{' '}
                        <code className="text-muted">{slot.slotId}</code>
                      </div>
                      <div className="d-flex flex-wrap gap-1">
                        {slot.isDuo && <span className="badge bg-danger-subtle text-danger-emphasis border border-danger-subtle">Duo</span>}
                        {slot.relative && <span className="badge bg-light text-secondary border">relatif</span>}
                        {slot.duration !== undefined && <span className="badge bg-light text-dark border">{slot.duration} s</span>}
                        {slot.repeatCount && slot.repeatCount > 1 && <span className="badge bg-light text-dark border">×{slot.repeatCount}</span>}
                      </div>
                    </div>

                    <div className="d-flex flex-wrap gap-1 mt-1">
                      {slot.offset && (
                        <span className="badge bg-light text-secondary border">
                          offset [{slot.offset.map(v => Math.round(v)).join(', ')}]
                        </span>
                      )}
                      {slot.rotY !== undefined && (
                        <span className="badge bg-light text-secondary border">
                          rotY {Math.round((slot.rotY * 180) / Math.PI)}°
                        </span>
                      )}
                      {slot.entryAnimation && <span className="badge bg-light text-dark border">entrée : {slot.entryAnimation}</span>}
                      {slot.exitAnimation && <span className="badge bg-light text-dark border">sortie : {slot.exitAnimation}</span>}
                      {slot.animation && <span className="badge bg-primary-subtle text-primary-emphasis border border-primary-subtle">anim : {slot.animation}</span>}
                      {slot.triggerEventKey && (
                        <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">
                          event : {slot.triggerEventKey}{slot.triggerEventValue !== undefined ? `=${String(slot.triggerEventValue)}` : ''}
                        </span>
                      )}
                      {slot.duoAnimId && <span className="badge bg-danger-subtle text-danger-emphasis">duo : {slot.duoAnimId}</span>}
                      {slot.duoPool && slot.duoPool.length > 0 && (
                        <span className="badge bg-danger-subtle text-danger-emphasis">pool : {slot.duoPool.join(', ')}</span>
                      )}
                      {randomTags.length > 0 && (
                        <span className="badge bg-info-subtle text-info-emphasis">random : {randomTags.join(', ')}</span>
                      )}
                      {anims.length > 0 && (
                        <span className="badge bg-light text-dark border">{anims.length} variante{anims.length > 1 ? 's' : ''}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="d-flex flex-grow-1 overflow-hidden w-100">
      {(!isMobile || !showMobileDetail) && (
        <div
          className="inventory-pane-list d-flex flex-column border-end bg-white bg-opacity-50 overflow-hidden flex-shrink-0"
          style={{ width: isMobile ? '100%' : `${listWidth}px` }}
        >
          <div className="p-2 border-bottom d-flex flex-column gap-2 bg-white flex-shrink-0">
            <div className="input-group input-group-sm">
              <span className="input-group-text bg-white text-muted border-end-0">
                <i className="bi bi-search" aria-hidden="true" />
              </span>
              <input
                type="text"
                className="form-control border-start-0"
                placeholder="Rechercher une routine, un bloc ou un SmartObject…"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="btn btn-outline-secondary px-2"
                  aria-label="Effacer la recherche"
                  onClick={() => setSearch('')}
                >
                  <i className="bi bi-x-lg" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="d-flex flex-wrap gap-1">
              {([
                ['all', `Tout (${counts.all})`],
                ['routine', `Routines (${counts.routine})`],
                ['block', `Blocs (${counts.block})`],
                ['smartObject', `SmartObjects (${counts.smartObject})`],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`btn btn-sm rounded-pill py-0 px-2 ${kindFilter === value ? 'btn-danger text-white' : 'btn-outline-secondary bg-white text-dark'}`}
                  onClick={() => setKindFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-auto flex-grow-1">
            {filtered.length === 0 ? (
              <div className="p-4 text-center text-muted small">Aucun résultat.</div>
            ) : (
              filtered.map(entry => {
                const isSelected = active?.key === entry.key;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    className={`w-100 text-start border-0 border-bottom p-2 d-flex flex-column gap-1 ${isSelected ? 'bg-danger bg-opacity-10 border-start border-danger border-3' : 'bg-transparent'}`}
                    onClick={() => {
                      setSelectedKey(entry.key);
                      if (isMobile) setShowMobileDetail(true);
                    }}
                  >
                    <div className="d-flex align-items-center justify-content-between gap-2 w-100">
                      <span className="fw-semibold small text-dark text-truncate">{entry.title}</span>
                      <span className={`badge flex-shrink-0 ${KIND_BADGE_CLASS[entry.kind]}`}>{KIND_LABELS[entry.kind]}</span>
                    </div>
                    <div className="text-muted small text-truncate w-100">{entry.subtitle}</div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {!isMobile && (
        <div
          onMouseDown={onResizeStart}
          className="bg-secondary bg-opacity-25 flex-shrink-0"
          style={{ width: 5, cursor: 'col-resize' }}
          title="Glisser pour redimensionner la liste"
        />
      )}

      {(!isMobile || showMobileDetail) && (
        <div className="inventory-pane-detail flex-grow-1 overflow-auto bg-light bg-opacity-25">
          {isMobile && (
            <div className="p-2 border-bottom bg-white sticky-top">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => setShowMobileDetail(false)}
              >
                ← Retour à la liste
              </button>
            </div>
          )}
          {active ? renderDetail(active) : (
            <div className="d-flex flex-column align-items-center justify-content-center h-100 text-muted small p-4">
              Sélectionnez une routine, un bloc ou un SmartObject.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
