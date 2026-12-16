import { ChevronDown, Printer, Save } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { TopBar } from '../../components/shell/TopBar'
import { Button } from '../../components/ui/Button'
import { Async, EmptyState, ListSkeleton } from '../../components/ui/States'
import { useToast } from '../../components/ui/Toast'
import { formatDate } from '../../lib/format'
import { genreClass } from '../../lib/genre'
import { imprimer } from '../../lib/native/print'
import { useParametres, useSession } from '../../lib/hooks/session'
import { useClass, useClassAttendanceHistory, useClassGrades, useClassRoster, useNomClasse } from '../../lib/hooks/teacher'
import { anneesHegire, echelleBulletin, ligneDeMatiere, lignesModele, type LigneModele } from '../../lib/bulletin'
import { bornesPeriode, bulletinDe, libellePeriode, useBulletins } from '../../lib/hooks/vieEleve'
import { ChoixPeriode } from '../../components/teacher/ChoixPeriode'
import { normaliser } from '../../lib/search'
import type { Bulletin, Grade, Periode, RosterEntry } from '../../lib/types'
import { Users } from 'lucide-react'

interface Cellules { cc: number | null; ex: number | null; moy: number | null; abs: boolean; nb: number }
interface Ligne extends Cellules { cle: string; ar: string; fr: string }
interface Calcul { lignes: Ligne[]; total: Cellules }

const arrondi = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100)
const moyenne = (v: (number | null)[]) => { const x = v.filter((n): n is number => n !== null); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null }

/** Moyenne pondérée par les coefficients, notes ramenées sur l'échelle du bulletin (10 ou 20). */
function moyPonderee(g: Grade[], echelle: number) {
  const coef = g.reduce((s, x) => s + (x.coefficient || 1), 0)
  return coef ? g.reduce((s, x) => s + (x.note! / (x.bareme || 20)) * echelle * (x.coefficient || 1), 0) / coef : null
}

/**
 * Lignes du bulletin pour un élève : contrôle continu, examen, moyenne (= moyenne de ce qui existe parmi CC, examen et notes « non précisé »).
 * Les lignes du modèle papier viennent d'abord ; les matières qui n'y correspondent pas sont ajoutées dessous.
 */
function calculer(grades: Grade[], studentId: string, modele: LigneModele[], autres: string[], echelle: number): Calcul {
  const lignes: Ligne[] = [...modele.map((l) => ({ cle: l.cle, ar: l.ar, fr: l.fr })), ...autres.map((m) => ({ cle: `autre:${m}`, ar: '', fr: m }))]
    .map((l) => {
      const toutes = grades.filter((x) => x.student_id === studentId
        && (l.cle.startsWith('autre:') ? normaliser(x.matiere) === normaliser(l.fr) : ligneDeMatiere(x.matiere, modele) === l.cle))
      const notees = toutes.filter((x) => x.note !== null)
      const cc = arrondi(moyPonderee(notees.filter((x) => x.type_eval === 'CONTROLE'), echelle))
      const ex = arrondi(moyPonderee(notees.filter((x) => x.type_eval === 'EXAMEN'), echelle))
      // Type « non précisé » : compte seulement dans la moyenne de la matière (comme avant les colonnes CC / examen)
      const si = arrondi(moyPonderee(notees.filter((x) => x.type_eval !== 'CONTROLE' && x.type_eval !== 'EXAMEN'), echelle))
      // « abs » : aucune note dans la matière et absent à au moins une évaluation
      return { ...l, cc, ex, moy: arrondi(moyenne([cc, ex, si])), nb: notees.length, abs: !notees.length && toutes.some((x) => x.absent) }
    })
  const total = { cc: arrondi(moyenne(lignes.map((l) => l.cc))), ex: arrondi(moyenne(lignes.map((l) => l.ex))), moy: arrondi(moyenne(lignes.map((l) => l.moy))), abs: false, nb: 0 }
  return { lignes, total }
}

