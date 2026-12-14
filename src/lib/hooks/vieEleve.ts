import useSWR, { useSWRConfig } from 'swr'
import { api } from '../api'
import type { Bulletin, IncidentInput, Periode } from '../types'
import { useSession } from './session'

/** Élèves à qui il manque une information (bouton « ⚠️ Infos manquantes » des professeurs). */
export function useMissingInfo() {
  const me = useSession()
  const actif = ['professeur', 'admin', 'secretariat'].includes(me.role)
  const r = useSWR(actif ? ['infos-manquantes', me.effective_id] : null, () => api.listMissingInfo())
  const { mutate } = useSWRConfig()
  const completer = async (studentId: string, date: string | null, genre: 'F' | 'M' | null) => {
    await api.completeStudent(studentId, date, genre)
    await Promise.all([r.mutate(), mutate((k) => Array.isArray(k) && ['roster', 'class-roster'].includes(k[0] as string))])
  }
  return { ...r, completer }
}

export function useIncidents(studentId: string | null) {
  const r = useSWR(studentId ? ['incidents', studentId] : null, () => api.listIncidents(studentId!))
  return {
    ...r,
    ajouter: async (input: IncidentInput) => { await api.addIncident(input); await r.mutate() },
    supprimer: async (id: string) => { await api.deleteIncident(id); await r.mutate() },
  }
}

export function useBulletins(classId: string, periode: Periode) {
  const r = useSWR(['bulletins', classId, periode], () => api.listBulletins(classId, periode))
  const enregistrer = async (b: Bulletin) => {
    await api.saveBulletin(b)
    await r.mutate((l) => [...(l ?? []).filter((x) => x.student_id !== b.student_id), b], { revalidate: false })
  }
  return { ...r, enregistrer }
}

export type TypePeriode = 'ANNEE' | 'SEMESTRE' | 'TRIMESTRE' | 'MOIS'
export const typePeriode = (p: Periode): TypePeriode => (p === 'ANNEE' ? 'ANNEE' : p[0] === 'S' ? 'SEMESTRE' : p[0] === 'T' ? 'TRIMESTRE' : 'MOIS')
/** Mois de cours, dans l'ordre de l'année scolaire (pas de juillet / août). */
export const MOIS_SCOLAIRES: Periode[] = ['M09', 'M10', 'M11', 'M12', 'M01', 'M02', 'M03', 'M04', 'M05', 'M06']
const NOMS_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** Période du type demandé qui contient la date (T1 sept.–déc., T2 janv.–mars, T3 avr.–août ; S1 sept.–déc., S2 janv.–août). */
export function periodeCourante(type: TypePeriode = 'TRIMESTRE', d = new Date()): Periode {
  const m = d.getMonth() + 1
  if (type === 'ANNEE') return 'ANNEE'
  if (type === 'SEMESTRE') return m >= 9 ? 'S1' : 'S2'
  if (type === 'MOIS') { const p = `M${String(m).padStart(2, '0')}` as Periode; return MOIS_SCOLAIRES.includes(p) ? p : 'M06' }
  return m >= 9 ? 'T1' : m <= 3 ? 'T2' : 'T3'
}
const finMois = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate()
/** Bornes d'une période pour l'année scolaire « 2026-2027 ». */
export function bornesPeriode(annee: string, p: Periode): [string, string] {
  const [a1, a2] = annee.split('-')
  switch (p) {
    case 'ANNEE': return [`${a1}-09-01`, `${a2}-08-31`]
    case 'S1': case 'T1': return [`${a1}-09-01`, `${a1}-12-31`]
    case 'S2': return [`${a2}-01-01`, `${a2}-08-31`]
    case 'T2': return [`${a2}-01-01`, `${a2}-03-31`]
    case 'T3': return [`${a2}-04-01`, `${a2}-08-31`]
    default: {
      const m = Number(p.slice(1)), a = m >= 9 ? a1 : a2
      return [`${a}-${p.slice(1)}-01`, `${a}-${p.slice(1)}-${finMois(Number(a), m)}`]
    }
  }
}
/** « année », « 1er semestre », « 2e trimestre », « novembre »… */
export function libellePeriode(p: Periode): string {
  switch (p) {
    case 'ANNEE': return 'année'
    case 'S1': return '1er semestre'
    case 'S2': return '2e semestre'
    case 'T1': return '1er trimestre'
    case 'T2': return '2e trimestre'
    case 'T3': return '3e trimestre'
    default: return NOMS_MOIS[Number(p.slice(1)) - 1]!
  }
}
/** Ligne « Bulletin du … » : « de l'année », « du 1er semestre », « du mois de novembre 2026 ». */
export function bulletinDe(p: Periode, annee: string): string {
  if (p === 'ANNEE') return `de l’année ${annee}`
  if (typePeriode(p) === 'MOIS') return `du mois de ${libellePeriode(p)} ${bornesPeriode(annee, p)[0].slice(0, 4)}`
  return `du ${libellePeriode(p)}`
}
