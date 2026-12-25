# Architecture Les Sims 4 dans `room-3d`

Ce document décrit les concepts clés inspirés de **Les Sims 4** utilisés dans `room-3d`, les fichiers TypeScript / Python correspondants et l’architecture cible pour garder une API proche d’un éventuel portage en mod Sims 4 (Tuning XML / Python).

> Pour les détails d’extraction DBPF 2.1, Blender CLI et retargeting Mixamo, voir également [`scripts/sims4_pipeline/README.md`](../scripts/sims4_pipeline/README.md).  
> Pour le système de vie des colocataires non-Sims, voir [`docs/systeme-de-vie.md`](./systeme-de-vie.md).  
> Pour l’avancement historique du Studio Sims, voir [`docs/sims-studio-roadmap.md`](./sims-studio-roadmap.md).

---

## 1. Correspondance des concepts Les Sims 4 ↔ Code TypeScript

| Concept Les Sims 4 | Rôle | Implémentation dans `room-3d` |
| --- | --- | --- |
| **`RIG` (`0x8EAF13DE`)** | Squelette adulte `auRig` (165 os) | `scripts/sims4_pipeline/sims4_formats.py`, `src/features/scene/character/sims4AurigRuntime.ts` |
| **`CLIP` (`0x6B20C4F3`) / `_pilC3S_`** | Animations natives extraites ou générées à la volée | `scripts/sims4_pipeline/sims4_ondemand_worker.py`, `scripts/sims4-animation-plugin.ts`, `public/animations/sims4/cache/` |
| **`ASM` (Animation State Machine)** | Graphe d’états (`enter` / `transition` → `loop` → `exit`), rôles et transitions | **Runtime Studio unifié** : `src/features/scene/character/sims4Tuning.ts` (`AsmStateMachine`, `asmDuration`, `sampleAsmState`) et `src/features/scene/character/simsStudioAsm.ts` (`toStudioAsm`) · **Runtime EA natif (duos/IK)** : `src/features/sims4-comparison/sims4Asm.ts` (`CuddlePlayer`, `loadCuddle`, `Contacts` IK) |
| **`SuperInteraction`** | Interaction déclarative (objet cible, slot, état ASM, transition de tenue, durée, disponibilité) | `src/features/scene/character/sims4Tuning.ts` (`SuperInteraction`) |
| **`OutfitCategory`** | Catégorie de tenue de l’acteur (`EVERYDAY`, `SLEEP`, `BATHING`, `UNDERWEAR`) | `src/features/scene/character/sims4Tuning.ts` (`OutfitCategory`, `OUTFIT_LABELS`) |
| **`Schedule` / `RoleState` (Routines)** | Enchaînement horaire de `SuperInteraction` et de blocs réutilisables (ex. bloc salle de bain commun à `08:00` et `23:30`) | `src/features/scene/character/simsRoutines.ts`, `src/features/scene/character/simsMorning.ts` |
| **`SmartObject` / Slots** | Ancres physiques, emplacements réservables et exclusivité (séparés des animations/événements) | `src/features/scene/ai/smartObjectRegistry.ts` (slots physiques), `src/features/scene/ai/slotInteractions.ts` (animations & durées par défaut, feuille pure), `src/features/scene/ai/buildSlotSequence.ts` (séquences d’actions/portes), `src/features/scene/ai/leisureSlotPools.ts` (pools danse/yoga/duo & répétitions), `src/features/scene/character/simsSmartObject.ts`, `src/features/scene/character/simsInteractions.ts` (`INTERACTION_EVENTS`), `src/features/scene/character/simsFurnitureQueue.ts` |
| **Queue d’interactions & Agenda** | File de commandes par acteur et rendez-vous planifiés | `src/features/scene/character/simsaCommands.ts`, `src/features/scene/character/simsAgenda.ts`, `src/features/sims4-comparison/SimsAgendaPanel.tsx` |
| **Besoins, Humeurs & Relations** | État domestique, préférences, humeurs temporaires et souvenirs de duo | `src/features/scene/character/simsProfiles.ts`, `src/features/scene/character/simsaLife.ts`, `src/features/scene/character/simsMoods.ts`, `src/features/scene/character/simsRelationships.ts`, `src/features/scene/character/simsHousehold.ts` |
| **Sauvegardes & Bilan de journée** | Checkpoints, sauvegardes nommées et comparaison de journées simulées | `src/features/scene/character/simsDayCheckpoint.ts`, `src/features/scene/character/simsNamedSaves.ts`, `src/features/scene/character/simsDayReport.ts`, `src/features/sims4-comparison/SimsDayReport.tsx` |

