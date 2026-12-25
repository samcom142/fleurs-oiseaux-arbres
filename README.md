# Fleurs, oiseaux et arbres

Site statique (HTML, CSS, JavaScript), sans installation : ouvrir `index.html` ou le publier avec GitHub Pages.

- `data.js` : les 75 fiches de départ (noms français et arabes, photos, crédits)
- `textes.js` : description, utilité, taille, période et lieu de chaque fiche
- `images/` : les photos, issues d'iNaturalist (CC0 et CC BY 4.0)
- `app.js` : mot de passe, fiches, sélection, impression, ordre, espace admin

Sur GitHub Pages, les modifications de l'espace admin restent d'abord sur l'appareil. Le bouton « Mettre en ligne »
les écrit dans `modifs.json` et `ajouts/` de la branche `gh-pages`, avec une clé GitHub limitée à ce dépôt et gardée
dans le navigateur. Ne jamais écrire cette clé dans le dépôt. Pour livrer du code : fusionner `main` dans `gh-pages`,
sans l'écraser. Sur Claude, les modifications vont dans une base partagée.

Le mot de passe est vérifié dans le navigateur : il décourage les curieux mais ne protège pas des données sensibles.
