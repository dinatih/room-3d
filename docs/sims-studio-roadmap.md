# Feuille de route du Studio Sims

**Les points 1 à 18, 23 et 24 sont traités.**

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
| 9 | Montrer l’état de la maison. Laisser voir les assiettes sales sur la table ou près de l’évier et dégarnir les étagères du frigo selon le stock. | Première version livrée. Les assiettes des repas collectifs restent sur leur table, les autres s’empilent près de l’évier et le frigo reflète le stock physique. |
| 10 | Ajouter des activités de groupe autour d’un objet commun. Cartes, télévision ou apéro autour d’un plateau, avec une place et un rôle par Sim. | Livré avec l’apéro au jardin. Le plateau est partagé par table et chaque participant a sa place et sa tasse. |
| 11 | Créer un éditeur ASM pour assembler les arrivées, transitions, boucles et sorties, définir les rôles, objets et contacts IK, puis tester sur plusieurs modèles. | Livré pour les groupes et les animations assises disponibles. L’arrivée, le lieu et la distribution utilisent les sélecteurs du Studio. Transition, boucle, sortie et objet sont réglables. Le panneau de contacts existant reste disponible pour le calage par modèle. |
| 12 | Accélérer une journée des quatre Sims et produire un bilan des attentes, repas partagés, meubles saturés et trajets abandonnés. | Livré dans Journée et navigation. L’horloge avance à ×10, le bilan comptabilise les attentes et occupations observées ainsi que les repas partagés et les trajets abandonnés. |
| 13 | Diriger les quatre Sims avec une file d’actions par Sim. | Les files durent le temps de la session. Le joueur peut déplacer et retirer les commandes en attente, puis annuler celle en cours. Les interruptions urgentes passent par une étape sûre. Tests de l’ordre sur deux Sims, de l’annulation avec une douche réservée et de la reprise du repas ou de la discussion. |
| 14 | Commander le Sim sélectionné depuis les menus d’objets. | Frigo, cabine de douche, canapé Ouest et tables du jardin utilisent le registre commun. Vérification du choix de la table en test unitaire et de l’ajout au menu du frigo dans le Studio. |
| 15 | Donner aux Sims des humeurs temporaires. | Les repas terminés, les repos terminés et les trajets abandonnés modifient l’humeur pour une heure simulée. Elle départage les loisirs disponibles. |
| 16 | Garder des souvenirs entre Sims. | Chaque duo conserve cinq moments marquants. Les désaccords influencent les invitations spontanées jusqu’à une réconciliation. |
| 17 | Planifier un dîner ou une visite à une date et une heure simulées. | L’agenda sauvegarde le rendez-vous et son statut. Il réessaie pendant une heure simulée et ignore les rendez-vous dépassés par un saut d’horloge. Tests du retard à ×10, du lancement unique, de la modification, de l’annulation, de l’expiration et du rechargement. |
| 18 | Acheter des ingrédients à partir de quatre portions physiques. | Un crédit par portion, 12 crédits au réveil simulé. Le débit et le stock sont sauvegardés ensemble. Tests de l’achat partiel, du motif de budget épuisé et du renouvellement. Solde et dernier achat vérifiés dans Maison et relations. |
| 23 | Enregistrer et charger des sauvegardes nommées du foyer. | Les quatre Sims se placent à une étape stable. L’enregistrement conserve les besoins, les humeurs, les relations, la maison, le stock, le budget et l’agenda. |
| 24 | Comparer deux journées simulées. | Deux essais de 24 h à ×10, par temps sec puis sous la pluie, utilisent la même sauvegarde. Le bilan affiche les écarts et la session est restaurée à la fin ou à l’annulation. |