---

## 2. Flux d’exécution d’une routine & d’une ASM

```mermaid
flowchart LR
    R["RoutineDef (Schedule)<br/>ex. dinatih_wake_up 08:00"] --> B["RoutineBlock partagé<br/>salle_de_bain_hygiene"]
    B --> SI["SuperInteraction<br/>smartObjectId / slotId / outfitChange"]
    SI --> SO["SmartObject & OccupancyManager<br/>réservation + navigation"]
    SO --> ASM["AsmStateMachine<br/>transition -> loop -> exit"]
    ASM --> RT["sims4AurigRuntime.ts<br/>lecture sur squelette auRig"]
```

- **Fail Fast** : `walkAsmChain`, `asmDuration` et `sampleAsmState` (dans `sims4Tuning.ts`) lèvent explicitement une erreur si un état est manquant, si un cycle est détecté, si un rôle est absent ou si une durée est invalide/négative.
- **Deux niveaux d’ASM** qui cohabitent volontairement sans sur-abstraction :
  1. **ASM légère (`sims4Tuning.ts` + `simsStudioAsm.ts`)** : utilisée par les scènes du Studio (`simsDuoScenes.ts`, `Sims4StudioHud.tsx`) et les routines déclaratives (`simsRoutines.ts`).
  2. **ASM complète EA (`src/features/sims4-comparison/sims4Asm.ts`)** : lit les fichiers JSON extraits directement des archives du jeu (`bed-cuddle-asm-v1.json`) avec `variants`, `controllers` (`startFrame`, `endFrame`, `loops`, `speed`, `transitionIn`/`Out`), `mirror` et `contacts` IK.

---

## 3. Cartographie des fichiers du projet

### Contrats, routines & runtime Studio (`src/features/scene/character/`)

- `sims4Tuning.ts` : contrats communs `OutfitCategory`, `OUTFIT_LABELS`, `InteractionAvailability`, `AsmStateNode`, `AsmStateMachine`, `SuperInteraction`, ainsi que `asmDuration()` et `sampleAsmState()`.
- `simsStudioAsm.ts` : séquences d’animation du Studio (`DEFAULT_STUDIO_SEQUENCE`, `APERITIF_SEQUENCE`), compilées en `AsmStateMachine<'host' | 'guest'>` via `toStudioAsm()` puis échantillonnées par `studioSequenceFrame()` et `studioSequenceDuration()`.
- `simsRoutines.ts` : définition des routines de `dinatih` (`salle_de_bain_hygiene`, `dinatih_wake_up` à `08:00`, `dinatih_bedtime` à `23:30`) et résolution des blocs (`resolveRoutineSteps()`).
- `simsMorning.ts` : suivi quotidien matinal par acteur, alimenté directement depuis les `RoutineDef` `wake` (`getActorRoutines`, `resolveRoutineSteps`) avec repli `DEFAULT_STARTS` pour les colocataires sans routine dédiée.
- `sims4AurigRuntime.ts` : chargement et adaptation des clips `auRig` (mise à l’échelle `b__ROOT_bind__`, cache des clips embarqués et à la demande, nettoyage des squelettes).
- `simsProfiles.ts` : registre des Sims du foyer (`EXTRA_SIMS`, `SIMS_LABELS`, `SIMS_APPEARANCE`, `SIM_PROFILES`).
- `simsInteractions.ts` : table `LOCATIONS` (liaison activité → `smartObjectId` / `slotId`), événements/durées d’interaction (`INTERACTION_EVENTS` : `computer`, `flush`), construction des routes (`interactionRoute()`) et gestion des appareils (`fridge`, `oven`, `cookMeal`).
- `simsSmartObject.ts` : résolution d’un slot `SmartObject` cliqué/survolé en instructions exécutables.
- `simsDuoScenes.ts` : orchestration des scènes à deux ou en groupe (utilise `studioSequenceFrame()` et `studioSequenceDuration()`).
- `simsaCommands.ts` : typage des commandes manuelles et files d’ordres du joueur.
- `simsaDomestic.ts` & `simsaLife.ts` : interactions domestiques (tasse, sommeil, repas `breakfast`/`cold`/`hot`).

### Interface Inventaire (`src/features/inventory/`)

