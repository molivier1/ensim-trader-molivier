## Dashboard's URL: https://molivier1.github.io/ensim-trader-molivier/

Le graphique des portefeuilles affiche les valeurs absolues des participants et baselines cochés dans le classement. L'historique de `docs/data/ranking_history.json` est reconstitué à partir des versions de `docs/data/leaderboard.json` dans le [dépôt officiel](https://github.com/exofri/ensim-trade-center), puis prolongé automatiquement par GitHub Actions.

La vue par défaut couvre les sept jours précédant le dernier classement disponible ; le sélecteur permet d'afficher l'historique complet. Le survol indique le participant, le numéro officiel du tick, sa date et le montant du portefeuille. Les numéros de tick sont associés aux horodatages du flux officiel du marché.

Seuls les comptes présents dans le classement actuel sont conservés. Les valeurs antérieures à l'inscription et les observations manquantes ne sont pas inventées ; les instantanés reconstruits conservent leur commit source.

Pour reconstruire l'historique depuis une copie locale complète du dépôt officiel :

```powershell
python scripts/ranking_history.py --repository .local-experiments/official-history
```

Sans `--repository`, le script ajoute le dernier classement officiel à l'historique existant. Son échec éventuel dans le workflow ne bloque pas la publication des décisions de trading.