const fmt = (n: number | null, abs = false) => (n === null ? (abs ? 'abs' : '') : n.toFixed(2).replace('.', ',').replace(/,00$/, ''))
const surEchelle = (n: number | null, e: number) => (n === null ? '—' : `${fmt(n)} / ${e}`)
const rang = (r: number, genre?: 'F' | 'M' | null) => (r === 1 ? (genre === 'F' ? '1re' : '1er') : `${r}e`)
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
function moisPeriode(debut: string, fin: string) {
  const out: string[] = []
  let [a, m] = debut.split('-').map(Number) as [number, number]
  const [af, mf] = fin.split('-').map(Number) as [number, number]
  while (a < af || (a === af && m <= mf)) { out.push(MOIS[m - 1]!); m++; if (m > 12) { m = 1; a++ } }
  // Pas de cours en juillet / août
  return out.filter((x) => x !== 'juillet' && x !== 'août').join(' / ')
}
const TITRE = { fontFamily: 'Rockwell, "Roboto Slab", "Rockwell Extra Bold", Georgia, serif', fontWeight: 800, letterSpacing: '0.02em' } as const
const ARABE = { fontFamily: 'Amiri, "Noto Naskh Arabic", "Traditional Arabic", "Times New Roman", serif' } as const
const couleurs = { printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' } as const

/**
 * Bulletins d'une classe, par période (année par défaut, semestre, trimestre ou mois), d'après les modèles papier : petits sur 10, grands sur 20.
 * Contrôle continu / examen / moyenne par matière, classement, jours de présence, observation du professeur.
 * Impression (ou PDF) de tous les bulletins de la classe d'un coup.
 */
export default function BulletinsPage() {
  const { classId = '' } = useParams()
  const me = useSession()
  const toast = useToast()
  const { data: p } = useParametres()
  const classe = useClass(classId)
  const nomClasse = useNomClasse()
  const roster = useClassRoster(classId)
  const grades = useClassGrades(classId)
  const [periode, setPeriode] = useState<Periode>('ANNEE')
  const bulletins = useBulletins(classId, periode)
  const [ouvert, setOuvert] = useState<string | null>(null)
  const [seul, setSeul] = useState<string | null>(null)

  const [debut, fin] = p ? bornesPeriode(p.annee_courante, periode) : ['0000', '9999']
  const presences = useClassAttendanceHistory(classId, debut, fin)
  const groupe = classe.data?.groupe
  const petits = groupe === 'PETITS'
  const echelle = echelleBulletin(groupe)
  const modele = useMemo(() => lignesModele(groupe), [groupe])
  const notes = useMemo(() => (grades.data ?? []).filter((g) => g.date >= debut && g.date <= fin), [grades.data, debut, fin])
  // Matières saisies qui ne correspondent à aucune ligne du modèle : ajoutées sous les lignes du modèle
  const autres = useMemo(() => {
    const vus = new Map<string, string>()
    for (const g of notes) if (!ligneDeMatiere(g.matiere, modele) && !vus.has(normaliser(g.matiere))) vus.set(normaliser(g.matiere), g.matiere)
    return [...vus.values()].sort((a, b) => a.localeCompare(b, 'fr'))
  }, [notes, modele])
  const calculs = useMemo(() => new Map((roster.data ?? []).map((e) => [e.id, calculer(notes, e.id, modele, autres, echelle)])), [roster.data, notes, modele, autres, echelle])
  // Classement sur la moyenne générale (ex aequo : même rang)
  const classement = useMemo(() => {
    const moys = [...calculs.entries()].filter(([, c]) => c.total.moy !== null).map(([id, c]) => [id, c.total.moy!] as const)
    return new Map(moys.map(([id, m]) => [id, { rang: 1 + moys.filter(([, x]) => x > m).length, sur: moys.length }]))
  }, [calculs])
  const moyClasse = useMemo(() => {
    const t = [...calculs.values()].map((c) => c.total)
    return { cc: arrondi(moyenne(t.map((x) => x.cc))), ex: arrondi(moyenne(t.map((x) => x.ex))), moy: arrondi(moyenne(t.map((x) => x.moy))) }
  }, [calculs])
  // Jours de présence : demi-journées où l'élève est présent ou en retard (chaque date comptée une fois)
  const jours = useMemo(() => {
    const parEleve = new Map<string, Set<string>>(), cours = new Set<string>()
    for (const a of presences.data ?? []) {
      cours.add(a.date_seance)
      if (a.statut === 'PRESENT' || a.statut === 'RETARD') {
        const set = parEleve.get(a.student_id) ?? new Set<string>(); set.add(a.date_seance); parEleve.set(a.student_id, set)
      }
    }
    return { parEleve: (id: string) => parEleve.get(id)?.size ?? 0, total: cours.size }
  }, [presences.data])
  const parEleve = useMemo(() => new Map((bulletins.data ?? []).map((b) => [b.student_id, b])), [bulletins.data])
  const nomOfficiel = classe.data?.nom_classe ?? ''
  const hegire = p ? anneesHegire(p.annee_courante) : null

  async function imprimerTout(id: string | null) {
    setSeul(id)
    await new Promise((r) => setTimeout(r, 50))
    try { await imprimer(`Bulletins ${nomOfficiel} ${libellePeriode(periode)}`) } catch (e) { toast.show((e as Error).message, { tone: 'error' }) }
  }

  return (
    <>
      <TopBar title="Bulletins" back={`/classes/${classId}`} subtitle={classe.data ? nomClasse(classe.data) : undefined}
        actions={<Button size="sm" className="me-1" onClick={() => void imprimerTout(null)} disabled={!roster.data?.length}>
          <Printer aria-hidden size={16} />Imprimer la classe</Button>} />
      <div className="mx-auto max-w-2xl space-y-3 px-4 print:hidden lg:mx-0 lg:px-8">
        <ChoixPeriode value={periode} onChange={setPeriode} />
        <p className="text-xs text-muted">
          Bulletin {petits ? 'des petits, sur 10' : 'des grands, sur 20'} : notes du {formatDate(debut)} au {formatDate(fin)} ({notes.length} note(s)),
          ramenées sur {echelle}. Moyenne d’une matière = moyenne du contrôle continu et de l’examen (ou de celui qui existe).
          Écrivez l’observation du professeur, puis « Imprimer la classe » (ou « Enregistrer en PDF »).
        </p>
        <Async data={roster.data} error={roster.error ?? grades.error ?? bulletins.error} isLoading={roster.isLoading || grades.isLoading || bulletins.isLoading}
          onRetry={() => { void roster.mutate(); void grades.mutate(); void bulletins.mutate() }} skeleton={<ListSkeleton rows={6} />}
          isEmpty={(d) => d.length === 0} empty={<EmptyState icon={Users} title="Aucun élève dans cette classe" />}>
          {(liste) => (
            <ul className="space-y-2">
              {liste.map((e) => (
                <EleveBulletin key={`${e.id}-${periode}`} eleve={e} classId={classId} periode={periode} echelle={echelle}
                  calcul={calculs.get(e.id)!} rang={classement.get(e.id)} bulletin={parEleve.get(e.id)} ouvert={ouvert === e.id}
                  onToggle={() => setOuvert(ouvert === e.id ? null : e.id)} lectureSeule={me.impersonating}
                  onSave={async (b) => { await bulletins.enregistrer(b); toast.show(`Bulletin de ${e.prenom} enregistré.`) }}
                  onPrint={() => void imprimerTout(e.id)} />
              ))}
            </ul>
          )}
        </Async>
      </div>

      {/* Zone imprimée : une page A4 par élève, d'après les modèles papier */}
      <div className="bulletins-print hidden print:block">
        {(roster.data ?? []).filter((e) => !seul || e.id === seul).map((e) => {
          const c = calculs.get(e.id) ?? calculer(notes, e.id, modele, autres, echelle)
          const b = parEleve.get(e.id)
          const r = classement.get(e.id)
          const cellule = 'border border-[#555] px-2 py-1 text-center align-middle'
          return (
            <article key={e.id} className="bulletin-a4 flex h-[297mm] w-[210mm] flex-col bg-white p-[8mm] text-[10.5pt] leading-snug text-[#333]"
              style={{ fontFamily: 'Calibri, Carlito, Arial, sans-serif', ...couleurs }}>
              <div className="flex flex-1 flex-col border-2 border-dashed border-[#6b7f99] px-[6mm] py-[5mm]">
                <header className="flex items-stretch justify-between gap-6">
                  <div className="flex flex-1 items-center justify-center rounded-md border border-[#7a8a99] px-4 py-3 text-[16pt] uppercase shadow-[3px_3px_0_#9aa]"
                    style={{ ...TITRE, background: '#bfe3ea' }}>{p?.nom_etablissement}</div>
                  <div className="flex w-[62mm] items-center justify-center rounded-md border border-[#7a8a99] px-4 py-1 text-[26pt] shadow-[3px_3px_0_#9aa]"
                    dir="rtl" lang="ar" style={{ ...ARABE, background: petits ? '#dfe9a8' : '#f2f2ee' }}>{p?.nom_arabe || 'مدرسة'}</div>
                </header>
                <h1 className="mt-4 text-center text-[15pt] uppercase" style={TITRE}>
                  {petits ? 'Bulletin annuel' : 'Bulletin semi-annuel'} {hegire ? `${hegire} ` : ''}({p?.annee_courante.replace('-', ' - ')})
                </h1>
                <div className="mt-4 flex items-start justify-between gap-6">
                  <table className="text-[12pt]" style={TITRE}><tbody>
                    {[['NOM', e.nom.toUpperCase()], ['PRÉNOM', e.prenom], ['CLASSE', nomOfficiel]].map(([k, v]) => (
                      <tr key={k}><td className="py-2 pe-3 align-bottom">{k} :</td>
                        <td className="min-w-[70mm] border-b border-dotted border-[#555] py-2 align-bottom text-[13pt] font-bold text-black" style={{ fontFamily: 'Calibri, Carlito, Arial, sans-serif' }}>{v}</td></tr>
                    ))}
                  </tbody></table>
                  <div className="mt-3 rounded-md border border-[#7a8a99] bg-[#e6e8ef] px-4 py-3 text-[12pt] shadow-[3px_3px_0_#9aa]" style={TITRE}>
                    CLASSEMENT <span className="ms-2 text-[13pt] text-black" style={{ fontFamily: 'Calibri, Carlito, Arial, sans-serif' }}>
                      {r ? `${rang(r.rang, e.genre)} / ${r.sur}` : '……'}</span>
                  </div>
                </div>
                <div className="mt-4 flex items-end justify-between border-b-4 border-double border-[#d9a5b3] pb-1">
                  <span className="text-[11pt] uppercase" style={TITRE}>Bulletin {bulletinDe(periode, p?.annee_courante ?? '')}</span>
                  <span className="text-[13pt] text-[#a52a3a]" style={TITRE}>MOYENNE : <span className="mx-2 text-black">{fmt(c.total.moy) || '……'}</span>/ {echelle}</span>
                </div>
                <table className="mt-2 w-full border-collapse text-[10.5pt]">
                  <thead><tr className="font-bold">
                    <th className={`${cellule} w-[44mm] text-[19pt] font-normal`} dir="rtl" lang="ar" style={ARABE}>مادة</th>
                    <th className={`${cellule} w-[42mm]`}>DISCIPLINE</th>
                    <th className={cellule}>Contrôle continu</th>
                    <th className={cellule}>Examen</th>
                    <th className={`${cellule} text-[#a52a3a]`}>Moyenne</th>
                  </tr></thead>
                  <tbody>
                    {c.lignes.map((l) => (
                      <tr key={l.cle} className="h-[9.5mm]">
                        <td className={`${cellule} text-[16pt] leading-none`} dir="rtl" lang="ar" style={ARABE}>{l.ar}</td>
                        <td className={`${cellule} ${l.fr.length > 18 ? 'text-[9pt] font-semibold' : 'uppercase'}`}>{l.fr}</td>
                        <td className={cellule}>{fmt(l.cc, l.abs)}</td>
                        <td className={cellule}>{fmt(l.ex, l.abs)}</td>
                        <td className={`${cellule} font-bold`}>{fmt(l.moy, l.abs)}</td>
                      </tr>
                    ))}
                    <tr className="h-[10mm] font-bold">
                      <td colSpan={2} className={`${cellule} text-[12pt]`}>{petits ? 'MOYENNE DE L’ÉLÈVE' : 'MOYENNE DE LA CLASSE'}</td>
                      <td className={cellule}>{fmt(petits ? c.total.cc : moyClasse.cc)}</td>
                      <td className={cellule}>{fmt(petits ? c.total.ex : moyClasse.ex)}</td>
                      <td className={cellule}>{fmt(petits ? c.total.moy : moyClasse.moy)}</td>
                    </tr>
                    <tr className="h-[11mm]">
                      <td colSpan={2} className={`${cellule} text-[9.5pt] uppercase`}>
                        Nombre de jours de présence{petits && <span className="block normal-case">{moisPeriode(debut, fin)}</span>}
                      </td>
                      <td colSpan={3} className={`${cellule} text-[12pt] font-bold`}>{jours.total ? `${jours.parEleve(e.id)} / ${jours.total}` : ''}</td>
                    </tr>
                  </tbody>
                </table>
                <section className="mt-3 border-t border-[#555] pt-2">
                  <h2 className="text-[11pt] font-bold">OBSERVATION DU PROFESSEUR :</h2>
                  <div className="relative mt-1 min-h-[21mm]">
                    {[0, 1, 2].map((i) => <div key={i} aria-hidden className="absolute inset-x-0 border-b border-dotted border-[#777]" style={{ top: `${(i + 1) * 7}mm` }} />)}
                    <p className="relative whitespace-pre-line text-[11pt] leading-[7mm] text-black">{b?.appreciation_generale ?? ''}</p>
                  </div>
                </section>
                <div className="mt-3 border-t border-[#555] pt-2 text-center text-[10.5pt] font-semibold">SIGNATURE DES PROFESSEURS</div>
                {!petits && <div className="mt-[14mm] text-center text-[10.5pt] font-semibold">SIGNATURE DES PARENTS</div>}
              </div>
            </article>
          )
        })}
      </div>
    </>
  )
}

function EleveBulletin({ eleve, classId, periode, echelle, calcul, rang: r, bulletin, ouvert, onToggle, onSave, onPrint, lectureSeule }: {
  eleve: RosterEntry; classId: string; periode: Periode; echelle: number; calcul: Calcul; rang?: { rang: number; sur: number }; bulletin?: Bulletin
  ouvert: boolean; onToggle: () => void; onSave: (b: Bulletin) => Promise<void>; onPrint: () => void; lectureSeule: boolean
}) {
  const [gen, setGen] = useState(bulletin?.appreciation_generale ?? '')
  const [envoi, setEnvoi] = useState(false)
  useEffect(() => { setGen(bulletin?.appreciation_generale ?? '') }, [bulletin])
  const modifie = gen !== (bulletin?.appreciation_generale ?? '')
  const rempli = !!bulletin?.appreciation_generale
  const notees = calcul.lignes.filter((l) => l.nb || l.abs)
  return (
    <li className="rounded-2xl bg-surface ring-1 ring-line">
      <button type="button" onClick={onToggle} aria-expanded={ouvert} className="pressable flex w-full items-center gap-3 p-3 text-start">
        <span className={`min-w-0 flex-1 break-words font-semibold ${genreClass(eleve.genre)}`}>{eleve.prenom} {eleve.nom}</span>
        <span className="text-sm tabular-nums text-muted">{surEchelle(calcul.total.moy, echelle)}{r ? ` · ${rang(r.rang, eleve.genre)}` : ''}</span>
        <span className={`rounded-md px-1.5 text-xs ${rempli ? 'bg-success-soft text-success' : 'bg-surface-2 text-muted'}`}>{rempli ? 'Rempli' : 'À remplir'}</span>
        <ChevronDown aria-hidden size={18} className={`text-muted transition-transform ${ouvert ? 'rotate-180' : ''}`} />
      </button>
      {ouvert && (
        <div className="space-y-3 border-t border-line p-3">
          {notees.length === 0
            ? <p className="text-sm text-muted">Aucune note sur cette période : le bulletin sera imprimé avec des cases vides.</p>
            : (
              <table className="w-full text-sm">
                <thead><tr className="text-xs text-muted"><th className="text-start font-normal">Matière</th><th className="font-normal">Contrôle</th><th className="font-normal">Examen</th><th className="font-normal">Moy. /{echelle}</th></tr></thead>
                <tbody>{notees.map((l) => (
                  <tr key={l.cle} className="border-t border-line">
                    <td className="py-1 pe-2">{l.fr}</td>
                    <td className="text-center tabular-nums">{fmt(l.cc, l.abs) || '—'}</td>
                    <td className="text-center tabular-nums">{fmt(l.ex, l.abs) || '—'}</td>
                    <td className="text-center font-semibold tabular-nums">{fmt(l.moy, l.abs) || '—'}</td>
                  </tr>))}
                </tbody>
              </table>)}
          <label className="block text-sm">
            <span className="mb-1 block font-semibold">Observation du professeur</span>
            <textarea rows={3} maxLength={1500} value={gen} disabled={lectureSeule} onChange={(ev) => setGen(ev.target.value)}
              className="w-full rounded-xl bg-surface-2 p-2 ring-1 ring-line" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={onPrint}><Printer aria-hidden size={16} />Imprimer</Button>
            <Button disabled={!modifie || envoi || lectureSeule} onClick={async () => {
              setEnvoi(true)
              // Les appréciations par matière déjà enregistrées sont conservées (elles ne figurent plus sur le modèle papier)
              try { await onSave({ student_id: eleve.id, class_id: classId, periode, appreciations: bulletin?.appreciations ?? {}, appreciation_generale: gen.trim() || null }) }
              finally { setEnvoi(false) }
            }}><Save aria-hidden size={16} />Enregistrer</Button>
          </div>
        </div>
      )}
    </li>
  )
}