- `CharacterRoutinesSection.tsx` : section **Routines de vie (Modèle Sims 4)** affichée sur la fiche inventaire d’un personnage (actuellement `dinatih`), avec horaire, bloc commun, transitions de tenue, `smartObjectId / slotId`, durées et état d’avancement (`Prêt`, `Tenue à ajouter`, `Prop à ajouter`, `À orchestrer`).
- `Inventory.tsx` : intègre `<CharacterRoutinesSection actorId={item.id} />` dans `ItemDetailContent`.

### Comparateur & outils Studio Sims 4 (`src/features/sims4-comparison/`)

- `sims4Asm.ts` : parseur/lecteur `CuddlePlayer` pour les véritables ASM extraites de Les Sims 4.
- `sims4HouseholdAnimations.ts` : mapping des activités domestiques (`shower`, `bath`, `teeth`, `toilet`, `eat`, `tableTalk`, `tableListen`, `visitDrink`, etc.) vers les noms de clips `auRig`.
- `Sims4StudioHud.tsx` : panneau de contrôle du Studio Sims (incluant l’éditeur des phases `transition` / `loop` / `exit` de `simsStudioAsm.ts`).
- `SimsAgendaPanel.tsx` : interface d’agenda (dîners, visites).
- `SimsDayReport.tsx` & `SimsSavedDays.tsx` : bilan et comparaison de journées simulées.
- `sims4DinatihPreset.json` / `sims4DinatihDressedPreset.json` : préréglages de `dinatih`.

### Pipeline Python & plugin Vite (`scripts/`)

- `scripts/sims4-animation-plugin.ts` : middleware Vite de développement servant les clips et ASM à la volée depuis l’installation locale du jeu vers `public/animations/sims4/cache/`.
- `scripts/sims4_pipeline/sims4_formats.py` : parseur Python pur DBPF 2.1, `RIG`, `CLIP_HEADER` et `CLIP` (`_pilC3S_`).
- `scripts/sims4_pipeline/sims4_asm.py` : extraction Python des graphes ASM, contrôleurs et cibles IK.
- `scripts/sims4_pipeline/sims4_ondemand_worker.py` : worker à la demande appelé par Vite.
- `scripts/sims4_pipeline/build_sims4_catalog.py` : indexation des animations adultes dans `public/animations/sims4/catalog.json`.
- `scripts/sims4_pipeline/build_dinatih.py` : génération du modèle `dinatih` (rig `auRig`).
- `scripts/sims4_pipeline/export_sims4_mixamo_clips.py` : retargeting `auRig` → Mixamo T-pose.

---

## 4. Pages locales & commandes utiles

| Usage | URL / Commande |
| --- | --- |
| Studio principal & fiche inventaire | `http://localhost:5173/` |
| Comparateur Sims 4 côte à côte | `http://localhost:5173/sims4-comparison.html` |
| Atelier Create Sims’ Styles | `http://localhost:5173/create-sims-styles.html` |
| Comparateur duos Astra / WickedWhims | `http://localhost:5173/sims4-duo-astra.html` |
| Régénérer le catalogue des animations | `python3 scripts/sims4_pipeline/build_sims4_catalog.py` |
| Régénérer `dinatih` | `python3 scripts/sims4_pipeline/build_dinatih.py` |
| Vérifier les types TypeScript | `npx tsc --noEmit` |

---

## 5. État actuel & prochaines étapes vers un mod Sims 4

Pour pouvoir traduire un jour nos routines quasi 1:1 en **Tuning XML / Python Sims 4**, les prochaines briques à ajouter sur cette base sont :

1. **Bascule de tenues réelle (`OutfitCategory`)** : brancher `outfitChange` (`BATHING`, `UNDERWEAR`, `EVERYDAY`, `SLEEP`) sur le rendu 3D de `dinatih` et le dépôt/reprise du pyjama sur le Dröna Est.
2. **Props & interactions manquants** : distinction selles aux toilettes, serviette sur le séchoir, application de lait corporel, sortie jardin 15 min avec téléphone.
3. **Ordonnanceur de `RoutineDef`** : remplacer la logique dédiée de `simsMorning.ts` par un moteur qui déclenche toute routine `wake` / `bedtime` / `meal` / `cleaning` selon l’horloge simulée et empile ses `SuperInteraction` dans la file de l’acteur.
4. **Enrichissement des `SuperInteraction`** : ajouter au besoin les champs `preconditions` (posture, disponibilité), `outcome` (effets sur besoins/humeurs) et les transitions `ASM` paramétrées (`mirrored`, `outfit`).
