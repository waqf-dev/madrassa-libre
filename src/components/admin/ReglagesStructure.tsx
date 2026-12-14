import { Building2, ImageUp, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSWRConfig } from 'swr'
import { api } from '../../lib/api'
import { useParametres } from '../../lib/hooks/session'
import type { ReglagesStructure as Reglages } from '../../lib/types'
import { Button } from '../ui/Button'
import { TextAreaField, TextField } from '../ui/Field'
import { Card } from '../ui/PressableCard'
import { useToast } from '../ui/Toast'

const CHAMPS: { cle: keyof Reglages; label: string; aide?: string; type?: string }[] = [
  { cle: 'nom_etablissement', label: 'Nom de l\'école', aide: 'Affiché dans l\'application, les messages, les fiches et les bulletins.' },
  { cle: 'nom_arabe', label: 'Nom en arabe', aide: 'En tête des bulletins (ex. مدرسة التوبة). Vide : « مدرسة ».' },
  { cle: 'nom_association', label: 'Association (gestionnaire)', aide: 'Responsable du traitement des données (politique de confidentialité).' },
  { cle: 'adresse', label: 'Adresse' },
  { cle: 'telephone_contact', label: 'Téléphone', type: 'tel' },
  { cle: 'email_contact', label: 'E-mail de contact', type: 'email', aide: 'Reçoit aussi les suggestions envoyées depuis l\'application.' },
  { cle: 'iban', label: 'IBAN (virements)', aide: 'Cité dans les relances. Laisser vide pour ne pas proposer le virement.' },
  { cle: 'lien_paiement', label: 'Lien de paiement en ligne (HelloAsso…)', type: 'url', aide: 'Formulaire fixe cité dans les relances et proposé aux familles.' },
]

