# Stratégie de trading

Le portefeuille utilise une règle différente pour chaque produit.

## A : profiter des cycles

Le prix de A a oscillé autour d'un niveau relativement stable dans l'historique observé. La stratégie cherche à acheter dans les zones basses et à vendre dans les zones hautes.

- Les seuils sont fixes : **4,40** pour la zone basse et **5,40** pour la zone haute.
- Au-delà de 1 000 unités détenues, elle attend que le pic estimé approche avant de vendre progressivement l'excédent, même si le prix est entre les deux seuils.
- En dessous ou au niveau du seuil bas, elle achète progressivement jusqu'à 1 000 unités au maximum, selon le budget disponible.
- Au-dessus ou au niveau du seuil haut, elle vise la vente progressive de toute la position, près du pic estimé.
- Entre les deux seuils, elle conserve la position une fois l'excédent vendu.

Le pic est estimé avec le même modèle sinusoïdal et la même tendance que le graphique, sur les 240 derniers prix au maximum. La vente démarre lorsque le pic estimé est dans un nombre de ticks inférieur ou égal au nombre de ventes nécessaires ; elle reste autorisée jusqu'à cinq ticks après le pic estimé. Avec moins de 160 observations, ou si aucun pic ne peut être estimé, le script attend et ne vend pas A. Le modèle est recalculé à chaque exécution : son estimation peut changer et ne garantit ni le pic réel ni une vente complète avant mardi.

Ces seuils reflètent les cycles observés et ne garantissent ni un rebond ni une vente au sommet. La cible est exprimée en unités et n'entraîne pas de rééquilibrage lié aux variations de la valeur du portefeuille.

## B : acheter en zone basse et vendre en zone haute

B suit des seuils dynamiques issus du même ajustement sinusoïdal avec tendance linéaire que le graphique, sur les **240 derniers ticks observés au maximum**, avec au moins **160 observations**. La période du cycle est estimée à partir de ces prix.

La tendance centrale est le niveau de la composante linéaire au tick courant. L'amplitude est la distance entre cette tendance et les extrêmes de la composante sinusoïdale. Les seuils sont recalculés à chaque nouveau tick :

- **Seuil haut = tendance centrale + 0,60 × amplitude.** À partir de ce seuil, la cible est zéro unité : vendre progressivement toute la position, sans attendre le tick exact du sommet.
- **Seuil bas = tendance centrale − 0,60 × amplitude.** À ce seuil ou en dessous, acheter progressivement jusqu'à **1 000 unités maximum**, selon le cash disponible. Aucun achat n'est demandé si ce plafond est déjà atteint.
- **Entre les deux seuils : conserver la position.** Il n'y a pas de rééquilibrage vers un pourcentage du portefeuille.

Le coefficient 0,60 est un choix de stratégie : il crée des zones suffisamment larges pour répartir les ordres, limités à 100 unités par produit et par tick. Si le cycle n'est pas estimable ou son amplitude est négligeable, B est conservé sans achat ni vente.

Chaque décision réévalue la zone : sortir de la zone haute suspend les ventes, même si la position n'est pas encore vide. Le modèle et la cadence réelle du marché ne garantissent ni une liquidation complète avant mardi ni un achat au minimum. Dans le graphique de B, les seuils suivent la tendance du modèle actuel sur sa fenêtre d'ajustement ; ils ne constituent pas un historique des seuils utilisés par l'algorithme aux dates passées.

## C : exploiter les cycles avec une position limitée à 500 unités

C utilise la même logique de seuils dynamiques que B, ajustée indépendamment sur ses propres prix : **tendance centrale ± 0,60 × amplitude**, avec les **240 derniers ticks au maximum** et au moins **160 observations**. Le cycle et la tendance de C sont estimés séparément de ceux de B ; une tendance baissière fait aussi descendre les seuils.

Pour C, l'ajustement porte sur les logarithmes des prix, puis les valeurs sont reconverties en prix. La tendance et l'amplitude évoluent ainsi proportionnellement au niveau du produit : les oscillations peuvent diminuer progressivement sans devenir négatives ni être aplaties à un plancher artificiel. Le graphique utilise directement cette projection, sans lui ajouter l'écart du dernier prix au modèle.

Les deux extrêmes théoriques au tick courant sont obtenus par exponentiation de la tendance logarithmique plus ou moins l'amplitude logarithmique. La tendance centrale utilisée pour les seuils est le milieu de ces deux extrêmes, et l'amplitude leur demi-écart. Les seuils restent donc à ±60 % de cette amplitude en unités de prix et suivent la même évolution proportionnelle que la projection.

Sur l'historique disponible au tick 391, une vérification chronologique sur trois blocs de 24 ticks, prédits après les ticks 319, 343 et 367 sans utiliser les observations futures pour l'ajustement, donne une erreur RMSE de 0,078 contre 0,187 pour l'ancienne projection linéaire raccordée au dernier prix. Cette comparaison porte sur des horizons de 24 ticks ; elle ne valide pas la précision à 200 ticks.

- **En zone haute :** viser zéro unité et vendre progressivement toute la position, sans attendre le sommet exact.
- **En zone basse :** acheter progressivement jusqu'à **500 unités maximum**, selon le cash disponible. Aucun achat n'est demandé si ce plafond est déjà atteint.
- **Entre les seuils :** conserver la position. Sans cycle estimable ou avec une amplitude négligeable, aucun achat ni vente n'est demandé.

Le plafond plus bas tient compte des cycles plus courts de C : une position de 500 unités représente cinq ordres de 100 unités. Les zones sont réévaluées à chaque tick ; leur durée et la cadence du marché ne garantissent pas une entrée ou une sortie complète sur un cycle. Les seuils affichés correspondent au modèle actuel, comme pour B.

## Exécution et réserve

Chaque demande est limitée à 100 unités par produit et par tick. Atteindre une cible ou vendre une grande position peut donc prendre plusieurs ticks. Le signal représente une demande, pas une transaction confirmée : par exemple, `1` demande l'achat de 100 unités et `-1` leur vente.

Les achats sont limités par le cash disponible, en gardant une réserve de 50 au prix connu lors du calcul. Les ventes prévues ne sont pas comptées dans ce budget. Le marché exécute toutefois les ordres à son nouveau prix : si les prix montent entre le calcul et l'exécution, la réserve de 50 n'est pas garantie. Les parts effectives peuvent également changer avec les prix et la limite de 100 unités.

Le workflow prévu toutes les 30 minutes recalcule les demandes et met à jour le journal. Le marché peut réutiliser la dernière demande si le workflow prend du retard : une demande ancienne peut donc être exécutée à nouveau. Le tableau de bord montre les demandes générées, sans confirmer leur exécution.
