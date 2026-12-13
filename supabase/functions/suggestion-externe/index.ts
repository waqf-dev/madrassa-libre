// Fonction Edge « suggestion-externe » : reçoit les suggestions (bug / amélioration) envoyées par les autres
// structures qui utilisent l'application, si elles ont laissé le partage activé (Administration → Structure).
// Contenu reçu : nom de l'école, type, texte. Jamais le nom de la personne.
// Si le secret SUGGESTIONS_DESTINATAIRE est défini (et SMTP_*), la suggestion part directement par e-mail à cette
// adresse, sans être rangée dans la base (migration 49 : simple compteur anti-abus). Sinon : ancien fonctionnement.
// Appel sans jeton Supabase (verify_jwt = false dans supabase/config.toml) ; limites de taille et de débit côté base.
import nodemailer from 'npm:nodemailer@6'
import { cors, env, json, serviceClient } from '../_shared/commun.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405)
  if (Number(req.headers.get('content-length') ?? '0') > 10_000) return json({ error: 'Trop long' }, 413)
  let b: Record<string, unknown>
  try { b = await req.json() } catch { return json({ error: 'Requête invalide' }, 400) }
  const type = String(b.type ?? '')
  const texte = String(b.texte ?? '').slice(0, 4000)
  const structure = String(b.structure ?? '').slice(0, 120)
  if (!['BUG', 'AMELIORATION'].includes(type) || texte.trim().length < 3) return json({ error: 'Suggestion invalide' }, 400)
  const db = serviceClient()

  const dest = Deno.env.get('SUGGESTIONS_DESTINATAIRE')
  if (dest && ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'].every((k) => Deno.env.get(k))) {
    const { error } = await db.rpc('noter_suggestion_externe')
    if (error) return json({ error: error.message }, 429)
    const port = Number(Deno.env.get('SMTP_PORT') ?? '465')
    const t = nodemailer.createTransport({ host: env('SMTP_HOST'), port, secure: port === 465, auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') } })
    // « [Outil] Structure » : suggestions venues des autres outils (Ramadhan, liste d'invités…) ; sinon Madrassa
    const m = structure.trim().match(/^\[([^\]]{1,40})\]\s*(.*)$/)
    const outil = m ? m[1] : 'Madrassa'
    const ecole = (m ? m[2] : structure).trim() || 'autre structure'
    try {
      await t.sendMail({
        from: Deno.env.get('SMTP_FROM') ?? env('SMTP_USER'), to: dest,
        subject: `${outil} — ${type === 'BUG' ? 'Bug signalé' : 'Amélioration suggérée'} — ${ecole}`,
        text: `${texte.trim()}\n\n— Envoyé depuis l'application par « ${ecole} » (nom de la personne non transmis).`,
      })
      return json({ ok: true })
    } catch (e) {
      console.error('e-mail suggestion', (e as Error).message)
      return json({ error: 'Envoi impossible, réessayez plus tard.' }, 502)
    }
  }

  const { error } = await db.rpc('recevoir_suggestion_externe', { p_structure: structure, p_type: type, p_texte: texte })
  if (error) return json({ error: error.message }, 429)
  return json({ ok: true })
})
