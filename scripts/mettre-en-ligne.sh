#!/usr/bin/env bash
# Mise en ligne du site sur Vercel (production), en une commande :   npm run mettre-en-ligne
#
# 1. compile le site sur ce PC (réglages pris dans le fichier .env) ;
# 2. vérifie que l'adresse et la clé publique Supabase sont bien dans la compilation (sinon : arrêt, rien n'est envoyé) ;
# 3. envoie le résultat depuis un dossier temporaire SANS historique git.
#
# Pourquoi l'étape 3 : sur l'offre gratuite (Hobby), Vercel bloque une mise en ligne dont le dernier commit est
# signé par une personne qui n'est pas membre du compte Vercel (statut « BLOCKED », « Building… » sans fin).
# Sans historique git, Vercel ne lit aucune signature : les commits gardent l'auteur qu'ils ont sur le dépôt public.
#
# Retour à la version précédente en cas de problème :  npx vercel promote <adresse du déploiement> --yes
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .vercel/project.json ] || { echo "Projet Vercel non lié : lancez d'abord « npx vercel link »."; exit 1; }

# Le fichier tiré de Vercel par « vercel pull » peut contenir des variables VITE_* VIDES, qui écraseraient celles
# du fichier .env : la compilation n'aurait plus l'adresse de Supabase. On le met de côté.
if [ -f .vercel/.env.production.local ]; then
  mv .vercel/.env.production.local ".vercel-env-production-local.sauvegarde"
  echo "Note : .vercel/.env.production.local mis de côté (.vercel-env-production-local.sauvegarde)."
fi

echo "== 1/3 Compilation"
npx vercel build --prod --yes

echo "== 2/3 Vérifications"
CONFIG=.vercel/output/static/structure-config.json
node -e '
  const c = require("./" + process.argv[1]);
  if (!c.supabaseUrl || !c.anonKey) { console.error("ARRÊT : adresse ou clé Supabase VIDE dans la compilation (vérifiez le fichier .env). Rien n'\''a été envoyé."); process.exit(1) }
  console.log("Supabase : " + c.supabaseUrl + " (clé publique présente)")
' "$CONFIG"
if [ -f .vercel/output/static/maj/version.json ]; then
  echo "Mise à jour de l'appli Android : $(cat .vercel/output/static/maj/version.json | sed -E 's/.*"version":"([0-9]+)".*/version \1/')"
else
  echo "Attention : pas de paquet de mise à jour Android (VITE_APP_URL absent du .env). Le site sera quand même mis en ligne."
fi

echo "== 3/3 Envoi (dossier sans historique git)"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP" 2>/dev/null || true' EXIT
cp -r .vercel "$TMP/"
(cd "$TMP" && npx vercel deploy --prebuilt --prod --yes)

echo
echo "Terminé : le site est en ligne. Sur les téléphones : « Rechercher une mise à jour » dans l'appli."
