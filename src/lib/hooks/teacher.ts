import useSWR, { useSWRConfig } from 'swr'
import { api } from '../api'
import { todayIso } from '../format'
import { enqueue } from '../offline/rollCallQueue'
import type { AttendanceRecord, ChangeRequestInput, Creneau, EvaluationInput, EvaluationModif, GradeEntryInput, NouvelEleve, RollCallInput, RollCallResult } from '../types'
import { useParametres, useScope, useSession } from './session'

export function useTeacherClasses() {
  const me = useSession()
  const { data: p } = useParametres()
  const today = todayIso()
  // Toutes les classes : plusieurs professeurs se succèdent dans une classe et choisissent la leur au moment de l'appel
  const teacherId = null
  return useSWR(p ? ['teacher-classes', me.effective_id, p.annee_courante, today] : null,
    () => api.getTeacherClasses(teacherId, p!.annee_courante, today))
}

export function useAllClasses() {
  const { data: p } = useParametres()
  return useSWR(p ? ['classes', p.annee_courante] : null, () => api.listClasses(p!.annee_courante))
}

export const useClass = (classId: string) => useSWR(['class', classId], () => api.getClass(classId))

/** Calendrier des vacances (jours de cours pendant les vacances). */
export const useVacances = () => useSWR(['vacances'], () => api.listVacances())

/** Noms de classe personnels du professeur connecté. */
export function useClassAliases() {
  const me = useSession()
  return useSWR(me.role === 'professeur' ? ['aliases', me.effective_id] : null, () => api.listClassAliases())
}

/** Nom affiché d'une classe : le nom personnel du professeur s'il en a donné un, sinon le nom officiel. */
export function useNomClasse() {
  const { data } = useClassAliases()
  return (c?: { id: string; nom_classe: string } | null) => (c ? data?.[c.id] ?? c.nom_classe : '')
}

export function useClassRoster(classId: string) {
  return useSWR(['roster', useScope(), classId], () => api.getClassRoster(classId))
}

export function useClassAttendance(classId: string, date: string, creneau: Creneau) {
  return useSWR(['attendance', useScope(), classId, date, creneau], () => api.getClassAttendance(classId, date, creneau))
}

export function useClassAttendanceHistory(classId: string, debut: string, fin: string) {
  return useSWR(['attendance-history', useScope(), classId, debut, fin], () => api.getClassAttendanceHistory(classId, debut, fin))
}

export function useRollCallPassages(classId: string, date: string, creneau: Creneau) {
  return useSWR(['passages', useScope(), classId, date, creneau], () => api.getRollCallPassages(classId, date, creneau))
}

/**
 * Envoi de l'appel : mise à jour optimiste du cache, annulée en cas d'erreur.
 * Sans réseau, l'appel part dans la file locale (statut « Non synchronisé »).
 */
export function useSubmitRollCall(classId: string, date: string, creneau: Creneau) {
  const { mutate } = useSWRConfig()
  const scope = useScope()
  const key = ['attendance', scope, classId, date, creneau]
  return async (records: RollCallInput[]): Promise<{ etat: 'sent'; resultat: RollCallResult } | { etat: 'queued' }> => {
    const optimistic = (prev: AttendanceRecord[] = []) => {
      const map = new Map(prev.map((r) => [r.student_id, r]))
      for (const r of records) map.set(r.student_id, { ...r, class_id: classId, date_seance: date })
      return [...map.values()]
    }
    if (!navigator.onLine) {
      enqueue(classId, date, creneau, records)
      await mutate(key, optimistic, { revalidate: false })
      return { etat: 'queued' }
    }
    try {
      let resultat: RollCallResult = { ecarts: 0, non_expliques: 0 }
      await mutate(key, api.submitRollCall(classId, date, creneau, records).then((r) => { resultat = r }), {
        optimisticData: optimistic, populateCache: false, rollbackOnError: true, revalidate: true,
      })
      void mutate((k) => Array.isArray(k) && (k[0] === 'teacher-classes' || (k[0] === 'passages' && k[2] === classId)))
      return { etat: 'sent', resultat }
    } catch (e) {
      if ((e as { code?: string }).code === 'network') {
        enqueue(classId, date, creneau, records)
        await mutate(key, optimistic, { revalidate: false })
        return { etat: 'queued' }
      }
      throw e
    }
  }
}

export function useClassGrades(classId: string) {
  return useSWR(['grades', useScope(), classId], () => api.getClassGrades(classId))
}

export function useSubmitGrades(classId: string) {
  const { mutate } = useSWRConfig()
  const key = ['grades', useScope(), classId]
  return (ev: EvaluationInput, entries: GradeEntryInput[]) =>
    mutate(key, api.submitGrades(classId, ev, entries).then(() => undefined), { populateCache: false, revalidate: true })
}

export function useDeleteEvaluation(classId: string) {
  const { mutate } = useSWRConfig()
  const key = ['grades', useScope(), classId]
  return (ev: { date: string; matiere: string; intitule: string | null }) =>
    mutate(key, api.deleteEvaluation(classId, ev).then(() => undefined), { populateCache: false, revalidate: true })
}

export function useRenameEvaluation(classId: string) {
  const { mutate } = useSWRConfig()
  const key = ['grades', useScope(), classId]
  return (ev: { date: string; matiere: string; intitule: string | null }, nouveau: EvaluationModif) =>
    mutate(key, api.renameEvaluation(classId, ev, nouveau).then(() => undefined), { populateCache: false, revalidate: true })
}

export function usePartagerEvaluation(classId: string) {
  const { mutate } = useSWRConfig()
  const key = ['grades', useScope(), classId]
  return (ev: { date: string; matiere: string; intitule: string | null }, profs: string[]) =>
    mutate(key, api.partagerEvaluation(classId, ev, profs).then(() => undefined), { populateCache: false, revalidate: true })
}

export function useCollegues() {
  return useSWR(['collegues'], () => api.listCollegues())
}

export function useMatieresMasquees() {
  const me = useSession()
  return useSWR(['matieres-masquees', me.effective_id], () => api.listMatieresMasquees())
}

export function useMyRequests() {
  const me = useSession()
  return useSWR(['my-requests', me.effective_id], () => api.listMyRequests(me.effective_id))
}

/** Informations importantes (allergie…) : enregistrées tout de suite ; fiches et listes rechargées. */
export function useSetImportantInfo() {
  const { mutate } = useSWRConfig()
  return async (studentId: string, texte: string) => {
    await api.setImportantInfo(studentId, texte)
    await mutate((k) => Array.isArray(k) && ['roster', 'children', 'students-admin', 'family-students'].includes(k[0] as string))
  }
}

/** Ajout / déplacement depuis l'appel : les listes des classes concernées sont rechargées. */
export function useEnrollStudent(classId: string) {
  const { mutate } = useSWRConfig()
  return async (studentId: string | null, eleve?: NouvelEleve) => {
    const r = await api.enrollStudent(classId, studentId, eleve)
    await mutate((k) => Array.isArray(k) && (k[0] === 'roster' || k[0] === 'teacher-classes'))
    return r
  }
}

export function useCreateChangeRequest() {
  const { mutate } = useSWRConfig()
  const me = useSession()
  return async (input: ChangeRequestInput) => {
    await api.createChangeRequest(input)
    await mutate(['my-requests', me.effective_id])
  }
}
