# Pipeline Les Sims 4 → Blender CLI → Three.js (Linux natif)

Pipeline 100 % natif Linux (Python 3 standard library + Blender CLI `--background`) pour extraire les squelettes (`RIG`, `0x8EAF13DE`) et animations (`CLIP`, `0x6B20C4F3` / `_pilC3S_`) directement depuis les archives `.package` DBPF 2.1 de **Les Sims 4 (Steam)**, les convertir en `.glb` avec pistes NLA distinctes, et les comparer dans l'application Three.js.

## Scripts

- `sims4_formats.py` : parseur Python pur (zéro dépendance pip) pour DBPF 2.1 (zlib `0x5A42` / brut `0x0000`), `RIG` v3/v4 (`0x8EAF13DE`), `CLIP_HEADER` (`0xBC4A5044`) et `CLIP` (`0x6B20C4F3`, décodeur complet `_pilC3S_` : quaternions quantifiés 12 bits + flags de signe `0x14`, vecteurs 10 bits `0x12`, palettes `0x03`, constantes `0x0b`/`0x0c`/`0x11`) ainsi que l'assemblage des demi-pas de locomotion (`LFoot` + `RFoot` → cycle complet bouclé sur place).
- `extract_sims4_assets.py` : auto-détecte le dossier `The Sims 4` dans Steam (natif, Flatpak, bibliothèques `libraryfolders.vdf`, ou téléchargement en cours), liste ou extrait le squelette adulte `auRig` (`0xd057fcc534c1bcbb`, 165 os) et le lot d'animations sélectionnées, avec garde-fou anti-saturation à **500 Mo** (`--max-size-mb 500`).
- `convert_sims4_to_glb.py` : script Blender CLI (`blender --background --python ...`) construisant l'armature `Sims4_auRig` + un mannequin articulé skinné (tête alignée sur `b__L_Eye__` = 174,5 cm, sommet crâne ~184,3 cm, visière d'orientation `+Z` et plumbob séparé), important chaque animation en Action/piste NLA dédiée (compatible Blender 5.x Slotted Actions / Channelbags), et exportant `public/models/sims4_reference_animations.glb` + `public/models/sims4_reference_animations.meta.json`.
- `export_sims4_mixamo_clips.py` : retargeter Python pur convertissant les animations `auRig` (A-pose, `b__ROOT_bind__` + `b__Pelvis__`) vers des fichiers `.glb` canoniques Mixamo T-pose dans `public/animations/sims4/` et générant `src/features/scene/animations/sims4Manifest.ts` (enregistré dans `animationRegistry.ts` et filtrable sous « Les Sims 4 » dans le sélecteur d'animations pour tous les personnages du studio).
- `build_sims4_catalog.py` : indexe **toutes les 23 080 animations adultes** (`a_`, `a2a_`, `a2o_`, `a2c_`, `a2i_`, `a2p_`, `a2b_`) réparties dans les 52 archives `.package` du jeu (jeu de base + packs `Delta/EP/GP/SP`) dans `public/animations/sims4/catalog.json` (~1,85 Mo, avec offsets DBPF exacts).
- `sims4_ondemand_worker.py` + `scripts/sims4-animation-plugin.ts` : middleware Vite de développement extrayant et convertissant n'importe quelle animation du catalogue en ~10–100 ms à la volée vers `public/animations/sims4/cache/` (format Mixamo T-pose `.glb` pour les personnages du studio et format `auRig` `.aurig.glb` pour le mannequin de référence Sims 4).
- `run_sims4_pipeline.py` : orchestrateur en une commande (extraction → conversion Blender CLI → export Mixamo retargeté).

## Commandes courantes

```bash
# 1. Lister les animations adultes disponibles correspondant à un motif
python3 scripts/sims4_pipeline/extract_sims4_assets.py --list --filter "dance|walk|idle" --max-clips 30

# 2. Régénérer le catalogue complet des 23 080 animations adultes (~12s)
python3 scripts/sims4_pipeline/build_sims4_catalog.py

# 3. Exécuter le pipeline complet du lot essentiel (15 animations)
python3 scripts/sims4_pipeline/run_sims4_pipeline.py
```

## Visualisation dans l'application Three.js

- **Comparateur dédié côte à côte** : `http://localhost:5173/sims4-comparison.html` (catalogue complet des clips adultes, Sims 4 `auRig` à gauche, personnage du studio au choix à droite, toise cm, squelettes touche `K`, lecture/pause `Espace`).
- **Dans le Studio principal** : ouvrir `http://localhost:5173/?sims4=1` ou le menu `+` → **Catalogue Sims 4 (23 080)** / **Sims 4 (`auRig`) en scène**.

**Lara Sim** forme une scène multi-acteurs avec Simsa. Dans le Studio, **Personnaliser Lara Sim** permet de choisir une morphologie, des vêtements, une coiffure et les accessoires. Le serveur Vite génère les variantes à partir du catalogue CAS local. Le comparateur présente les tenues par défaut de **Lara Sim** et **Lucia Sim**. Pour les régénérer depuis l’installation locale du jeu, exécuter `python3 scripts/sims4_pipeline/build_sims4_lara.py` et `python3 scripts/sims4_pipeline/build_sims4_lucia.py`.

**dinatih** utilise les pièces CAS masculines de l’installation locale. Le script applique la carnation, les détails musculaires et les proportions de son préréglage avant d’exporter le personnage sur le même squelette `auRig`. Pour le régénérer, exécuter `python3 scripts/sims4_pipeline/build_dinatih.py`.

**Create Sims’ Styles** est accessible sur [l’atelier local](http://localhost:5173/create-sims-styles.html) avec `npm run dev`. Au premier chargement, le serveur lit les archives du jeu pour indexer les pièces CAS adultes. L’atelier génère un aperçu pour les variantes dont les ressources locales sont lisibles, sur dinatih, le Sims standard ou Lucia Sims. Le catalogue exclut les pièces dont les ressources 3D référencées sont indisponibles. Les filtres de matière, de longueur et de texture des cheveux utilisent les tags CAS. Les styles de coiffure comme les tresses et les couettes sont repérés dans le nom des modèles. Chaque référence fournit le nom CAS, le pack, l’archive et la clé type-groupe-instance. [Structure CASP](https://github.com/CmarNYC-Tools/TS4SimRipper/blob/main/src/CASP.cs) · [Emplacements CAS](https://thesims4moddersreference.org/tutorials/modifying-sim-appearances/)

Dans le comparateur, sélectionner un clip `a2a_bed_cuddle_asleep_…_x` ou `_y` ouvre la même variante pour les deux rôles. **Jouer l’interaction** passe par `Start` et `Asleep_Idle`. **Terminer** joue `Stop`. Le worker Vite lit l’ASM, les cibles IK et le rig de `bedDoubleC_01_set1` depuis l’installation locale. Le comparateur lie le repère virtuel `bedIKRef` à `b__ROOT__` du modèle du lit. Lorsque seul le `CLIP_HEADER` existe, sa durée participe à l’horloge et le lit garde sa pose de repos. Les acteurs conservent leur placement natif par rapport à `bedIKRef` et aux slots `b__subroot__0` / `b__subroot__1` du lit (et sont translatés de `STUDIO_BED_MATTRESS_Y - blanketY` sur le lit UTÅKER du Studio).

La page `http://localhost:5173/sims4-multi-actor-astra.html` filtre le catalogue par catégorie et joue en continu les boucles qui possèdent une piste pour chacun des deux rôles. Cuddle conserve son placement lié au lit. Le réglage de distance est disponible pour les scènes multi-acteurs sans objet partagé.

```bash
python3 -m unittest discover -s tests/assets -p test_sims4_cuddle.py
```

## Scènes multi-acteurs Astra et packs WickedWhims

Ouvrir http://localhost:5173/sims4-multi-actor-astra.html pour comparer six couples à la même image. Sur les deux boucles Bed Cuddle Asleep, « Adapter les corps » applique la correction de portée aux rigs du Studio. « Cibles des poignets » affiche les cibles des rôles X et Y.

Avec le catalogue Sims 4 et le jeu installés, importer les fichiers de tuning et de clips ensemble. Chaque appel remplace le catalogue local avec les scènes des fichiers indiqués.

```bash
python3 scripts/sims4_pipeline/import_wickedwhims.py sources_backup/wickedwhims/*.package
```

La catégorie WickedWhims liste les scènes à deux acteurs. Le manifeste local `public/animations/sims4/cache/ww/scenes.json` associe les clips par identifiant de rôle, avec la position en centimètres, la rotation en radians et la durée commune en secondes. Il conserve les emplacements compatibles, les étapes et les références aux accessoires et aux pistes d’objet. Le comparateur joue les pistes des acteurs. Les fichiers sources et le cache généré restent locaux.