/** Réglages propres à la structure (version marque blanche) : administrateur seulement. */
export function ReglagesStructure() {
  const { data: p } = useParametres()
  const { mutate } = useSWRConfig()
  const toast = useToast()
  const [v, setV] = useState<Reglages>({})
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => { if (p) setV({}) }, [p])
  if (!p) return null

  const valeur = (k: keyof Reglages) => (k in v ? v[k] : p[k]) as string | null | undefined
  const modifie = Object.keys(v).length > 0
  const enregistrer = async (patch: Reglages, ok = 'Réglages de la structure enregistrés.') => {
    setBusy('form')
    try { await api.updateStructure(patch); await mutate('parametres'); toast.show(ok) }
    catch (e) { toast.show((e as Error).message, { tone: 'error' }) }
    finally { setBusy(null) }
  }
  const deposer = async (nom: 'logo' | 'logo2' | 'reglement-pdf' | 'reglement-pages', fichiers: FileList | null) => {
    if (!fichiers?.length) return
    setBusy(nom)
    try {
      const urls = await Promise.all([...fichiers].sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }))
        .map((f, i) => api.uploadStructureFile(nom === 'reglement-pages' ? `reglement-page-${i + 1}` : nom, f)))
      const patch: Reglages = nom === 'logo' ? { logo_url: urls[0] } : nom === 'logo2' ? { logo2_url: urls[0] }
        : nom === 'reglement-pdf' ? { reglement_pdf_url: urls[0] } : { reglement_images: urls }
      await api.updateStructure(patch); await mutate('parametres'); toast.show('Fichier déposé.')
    } catch (e) { toast.show((e as Error).message, { tone: 'error' }) }
    finally { setBusy(null) }
  }

  const Depot = ({ nom, label, accept, multiple, url, vider }: {
    nom: 'logo' | 'logo2' | 'reglement-pdf' | 'reglement-pages'; label: string; accept: string; multiple?: boolean; url: string | null | undefined; vider: Reglages
  }) => (
    <div className="flex flex-wrap items-center gap-2">
      <label className={`pressable inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm font-semibold text-primary ring-1 ring-line ${busy ? 'pointer-events-none opacity-60' : ''}`}>
        <ImageUp aria-hidden size={16} />{busy === nom ? 'Envoi…' : label}
        <input type="file" accept={accept} multiple={multiple} className="sr-only" onChange={(e) => { void deposer(nom, e.target.files); e.target.value = '' }} />
      </label>
      {url && (accept.startsWith('image') && !multiple
        ? <img src={url} alt="" className="h-11 w-auto rounded bg-white ring-1 ring-line" />
        : <a href={url} target="_blank" rel="noreferrer" className="text-sm text-primary underline">voir</a>)}
      {url && <Button size="sm" variant="ghost" aria-label={`Retirer : ${label}`} disabled={!!busy} onClick={() => void enregistrer(vider, 'Fichier retiré.')}><Trash2 aria-hidden size={16} /></Button>}
    </div>
  )

  return (
    <Card className="space-y-3">
      <h2 className="flex items-center gap-2 font-semibold"><Building2 aria-hidden size={18} className="text-primary" />Structure</h2>
      <p className="text-sm text-muted">Ces informations sont propres à votre école : elles ne sont jamais écrasées par les mises à jour de l'application.</p>
      {CHAMPS.map((c) => (
        <TextField key={c.cle} label={c.label} hint={c.aide} type={c.type ?? 'text'} value={valeur(c.cle) ?? ''}
          onChange={(e) => setV({ ...v, [c.cle]: e.target.value })} />
      ))}
      <TextAreaField label="Personnes habilitées à recevoir un paiement (une par ligne)" rows={4}
        hint="Proposées dans l'encaissement ; un paiement reçu par quelqu'un d'autre est signalé. Laisser vide pour ne pas contrôler."
        value={('encaisseurs' in v ? v.encaisseurs ?? [] : p.encaisseurs ?? []).join('\n')}
        onChange={(e) => setV({ ...v, encaisseurs: e.target.value.split('\n') })} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary"
          checked={'partager_suggestions' in v ? !!v.partager_suggestions : p.partager_suggestions !== false}
          onChange={(e) => setV({ ...v, partager_suggestions: e.target.checked })} />
        <span>Transmettre les suggestions (bugs, améliorations) aux auteurs de l'application, <b>sans le nom de la personne</b>, pour qu'elles profitent à toutes les écoles.</span>
      </label>
      <fieldset className="space-y-2 rounded-xl p-3 ring-1 ring-line">
        <legend className="px-1 text-sm font-medium">Paiement en ligne proposé aux familles</legend>
        {([['paiement_helloasso', 'HelloAsso (carte bancaire, en une ou plusieurs fois)', p.paiement_helloasso !== false],
           ['paiement_paypal', 'PayPal (compte PayPal ou carte, en une fois)', !!p.paiement_paypal]] as const).map(([cle, label, actuel]) => (
          <label key={cle} className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={cle in v ? !!v[cle] : actuel}
              onChange={(e) => setV({ ...v, [cle]: e.target.checked })} />
            <span>{label}</span>
          </label>
        ))}
        <p className="text-xs text-muted">Les clés se règlent une fois dans Supabase (voir le guide d'installation). Les paiements arrivent tout seuls dans l'appli ;
          l'administrateur ou le secrétariat les valide ensuite. L'école ne voit ni ne manipule aucune donnée bancaire.</p>
      </fieldset>
      <Button block disabled={!modifie || !!busy || !(valeur('nom_etablissement') ?? '').trim()}
        onClick={() => void enregistrer({ ...v, ...(v.encaisseurs ? { encaisseurs: v.encaisseurs.map((x) => x.trim()).filter(Boolean) } : {}) })}>Enregistrer</Button>

      <div className="space-y-2 border-t border-line pt-3">
        <p className="text-sm font-medium">Logos (fiches d'inscription, bulletins)</p>
        <Depot nom="logo" label="Logo principal" accept="image/png,image/jpeg,image/webp" url={p.logo_url} vider={{ logo_url: '' }} />
        <Depot nom="logo2" label="Logo de pied de page" accept="image/png,image/jpeg,image/webp" url={p.logo2_url} vider={{ logo2_url: '' }} />
      </div>
      <div className="space-y-2 border-t border-line pt-3">
        <p className="text-sm font-medium">Règlement intérieur</p>
        <Depot nom="reglement-pdf" label="PDF à télécharger" accept="application/pdf" url={p.reglement_pdf_url} vider={{ reglement_pdf_url: '' }} />
        <Depot nom="reglement-pages" label={`Pages en images${p.reglement_images?.length ? ` (${p.reglement_images.length})` : ''}`} accept="image/png,image/jpeg,image/webp" multiple
          url={p.reglement_images?.[0]} vider={{ reglement_images: [] }} />
        <p className="text-xs text-muted">Pages en images : sélectionnez-les toutes en une fois (classées par nom de fichier). Facultatif : sans images, le PDF est proposé.</p>
      </div>
    </Card>
  )
}
