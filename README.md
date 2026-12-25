# Fleurs, oiseaux et arbres

Site statique (HTML, CSS, JavaScript), sans installation : ouvrir `index.html` ou le publier avec GitHub Pages.

- `data.js` : les 75 fiches de départ (noms français et arabes, photos, crédits)
- `textes.js` : description, utilité, taille, période et lieu de chaque fiche
- `images/` : les photos, issues d'iNaturalist (CC0 et CC BY 4.0)
- `app.js` : mot de passe, fiches, sélection, impression, ordre, espace admin

Les modifications faites dans l'espace admin sont enregistrées dans le navigateur utilisé (IndexedDB),
pas dans ce dépôt (sur Claude, elles vont dans une base partagée). Le bouton « Sauvegarder dans un fichier » permet de les emporter ailleurs.

Le mot de passe est vérifié dans le navigateur : il décourage les curieux mais ne protège pas des données sensibles.
