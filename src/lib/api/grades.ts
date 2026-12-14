import { supabase } from '../supabase'
import type { Collegue, Grade } from '../types'
import type { Api } from './contract'
import { unwrap } from './client'

const toGrade = (r: Record<string, unknown>): Grade => ({
  ...(r as unknown as Grade),
  note: r.note === null ? null : Number(r.note),
  bareme: Number(r.bareme),
  coefficient: Number(r.coefficient),
})

export const gradesApi: Pick<Api, 'getClassGrades' | 'submitGrades' | 'getChildrenGrades' | 'deleteEvaluation' | 'renameEvaluation' | 'listMatieresMasquees' | 'masquerMatiere' | 'partagerEvaluation' | 'listCollegues'> = {
  async getClassGrades(classId) {
    const rows = (await unwrap(
      supabase.from('grades').select('*').eq('class_id', classId).order('date', { ascending: false }),
    )) as Record<string, unknown>[]
    return rows.map(toGrade)
  },

  async submitGrades(classId, ev, entries) {
    const nouvelles = entries.filter((e) => !e.id)
    if (nouvelles.length) {
      await unwrap(supabase.from('grades').insert(nouvelles.map((e) => ({
        class_id: classId, student_id: e.student_id, note: e.note, absent: !!e.absent, appreciation: e.appreciation,
        date: ev.date, matiere: ev.matiere, intitule: ev.intitule, bareme: ev.bareme, coefficient: ev.coefficient, type_eval: ev.type_eval ?? 'CONTROLE',
      }))))
    }
    // Évaluation déjà enregistrée : mise à jour des notes modifiées (vide = non noté)
    for (const e of entries.filter((x) => x.id)) {
      await unwrap(supabase.from('grades').update({ note: e.note, absent: !!e.absent, appreciation: e.appreciation }).eq('id', e.id!))
    }
  },

  async deleteEvaluation(classId, ev) {
    await unwrap(supabase.rpc('supprimer_evaluation', { p_class: classId, p_date: ev.date, p_matiere: ev.matiere, p_intitule: ev.intitule }))
  },

  async renameEvaluation(classId, ev, nouveau) {
    await unwrap(supabase.rpc('modifier_evaluation', {
      p_class: classId, p_date: ev.date, p_matiere: ev.matiere, p_intitule: ev.intitule,
      p_nouvel_intitule: nouveau.intitule, p_nouvelle_matiere: nouveau.matiere, p_nouvelle_date: nouveau.date,
      p_bareme: nouveau.bareme, p_coefficient: nouveau.coefficient, p_type: nouveau.type_eval,
    }))
  },

  async listMatieresMasquees() {
    const rows = (await unwrap(supabase.from('matieres_masquees').select('matiere, profile_id'))) as { matiere: string; profile_id: string | null }[]
    return rows.map((r) => ({ matiere: r.matiere, globale: r.profile_id === null }))
  },

  async masquerMatiere(matiere, masquer) {
    return (await unwrap(supabase.rpc('masquer_matiere', { p_matiere: matiere, p_masquer: masquer }))) as 'TOUS' | 'MOI'
  },

  async partagerEvaluation(classId, ev, profs) {
    await unwrap(supabase.rpc('partager_evaluation', { p_class: classId, p_date: ev.date, p_matiere: ev.matiere, p_intitule: ev.intitule, p_profs: profs }))
  },

  async listCollegues() {
    return (await unwrap(supabase.rpc('collegues_professeurs'))) as Collegue[]
  },

  async getChildrenGrades() {
    const rows = (await unwrap(supabase.from('grades').select('*').order('date', { ascending: false }))) as Record<string, unknown>[]
    return rows.map(toGrade)
  },
}
