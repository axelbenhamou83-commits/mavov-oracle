# Olympe — branche de développement

Cette branche est isolée de `main` et ne déclenche pas de remplacement volontaire du site public.

## Source de référence
Le ZIP source téléchargé depuis le déploiement Netlify `6b0dc1711bc689828076617b` est la source de référence. Son archive indique le snapshot `dc0124c8128a1e40488abdfe0fec7b676248d2c6`. Le dépôt `main` était en retard par rapport à ce snapshot.

## Architecture cible
- Site public Netlify conservé.
- Olympe dans une interface privée séparée.
- Supabase pour authentification, réservations, disponibilités et contenu.
- Netlify Functions pour les opérations serveur et les secrets.
- PayPal explicitement hors périmètre tant que le compte n'est pas prêt.

## Sécurité et publication
Ne jamais exposer la clé Supabase service-role dans le navigateur. Les comptes administrateurs doivent être explicitement autorisés. Ne pas fusionner cette branche vers `main` et ne pas publier en production avant validation fonctionnelle et accord explicite.

## Configuration requise avant activation
Créer un projet Supabase et renseigner les variables d'environnement côté Netlify : `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`. La clé service-role reste uniquement côté serveur. Les deux adresses administrateur doivent être ajoutées à la liste d'autorisation avant activation de l'accès.
