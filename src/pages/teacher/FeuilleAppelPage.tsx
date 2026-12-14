import { FileSpreadsheet, Printer, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { TopBar } from '../../components/shell/TopBar'
import { Button } from '../../components/ui/Button'
import { Async, EmptyState, ListSkeleton } from '../../components/ui/States'
import { useToast } from '../../components/ui/Toast'
import { formatDate } from '../../lib/format'
import { genreClass } from '../../lib/genre'
import { imprimer } from '../../lib/native/print'
import { useParametres } from '../../lib/hooks/session'
import { useClass, useClassAttendanceHistory, useClassRoster, useNomClasse } from '../../lib/hooks/teacher'
import { bornesPeriode, libellePeriode } from '../../lib/hooks/vieEleve'
import { ChoixPeriode } from '../../components/teacher/ChoixPeriode'
import type { AttendanceRecord, Periode, StatutPresence } from '../../lib/types'

interface Seance { cle: string; date: string; creneau: string }
interface Ligne { id: string; nom: string; genre?: 'F' | 'M' | null; sorti: boolean }

const CODE: Record<StatutPresence, string> = { PRESENT: 'P', ABSENT_NON_JUSTIFIE: 'A', ABSENT_JUSTIFIE: 'AJ', RETARD: 'R' }
const COULEUR: Record<StatutPresence, string> = {
  PRESENT: 'bg-success-soft text-success',
  ABSENT_NON_JUSTIFIE: 'bg-danger-soft text-danger font-bold',
  ABSENT_JUSTIFIE: 'bg-warning-soft text-warning',
  RETARD: 'bg-warning-soft text-warning',
}
const cleSeance = (r: AttendanceRecord) => `${r.date_seance}|${r.creneau === 'APRES_MIDI' ? 'APRES_MIDI' : 'MATIN'}`
const jj_mm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`

/**
 * Feuille d'appel : historique de l'appel d'une classe sous forme de tableau
 * (élèves en colonne A, séances sur la ligne 1), à l'écran, imprimable et exportable en Excel.
 */
export default function FeuilleAppelPage() {
  const { classId = '' } = useParams()
  const toast = useToast()
  const { data: p } = useParametres()
  const classe = useClass(classId)
  const nomClasse = useNomClasse()
  const roster = useClassRoster(classId)
  const [choix, setChoix] = useState<Periode>('ANNEE')
  const annee = p?.annee_courante ?? `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`
  const [debut, fin] = bornesPeriode(annee, choix)
  const histo = useClassAttendanceHistory(classId, debut, fin)

  const { seances, lignes, cellules } = useMemo(() => {
    const recs = histo.data ?? []
    const parCle = new Map<string, Seance>()
    for (const r of recs) { const k = cleSeance(r); if (!parCle.has(k)) parCle.set(k, { cle: k, date: r.date_seance, creneau: k.split('|')[1]! }) }
    const seances = [...parCle.values()].sort((a, b) => a.cle.localeCompare(b.cle))
    const cellules = new Map<string, AttendanceRecord>()
    for (const r of recs) cellules.set(`${r.student_id}#${cleSeance(r)}`, r)
    const lignes: Ligne[] = (roster.data ?? []).map((e) => ({ id: e.id, nom: `${e.nom} ${e.prenom}`, genre: e.genre, sorti: false }))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
    const vus = new Set(lignes.map((l) => l.id))
    for (const r of recs) {
      if (vus.has(r.student_id)) continue
      vus.add(r.student_id)
      const nom = (r as AttendanceRecord & { eleve?: string | null }).eleve
      lignes.push({ id: r.student_id, nom: nom ? nom : 'Élève', sorti: true })
    }
    return { seances, lignes, cellules }
  }, [histo.data, roster.data])

  // Un jour avec deux demi-journées affiche « M » / « AM » sous la date
  const deuxCreneaux = useMemo(() => {
    const n = new Map<string, number>(); for (const s of seances) n.set(s.date, (n.get(s.date) ?? 0) + 1)
    return n
  }, [seances])
  const titreSeance = (s: Seance) => `${jj_mm(s.date)}${(deuxCreneaux.get(s.date) ?? 0) > 1 ? (s.creneau === 'MATIN' ? ' M' : ' AM') : ''}`
  const total = (id: string, st: StatutPresence[]) => seances.filter((s) => { const c = cellules.get(`${id}#${s.cle}`); return c && st.includes(c.statut) }).length
  const libelle = choix === 'ANNEE' ? `année ${annee}` : libellePeriode(choix)
  const nomOfficiel = classe.data?.nom_classe ?? ''

  async function exporter() {
    const XLSX = await import('xlsx')
    const entete = ['Élève', ...seances.map(titreSeance), 'Absences', 'dont justifiées', 'Retards']
    const data = lignes.map((l) => [
      l.sorti ? `${l.nom} (sorti de la classe)` : l.nom,
      ...seances.map((s) => { const c = cellules.get(`${l.id}#${s.cle}`); return c ? CODE[c.statut] + (c.statut === 'RETARD' && c.minutes_retard ? ` ${c.minutes_retard} min` : '') : '' }),
      total(l.id, ['ABSENT_NON_JUSTIFIE', 'ABSENT_JUSTIFIE']), total(l.id, ['ABSENT_JUSTIFIE']), total(l.id, ['RETARD']),
    ])
    const ws = XLSX.utils.aoa_to_sheet([entete, ...data, [], ['P = présent · A = absent · AJ = absence justifiée · R = retard · M / AM = matin / après-midi']])
    ws['!cols'] = [{ wch: 30 }, ...seances.map(() => ({ wch: 7 })), { wch: 9 }, { wch: 13 }, { wch: 8 }]
    ws['!freeze'] = { xSplit: 1, ySplit: 1 }
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Feuille d’appel')
    XLSX.writeFile(wb, `Feuille d'appel ${nomOfficiel} - ${libelle}.xlsx`.replace(/[\\/:*?"<>|]/g, '-'))
  }

  return (
    <>
      <style>{'@media print { @page { size: A4 landscape; margin: 8mm } }'}</style>
      <TopBar title="Feuille d’appel" back={`/classes/${classId}`} subtitle={classe.data ? nomClasse(classe.data) : undefined} />
      <div className="mx-auto space-y-3 px-3 lg:mx-0 lg:px-8">
        <div className="max-w-2xl space-y-3 print:hidden">
          <ChoixPeriode value={choix} onChange={setChoix} />
          <div className="grid grid-cols-2 gap-2">
            {!Capacitor.isNativePlatform() && (
              <Button variant="secondary" onClick={() => void exporter()} disabled={!seances.length}><FileSpreadsheet aria-hidden size={16} />Excel</Button>
            )}
            <Button variant="secondary" className={Capacitor.isNativePlatform() ? 'col-span-2' : ''} disabled={!seances.length}
              onClick={async () => { try { await imprimer(`Feuille d'appel ${nomOfficiel}`) } catch (e) { toast.show((e as Error).message, { tone: 'error' }) } }}>
              <Printer aria-hidden size={16} />Imprimer / PDF
            </Button>
          </div>
          <p className="text-xs text-muted">
            Du {formatDate(debut)} au {formatDate(fin)} · {seances.length} demi-journée(s) d’appel.
            P = présent · <span className="font-bold text-danger">A</span> = absent · AJ = absence justifiée · R = retard. Touchez une case pour voir le détail.
          </p>
        </div>

        <h1 className="hidden text-lg font-bold print:block">Feuille d’appel – {nomOfficiel} – {libelle}</h1>
        <Async data={histo.data} error={histo.error ?? roster.error} isLoading={histo.isLoading || roster.isLoading}
          onRetry={() => { void histo.mutate(); void roster.mutate() }} skeleton={<ListSkeleton rows={6} />}
          isEmpty={(d) => d.length === 0} empty={<EmptyState icon={Users} title="Aucun appel sur cette période" />}>
          {() => (
            <div className="overflow-x-auto rounded-2xl bg-surface ring-1 ring-line print:overflow-visible print:rounded-none print:ring-0">
              <table className="border-collapse text-sm print:text-[8pt]">
                <thead>
                  <tr>
                    <th className="sticky start-0 z-10 bg-surface px-2 py-1.5 text-start font-semibold">Élève</th>
                    {seances.map((s) => (
                      <th key={s.cle} className="whitespace-nowrap border-s border-line px-1 py-1.5 text-center text-xs font-medium text-muted"
                        title={`${formatDate(s.date)} ${s.creneau === 'MATIN' ? 'matin' : 'après-midi'}`}>{titreSeance(s)}</th>
                    ))}
                    <th className="border-s border-line px-1.5 text-center text-xs" title="Absences (justifiées comprises)">Abs.</th>
                    <th className="border-s border-line px-1.5 text-center text-xs" title="Retards">Ret.</th>
                  </tr>
                </thead>
                <tbody>
                  {lignes.map((l) => (
                    <tr key={l.id} className="border-t border-line">
                      <td className={`sticky start-0 z-10 max-w-[45vw] bg-surface px-2 py-1 font-medium print:max-w-none ${l.sorti ? 'italic text-muted' : genreClass(l.genre)}`}>
                        {l.nom}{l.sorti && <span className="text-xs"> (sorti)</span>}
                      </td>
                      {seances.map((s) => {
                        const c = cellules.get(`${l.id}#${s.cle}`)
                        const detail = c ? [c.statut === 'RETARD' && c.minutes_retard ? `${c.minutes_retard} min de retard` : null, c.parti_a ? `parti à ${c.parti_a.slice(0, 5)}` : null, c.remarque].filter(Boolean).join(' · ') : ''
                        return (
                          <td key={s.cle} className={`border-s border-line px-1 py-1 text-center text-xs ${c ? COULEUR[c.statut] : ''}`}
                            style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
                            title={detail || undefined}
                            onClick={detail ? () => toast.show(`${l.nom} · ${formatDate(s.date)} : ${detail}`) : undefined}>
                            {c ? CODE[c.statut] : ''}{detail ? '*' : ''}
                          </td>
                        )
                      })}
                      <td className="border-s border-line px-1.5 text-center text-xs font-semibold tabular-nums">{total(l.id, ['ABSENT_NON_JUSTIFIE', 'ABSENT_JUSTIFIE']) || ''}</td>
                      <td className="border-s border-line px-1.5 text-center text-xs tabular-nums">{total(l.id, ['RETARD']) || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Async>
      </div>
    </>
  )
}
