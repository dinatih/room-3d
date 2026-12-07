# Feuille de route du Studio Sims

**Prochain point à traiter — 9.** Rendre le stock du frigo et la vaisselle sale visibles dans la scène. Réutiliser l’état du foyer et la mise en scène des assiettes des repas partagés.

Pour reprendre dans une nouvelle conversation, ouvrir le dépôt `room-3d` et demander « Lis `docs/sims-studio-roadmap.md` et réalise uniquement le prochain point. » Mettre à jour cette feuille de route avec le résultat et les vérifications avant de passer au suivant.

Pour les commits qui réalisent un point, préfixer le titre par « Studio Sims — point N » et indiquer le prochain point dans le corps du message. Le commit `5e1e8cd9`, intitulé « Mettre les Sims à l’abri quand la météo se dégrade », correspond au point 8.

| Point | Évolution | État |
| --- | --- | --- |
| 1 | Fluidifier les passages étroits. Les Sims se rangent pour se laisser passer et indiquent qui ils attendent. | Livré dans `33656780`. |
| 2 | Rejoindre ou quitter une discussion en cours. Un Sim peut aussi aller aux toilettes et revenir pendant que le groupe continue. | Livré dans `33656780`. |
| 3 | Varier les repas selon l’heure, la faim et le stock. Petit-déjeuner, repas froid, plat chaud ou restes. | Livré dans `a99928ab`. |
| 4 | Partager la préparation et le service. Un convive met la table, puis deux Sims se répartissent le débarrassage et la vaisselle. | Livré dans `33656780`. |
| 5 | Passer un objet du placard à la main, à la table ou à l’évier, et pouvoir le reprendre plus tard. | Première version dans `bb5ea38d`. La tasse de la visite passe de la main à la table puis à l’évier. Le retrait du placard reste une interaction distincte. |
| 6 | Donner à chaque Sim ses préférences de repas, de table et de détente. | Livré dans `bb5ea38d`. |
| 7 | Accueillir un invité à la porte, lui proposer une boisson ou partager un repas, puis le raccompagner. | Livré dans `bb5ea38d`. |
| 8 | Adapter les activités au lieu et à la météo. Préférer le repos à l’abri et déplacer une discussion si des assises intérieures sont libres. | Livré dans `5e1e8cd9`. Déplacement testé en logique, rendu en scène à vérifier. |
| 9 | Montrer l’état de la maison. Laisser voir les assiettes sales sur la table ou près de l’évier et dégarnir les étagères du frigo selon le stock. | À faire. |
| 10 | Ajouter des activités de groupe autour d’un objet commun. Cartes, télévision ou apéro autour d’un plateau, avec une place et un rôle par Sim. | À faire. |
| 11 | Créer un éditeur ASM pour assembler les arrivées, transitions, boucles et sorties, définir les rôles, objets et contacts IK, puis tester sur plusieurs modèles. | À faire. |
| 12 | Accélérer une journée des quatre Sims et produire un bilan des attentes, repas partagés, meubles saturés et trajets abandonnés. | À faire. |
