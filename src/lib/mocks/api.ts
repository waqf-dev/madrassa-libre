/* Implémentation FICTIVE du contrat Api (en mémoire). Reproduit les règles du backend utiles à la démo. */
import { addMinutes, format, startOfMonth, startOfWeek } from 'date-fns'
import type { Api } from '../api/contract'
import { toPendingRow } from '../api/requests'
import { identifiantVersEmail } from '../identifiant'
import { normaliser } from '../search'
import { calculerEcheancier } from '../echeancier'
import { ApiError } from '../api/client'
import type { Ecart, FamilyBalance, InscriptionResultat, OnlinePayment, Passage, PendingChange, ReminderHistory, ReminderResult, Role, StatutPresence, Whoami, HistoriquePaiement, SuppressionEnCours, Bulletin, Incident, InfoManquante, EdtLigne, AbsenceProf, Permanence } from '../types'
const matieresMasqueesDemo: { matiere: string; globale: boolean }[] = []
import * as db from './data'

const relancesHistorique: ReminderHistory[] = []
const passages: (Passage & { class_id: string; date: string; creneau: string })[] = []
const ecarts: Ecart[] = []
const estPresent = (s: StatutPresence) => s === 'PRESENT' || s === 'RETARD'
const nomProf = (id: string | null | undefined) => { const p = db.profiles.find((x) => x.id === id); return p ? `${p.prenom ?? ''} ${p.nom}`.trim() : '?' }
const paiementsEnLigne: OnlinePayment[] = []

const historiqueDemo: HistoriquePaiement[] = []
const suppressionsDemo: SuppressionEnCours[] = []
const incidentsDemo: Incident[] = []
const edtDemo: EdtLigne[] = []
const absencesDemo: AbsenceProf[] = []
const permDemo: (Omit<Permanence, 'prof'>)[] = []
const bulletinsDemo: Bulletin[] = []
const latence = <T>(v: T, ms = 220) => new Promise<T>((r) => setTimeout(() => r(structuredClone(v)), ms))

// --------- Session fictive (pilotée par le RoleSwitcher / la connexion démo) ---------
const session = { userId: null as string | null, impersonatedId: null as string | null, expiresAt: null as string | null }
export const mockSession = {
  setUser(id: string | null) { session.userId = id; session.impersonatedId = null },
  get userId() { return session.userId },
}
const effective = () => db.profiles.find((p) => p.id === (session.impersonatedId ?? session.userId))
const effRole = (): Role | undefined => effective()?.role
const myFamilyId = () => effective()?.family_id ?? null
function assertWrite(...roles: Role[]) {
  if (session.impersonatedId) throw new ApiError('forbidden', 'Lecture seule pendant le mode test.')
  if (roles.length && !roles.includes(effRole()!)) throw new ApiError('forbidden', "Vous n'avez pas les droits pour cette action.")
}
const aDroitsDirection = () => effRole() === 'admin' || (effRole() === 'professeur' && !!effective()?.direction)
const valideProfs = () => aDroitsDirection() || effRole() === 'secretariat'
const childIds = () => new Set(db.students.filter((s) => s.family_id === myFamilyId()).map((s) => s.id))

function balance(f: (typeof db.families)[number]): FamilyBalance {
  const due = db.montantDu(f.id)
  const paid = db.payments.filter((p) => p.family_id === f.id && !p.annule)
  const regle = paid.reduce((a, p) => a + p.montant_cents, 0)
  return {
    family_id: f.id, nom_famille: f.nom_famille, resp1_prenom: f.resp1_prenom, resp1_nom: f.resp1_nom, resp1_tel: f.resp1_tel,
    resp2_prenom: f.resp2_prenom, resp2_nom: f.resp2_nom, resp2_tel: f.resp2_tel, email_principal: f.email_principal,
    code_famille: f.code_famille, annee_scolaire: db.ANNEE,
    total_du_cents: due, total_regle_cents: regle, solde_cents: due - regle,
    dernier_paiement: paid.map((p) => p.date_paiement).sort().at(-1) ?? null,
    nb_eleves: db.students.filter((s) => s.family_id === f.id && s.statut === 'ACTIF').length,
  }
}
const visibleFamilies = () => effRole() === 'famille' ? db.families.filter((f) => f.id === myFamilyId()) : db.families

function whoami(): Whoami | null {
  const real = db.profiles.find((p) => p.id === session.userId)
  const eff = effective()
  if (!real || !eff) return null
  return { real_id: real.id, real_role: real.role, effective_id: eff.id, role: eff.role, family_id: eff.family_id,
    nom: eff.nom, prenom: eff.prenom, direction: eff.direction ?? null, impersonating: !!session.impersonatedId, expires_at: session.expiresAt }
}

function applyChange(pc: PendingChange) {
  const d = pc.donnees_proposees as Record<string, string | null>
  if (pc.table_cible === 'class') {
    const c = db.classes.find((x) => x.id === pc.record_id)!
    const autre = db.classes.find((x) => x.id !== c.id && normaliser(x.nom_classe) === normaliser(String(d.nom_classe)))
    if (autre) autre.nom_classe = c.nom_classe
    c.nom_classe = String(d.nom_classe)
  } else if (pc.table_cible === 'student' && pc.action === 'MODIFICATION') {
    const s = db.students.find((x) => x.id === pc.record_id)!
    const fam = (pc.donnees_proposees.famille ?? {}) as Record<string, string>
    if (d.prenom) s.prenom = d.prenom.trim()
    if (d.nom) s.nom = d.nom.trim().toUpperCase()
    if (d.date_naissance) s.date_naissance = d.date_naissance
    if (d.genre) s.genre = d.genre as 'F' | 'M'
    const existante = db.families.find((f) => f.id === s.family_id)
    if (existante && pc.donnees_proposees.famille) {
      for (const [k, v] of Object.entries(fam)) if (v) (existante as unknown as Record<string, string>)[k] = k.endsWith('_nom') ? v.toUpperCase() : v
    } else if (!s.family_id && pc.donnees_proposees.famille) {
      const fid = db.newId('f')
      db.families.push({ id: fid, code_famille: null, nom_famille: s.nom, adresse_postale: null, email_principal: null,
        resp1_nom: s.nom, resp1_prenom: fam.resp1_prenom ?? '', resp1_lien: (fam.resp1_lien as 'PERE') || 'AUTRE', resp1_tel: fam.resp1_tel || null,
        resp2_nom: null, resp2_prenom: fam.resp2_prenom || null, resp2_lien: (fam.resp2_lien as 'MERE') || null, resp2_tel: fam.resp2_tel || null })
      s.family_id = fid; s.infos_famille = null
    }
  } else if (pc.table_cible === 'family') {
    const f = db.families.find((x) => x.id === pc.record_id)!
    for (const k of ['adresse_postale', 'email_principal', 'resp1_prenom', 'resp1_nom', 'resp1_lien', 'resp1_tel', 'resp2_nom', 'resp2_prenom', 'resp2_lien', 'resp2_tel'] as const) {
      if (k in d) (f as unknown as Record<string, string | null>)[k] = d[k] || null
    }
  } else if (pc.action === 'TRANSFERT_CLASSE' || pc.action === 'SUPPRESSION') {
    const i = db.classStudents.findIndex((x) => x.class_id === d.class_id && x.student_id === pc.record_id)
    if (i >= 0) db.classStudents.splice(i, 1)
    if (pc.action === 'TRANSFERT_CLASSE') db.classStudents.push({ class_id: d.to_class_id!, student_id: pc.record_id! })
  } else if (pc.table_cible === 'student' && pc.action === 'CREATION') {
    const fam = (pc.donnees_proposees.famille ?? {}) as Record<string, string>
    let fid = d.family_id
    if (!fid) {
      fid = db.newId('f')
      db.families.push({ id: fid, code_famille: null, nom_famille: fam.nom_famille ?? '', adresse_postale: null, email_principal: null,
        resp1_nom: fam.resp1_nom || fam.nom_famille || '', resp1_prenom: fam.resp1_prenom ?? '', resp1_lien: 'TUTEUR', resp1_tel: fam.resp1_tel ?? '',
        resp2_nom: null, resp2_prenom: null, resp2_lien: null, resp2_tel: null })
    }
    const sid = db.newId('s')
    db.students.push({ id: sid, family_id: fid, nom: d.nom ?? '', prenom: d.prenom ?? '', date_naissance: d.date_naissance ?? null,
      genre: (d.genre as 'F' | 'M' | null) ?? null, statut: 'ACTIF' })
    if (d.class_id) db.classStudents.push({ class_id: d.class_id, student_id: sid })
  }
}

export const mockApi: Api = {
  whoami: () => latence(whoami(), 120),
  async startImpersonation(targetId) {
    if (db.profiles.find((p) => p.id === session.userId)?.role !== 'admin') throw new ApiError('forbidden', 'Accès refusé.')
    session.impersonatedId = targetId
    session.expiresAt = addMinutes(new Date(), 30).toISOString()
    return latence(whoami()!)
  },
  async stopImpersonation() {
    session.impersonatedId = null; session.expiresAt = null
    return latence(whoami())
  },
  updateStructure: () => Promise.reject(new ApiError('validation', 'Non disponible en mode démo.')),
  uploadStructureFile: () => Promise.reject(new ApiError('validation', 'Non disponible en mode démo.')),
  getParametres: () => latence({ nom_etablissement: db.ETABLISSEMENT, annee_courante: db.ANNEE, telephone_contact: '01 23 45 67 89', email_contact: 'contact@demo.fr', paiement_helloasso: true, paiement_paypal: true }, 60),

  getTeacherClasses(teacherId, annee, today) {
    return latence(db.classes.filter((c) => c.annee_scolaire === annee && (!teacherId || c.teacher_id === teacherId)).map((c) => ({
      ...c,
      effectif: db.classStudents.filter((x) => x.class_id === c.id).length,
      appel_fait_aujourdhui: db.attendance.some((a) => a.class_id === c.id && a.date_seance === today),
    })))
  },
  listClasses: (annee) => latence(db.classes.filter((c) => c.annee_scolaire === annee)),
  async getClass(classId) {
    const c = db.classes.find((x) => x.id === classId)
    if (!c) throw new ApiError('not_found', 'Classe introuvable.')
    return latence(c)
  },
  getClassRoster(classId) {
    return latence(db.classStudents.filter((x) => x.class_id === classId)
      .map((x) => db.students.find((s) => s.id === x.student_id)!)
      .filter((s) => s.statut === 'ACTIF')
      .map((s) => {
        const f = db.families.find((x) => x.id === s.family_id)
        return { id: s.id, nom: s.nom, prenom: s.prenom, date_naissance: s.date_naissance, genre: s.genre, infos_importantes: s.infos_importantes ?? null, family: f ? {
          id: f.id, nom_famille: f.nom_famille, code_famille: f.code_famille, adresse_postale: f.adresse_postale, email_principal: f.email_principal, resp1_prenom: f.resp1_prenom, resp1_nom: f.resp1_nom, resp1_lien: f.resp1_lien, resp1_tel: f.resp1_tel,
          resp2_prenom: f.resp2_prenom, resp2_nom: f.resp2_nom, resp2_lien: f.resp2_lien, resp2_tel: f.resp2_tel } : null }
      })
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.prenom.localeCompare(b.prenom, 'fr')))
  },

  searchStudents(q, annee) {
    const mots = normaliser(q).split(' ').filter(Boolean)
    if (normaliser(q).length < 2) return latence([])
    return latence(db.students.filter((s) => s.statut === 'ACTIF' && mots.every((m) => normaliser(`${s.prenom} ${s.nom}`).includes(m)))
      .map((s) => ({ id: s.id, prenom: s.prenom, nom: s.nom, date_naissance: s.date_naissance, genre: s.genre,
        classes: db.classStudents.filter((cs) => cs.student_id === s.id).map((cs) => db.classes.find((c) => c.id === cs.class_id && c.annee_scolaire === annee)?.nom_classe)
          .filter(Boolean).join(', ') || null }))
      .slice(0, 20))
  },
  async enrollStudent(classId, studentId, eleve) {
    assertWrite('professeur', 'admin', 'secretariat')
    let s = studentId ? db.students.find((x) => x.id === studentId) : db.students.find((x) => x.statut === 'ACTIF'
      && normaliser(x.prenom) === normaliser(eleve?.prenom) && normaliser(x.nom) === normaliser(eleve?.nom))
    let action: InscriptionResultat['action'] | null = null
    if (!s) {
      if (!eleve?.prenom.trim() || !eleve.nom.trim()) throw new ApiError('validation', 'Le prénom et le nom de l’élève sont obligatoires.')
      s = { id: db.newId('s'), family_id: null, nom: eleve.nom.trim().toUpperCase(), prenom: eleve.prenom.trim(), date_naissance: eleve.date_naissance,
        genre: eleve.genre, statut: 'ACTIF', infos_famille: 'Ajouté pendant l’appel : coordonnées des parents à compléter.' }
      db.students.push(s); action = 'AJOUTE'
    }
    const eleveNom = `${s.prenom} ${s.nom}`
    if (db.classStudents.some((cs) => cs.class_id === classId && cs.student_id === s.id)) return latence({ action: 'DEJA' as const, student_id: s.id, eleve: eleveNom })
    const anciennes = db.classStudents.filter((cs) => cs.student_id === s.id).map((cs) => db.classes.find((c) => c.id === cs.class_id)?.nom_classe).join(', ') || null
    for (let i = db.classStudents.length - 1; i >= 0; i--) if (db.classStudents[i]!.student_id === s.id) db.classStudents.splice(i, 1)
    db.classStudents.push({ class_id: classId, student_id: s.id })
    return latence({ action: action ?? (anciennes ? 'DEPLACE' : 'INSCRIT'), student_id: s.id, eleve: eleveNom, anciennes }, 400)
  },

  getClassAttendanceHistory: (classId, debut, fin) => latence(db.attendance
    .filter((a) => a.class_id === classId && a.date_seance >= debut && a.date_seance <= fin)
    .map((a) => { const s = db.students.find((x) => x.id === a.student_id); return { ...a, eleve: s ? `${s.prenom} ${s.nom}` : null } })),
  getClassAttendance: (classId, date, creneau) => latence(db.attendance.filter((a) => a.class_id === classId && a.date_seance === date && (a.creneau ?? 'MATIN') === creneau)),
  // Même règle que enregistrer_appel() côté base : écart si la présence change par rapport à l'appel d'un AUTRE professeur
  async submitRollCall(classId, date, creneau, records) {
    assertWrite('professeur', 'admin', 'secretariat')
    const me = session.userId
    const passage = { id: db.newId('ap'), prof_id: me, prof: nomProf(me), fait_le: new Date().toISOString(), nb_ecarts: 0, class_id: classId, date, creneau }
    let non = 0
    for (const r of records) {
      const i = db.attendance.findIndex((a) => a.class_id === classId && a.date_seance === date && (a.creneau ?? 'MATIN') === creneau && a.student_id === r.student_id)
      const old = i >= 0 ? db.attendance[i]! : undefined
      if (old?.parti_a && !estPresent(r.statut)) continue
      if (old && r.motif === 'PARTI_AVEC_PARENT' && estPresent(old.statut) && old.saisi_par === me) {
        old.parti_a = new Date().toISOString(); old.remarque = 'Parti plus tôt'; continue
      }
      let statut = r.statut
      if (old && old.saisi_par !== me && !old.parti_a && estPresent(old.statut) !== estPresent(r.statut)) {
        let motif = r.motif ?? null
        if (motif === 'RETARD' && estPresent(old.statut)) motif = null
        if (motif === 'PARTI_AVEC_PARENT' && !estPresent(old.statut)) motif = null
        const s = db.students.find((x) => x.id === r.student_id)!
        ecarts.unshift({ id: db.newId('e'), student_id: s.id, eleve: `${s.prenom} ${s.nom}`, family_id: s.family_id, class_id: classId,
          classe: db.classes.find((c) => c.id === classId)!.nom_classe, date_seance: date, creneau, statut_avant: old.statut, statut_apres: r.statut,
          avant_par: nomProf(old.saisi_par), signale_par: nomProf(me), signale_le: new Date().toISOString(), motif, commentaire: r.remarque,
          etat: motif ? 'EXPLIQUE' : 'A_TRAITER', traite_par: null, traite_le: null })
        passage.nb_ecarts++
        if (!motif) non++
        if (motif === 'PARTI_AVEC_PARENT') { old.parti_a = new Date().toISOString(); old.remarque = 'Parti plus tôt'; continue }
        if (motif === 'RETARD') statut = 'RETARD'
      }
      const { motif: _m, ...base } = r
      const rec = { ...base, statut, class_id: classId, date_seance: date, creneau, saisi_par: me, parti_a: null,
        minutes_retard: statut === 'RETARD' ? r.minutes_retard : null }
      if (i >= 0) db.attendance[i] = rec; else db.attendance.push(rec)
    }
    passages.push(passage)
    return latence({ ecarts: passage.nb_ecarts, non_expliques: non }, 400)
  },
  getRollCallPassages: (classId, date, creneau) => latence(passages.filter((p) => p.class_id === classId && p.date === date && p.creneau === creneau)),

  listEcarts: (scope) => latence(aDroitsDirection() ? ecarts.filter((e) => (scope === 'A_TRAITER') === (e.etat === 'A_TRAITER')) : []),
  async resolveEcart(id, motif, commentaire) {
    if (!aDroitsDirection()) throw new ApiError('forbidden', 'Accès refusé.')
    if (motif === 'AUTRE' && !commentaire?.trim()) throw new ApiError('validation', "Précisez ce qui s'est passé.")
    const e = ecarts.find((x) => x.id === id)!
    Object.assign(e, { motif, commentaire: commentaire || e.commentaire, etat: 'TRAITE', traite_par: nomProf(session.userId), traite_le: new Date().toISOString() })
    return latence(undefined)
  },
  listTeachersTeam: () => latence(aDroitsDirection() ? db.profiles.filter((p) => p.role === 'professeur' && p.actif)
    .map((p) => ({ id: p.id, nom: p.nom, prenom: p.prenom, direction: p.direction ?? null })) : []),
  async setDirection(profileId, niveau) {
    assertWrite()
    const moi = effective()!
    const cible = db.profiles.find((p) => p.id === profileId)!
    if (moi.role !== 'admin') {
      if (moi.direction !== 'DIRECTEUR') throw new ApiError('forbidden', 'Accès refusé.')
      if (niveau === 'DIRECTEUR' || cible.direction === 'DIRECTEUR') throw new ApiError('validation', "Seul l'administrateur nomme le directeur.")
      if (niveau === 'ADJOINT' && cible.direction !== 'ADJOINT' && db.profiles.filter((p) => p.direction === 'ADJOINT').length >= 2) {
        throw new ApiError('validation', "Deux professeurs ont déjà ces droits : retirez-les à l'un d'eux d'abord.")
      }
    } else if (niveau === 'DIRECTEUR') {
      for (const p of db.profiles) if (p.direction === 'DIRECTEUR') p.direction = null
    }
    cible.direction = niveau
    return latence(undefined)
  },
  getChildrenAttendance(since) {
    const ids = childIds()
    return latence(db.attendance.filter((a) => ids.has(a.student_id) && a.date_seance >= since)
      .sort((a, b) => b.date_seance.localeCompare(a.date_seance)))
  },

  getClassGrades: (classId) => latence(db.grades.filter((g) => g.class_id === classId).sort((a, b) => b.date.localeCompare(a.date))),
  async submitGrades(classId, ev, entries) {
    assertWrite('professeur', 'admin')
    for (const e of entries) {
      const existante = e.id ? db.grades.find((g) => g.id === e.id) : undefined
      if (existante) { existante.note = e.note; existante.absent = !!e.absent; existante.appreciation = e.appreciation; continue }
      db.grades.push({ id: db.newId('g'), class_id: classId, student_id: e.student_id, note: e.note, absent: !!e.absent, appreciation: e.appreciation,
        date: ev.date, matiere: ev.matiere, intitule: ev.intitule, bareme: ev.bareme, coefficient: ev.coefficient, type_eval: ev.type_eval ?? 'CONTROLE', palier: null })
    }
    return latence(undefined, 400)
  },
  async deleteEvaluation(classId, ev) {
    assertWrite('professeur', 'admin')
    for (let i = db.grades.length - 1; i >= 0; i--) {
      const g = db.grades[i]!
      if (g.class_id === classId && g.date === ev.date && g.matiere === ev.matiere && (g.intitule ?? null) === ev.intitule) db.grades.splice(i, 1)
    }
    return latence(undefined, 300)
  },
  async renameEvaluation(classId, ev, nouveau) {
    assertWrite('professeur', 'admin')
    for (const g of db.grades) {
      if (g.class_id === classId && g.date === ev.date && g.matiere === ev.matiere && (g.intitule ?? null) === ev.intitule) {
        if (g.note !== null && g.note > nouveau.bareme) throw new Error(`Une note déjà saisie dépasse le nouveau barème (/${nouveau.bareme}) : corrigez-la d'abord.`)
      }
    }
    for (const g of db.grades) {
      if (g.class_id === classId && g.date === ev.date && g.matiere === ev.matiere && (g.intitule ?? null) === ev.intitule) {
        g.intitule = nouveau.intitule.trim() || null; g.matiere = nouveau.matiere.trim(); g.date = nouveau.date
        g.bareme = nouveau.bareme; g.coefficient = nouveau.coefficient; g.type_eval = nouveau.type_eval
      }
    }
    return latence(undefined, 300)
  },
  listMatieresMasquees: () => latence([...matieresMasqueesDemo]),
  async partagerEvaluation(classId, ev, profs) {
    assertWrite('professeur', 'admin')
    for (const g of db.grades) {
      if (g.class_id === classId && g.date === ev.date && g.matiere === ev.matiere && (g.intitule ?? null) === ev.intitule) g.co_editeurs = [...profs]
    }
    return latence(undefined, 300)
  },
  listCollegues: () => latence(db.profiles.filter((p) => p.role === 'professeur' && p.actif).map((p) => ({ id: p.id, nom: p.nom, prenom: p.prenom ?? null }))),
  async masquerMatiere(matiere, masquer) {
    const i = matieresMasqueesDemo.findIndex((m) => m.matiere.toLowerCase() === matiere.toLowerCase())
    if (masquer && i < 0) matieresMasqueesDemo.push({ matiere, globale: false })
    if (!masquer && i >= 0) matieresMasqueesDemo.splice(i, 1)
    return latence('MOI' as const, 200)
  },
  getChildrenGrades() {
    const ids = childIds()
    return latence(db.grades.filter((g) => ids.has(g.student_id)).sort((a, b) => b.date.localeCompare(a.date)))
  },

  async getFamily(id) {
    const f = visibleFamilies().find((x) => x.id === id)
    if (!f) throw new ApiError('not_found', 'Famille introuvable.')
    return latence(f)
  },
  async setImportantInfo(studentId, texte) {
    assertWrite()
    const s = db.students.find((x) => x.id === studentId)
    if (!s) throw new ApiError('not_found', 'Élève introuvable.')
    if (effRole() === 'famille' && s.family_id !== myFamilyId()) throw new ApiError('forbidden', 'Accès refusé.')
    if (texte.trim().length > 500) throw new ApiError('validation', 'Texte trop long (500 caractères au maximum).')
    s.infos_importantes = texte.trim() || null
    return latence(undefined, 300)
  },
  getFamilyStudents: (id) => latence(db.students.filter((s) => s.family_id === id && s.statut === 'ACTIF')),
  listFamilyBalances: () => latence(visibleFamilies().map(balance).sort((a, b) => a.nom_famille.localeCompare(b.nom_famille))),
  getFamilyBalance(id) {
    const f = visibleFamilies().find((x) => x.id === id)
    return latence(f ? balance(f) : null)
  },
  listStudentsLite: () => latence(db.students.filter((s) => s.statut === 'ACTIF' && s.family_id).map(({ id, family_id, nom, prenom }) => ({ id, family_id: family_id!, nom, prenom }))),
  listFamiliesLite: () => latence(db.families.map(({ id, code_famille, nom_famille, resp1_prenom, resp1_nom, resp1_tel, resp2_prenom, resp2_nom, resp2_tel }) =>
    ({ id, code_famille, nom_famille, resp1_prenom, resp1_nom, resp1_tel, resp2_prenom, resp2_nom, resp2_tel }))),

  listPayments({ familyId, annee, limit }) {
    const visibles = effRole() === 'famille' ? db.payments.filter((p) => p.family_id === myFamilyId()) : db.payments
    const rows = visibles.filter((p) => p.annee_scolaire === annee && (!familyId || p.family_id === familyId))
      .sort((a, b) => b.date_paiement.localeCompare(a.date_paiement))
    return latence(limit ? rows.slice(0, limit) : rows)
  },
  async createPayment(input) {
    assertWrite('secretariat', 'admin')
    const me = effective()!
    const p = { ...input, id: db.newId('p'), reference_recu: db.nextReceipt(), annule: false, annule_motif: null,
      encaisse_par_nom: input.encaisse_par_nom || `${me.prenom ?? ''} ${me.nom}`.trim() }
    db.payments.push(p)
    return latence(p, 350)
  },
  async updateClass(classId, nom, teacherId, groupe) {
    assertWrite()
    if (!aDroitsDirection()) throw new ApiError('forbidden', 'Accès refusé.')
    const c = db.classes.find((x) => x.id === classId)!
    if (db.classes.some((x) => x.id !== classId && x.annee_scolaire === c.annee_scolaire && normaliser(x.nom_classe) === normaliser(nom))) {
      throw new ApiError('validation', `Une autre classe s'appelle déjà « ${nom.trim()} ».`)
    }
    c.nom_classe = nom.trim(); c.teacher_id = teacherId; c.groupe = groupe
    return latence(undefined)
  },
  listClassAliases: () => latence({ ...db.aliases }),
  async setClassAlias(classId, alias) {
    assertWrite()
    if (alias?.trim()) db.aliases[classId] = alias.trim(); else delete db.aliases[classId]
    return latence(undefined)
  },
  listVacances: () => latence(db.vacances.map((v) => ({ ...v, jours: [...v.jours] }))),
  async saveVacances({ id, ...p }) {
    assertWrite()
    if (!aDroitsDirection()) throw new ApiError('forbidden', 'Accès refusé.')
    const v = id ? db.vacances.find((x) => x.id === id) : undefined
    if (v) Object.assign(v, p); else db.vacances.push({ ...p, id: db.newId('vac') })
    return latence(undefined)
  },
  async deleteVacances(id) {
    assertWrite()
    db.vacances.splice(db.vacances.findIndex((v) => v.id === id), 1)
    return latence(undefined)
  },
  listPaiementsLibres: () => latence([...db.paiementsLibres]),
  async rattacherPaiementLibre(id, familyId) {
    assertWrite('secretariat', 'admin')
    const i = db.paiementsLibres.findIndex((x) => x.id === id)
    const pl = db.paiementsLibres.splice(i, 1)[0]!
    if (!familyId) return latence({ reference: null })
    const reference = db.nextReceipt()
    db.payments.push({ id: db.newId('p'), family_id: familyId, annee_scolaire: db.ANNEE, date_paiement: pl.date_paiement, montant_cents: pl.montant_cents,
      mode_paiement: 'HELLOASSO', numero_cheque: null, encaisse_par_nom: 'HelloAsso', reference_recu: reference,
      commentaire: `HelloAsso (lien fixe) · commande ${pl.order_id}`, annule: false, annule_motif: null })
    return latence({ reference })
  },
  getMainTeacher(classId) {
    const p = db.profiles.find((x) => x.id === db.classes.find((c) => c.id === classId)?.teacher_id)
    return latence(p ? `${p.prenom ?? ''} ${p.nom}`.trim() : null)
  },
  requestCredentials: () => latence('envoye' as const, 600),
  async requestAccess(input) {
    db.demandesAcces.push({ ...input, id: db.newId('da'), nom: input.nom.toUpperCase(), email: input.email || null, message: input.message || null,
      statut: 'NOUVELLE', family_id: null, cree_le: new Date().toISOString() })
    return latence(undefined, 400)
  },
  listAccessRequests: () => latence(db.demandesAcces.filter((d) => d.statut === 'NOUVELLE')),
  async resolveAccessRequest(id, statut, familyId) {
    assertWrite('secretariat', 'admin')
    Object.assign(db.demandesAcces.find((d) => d.id === id)!, { statut, family_id: familyId ?? null })
    return latence(undefined)
  },
  listFamilyAccounts: (familyId) => latence(db.profiles.filter((p) => p.family_id === familyId && p.role === 'famille' && p.actif)
    .map((p) => ({ id: p.id, email: p.email ?? '', prenom: p.prenom, nom: p.nom }))),
  async setFamilyEmail(familyId, email) {
    assertWrite('secretariat', 'admin')
    db.families.find((f) => f.id === familyId)!.email_principal = email
    return latence(undefined)
  },
  listVirements: (familyId) => latence(db.virements.filter((v) => v.family_id === familyId)),
  async saveVirement({ id, ...input }) {
    assertWrite('secretariat', 'admin')
    const v = id ? db.virements.find((x) => x.id === id) : undefined
    if (v) Object.assign(v, input)
    else db.virements.push({ ...input, id: db.newId('v'), date_fin: null, actif: true })
    return latence(undefined)
  },
  async stopVirement(id) {
    assertWrite('secretariat', 'admin')
    const v = db.virements.find((x) => x.id === id)!
    v.actif = false; v.date_fin = format(new Date(), 'yyyy-MM-dd')
    return latence(undefined)
  },
  listVirementsAttendus() {
    const today = format(new Date(), 'yyyy-MM-dd')
    const out = []
    for (const v of db.virements.filter((x) => x.actif)) {
      const f = db.families.find((x) => x.id === v.family_id)!
      for (let d = startOfMonth(new Date(v.date_debut)); format(d, 'yyyy-MM-dd') <= today; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
        const fin = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
        const e = format(new Date(d.getFullYear(), d.getMonth(), Math.min(v.jour, fin)), 'yyyy-MM-dd')
        if (e < v.date_debut || e > today) continue
        const r = db.virementsRecus.find((x) => x.virement_id === v.id && x.echeance === e)
        if (r?.statut === 'RECU') continue
        out.push({ virement_id: v.id, family_id: f.id, nom_famille: f.nom_famille, code_famille: f.code_famille, resp1_prenom: f.resp1_prenom,
          titulaire: v.titulaire, echeance: e, montant_cents: v.montant_cents, statut: r?.statut ?? null })
      }
    }
    return latence(out.sort((a, b) => Number(!!a.statut) - Number(!!b.statut) || a.echeance.localeCompare(b.echeance)))
  },
  async validerVirement(id, echeance, recu, montantCents, date) {
    assertWrite('secretariat', 'admin')
    const v = db.virements.find((x) => x.id === id)!
    let reference: string | null = null
    if (recu) {
      const me = effective()!
      reference = db.nextReceipt()
      db.payments.push({ id: db.newId('p'), family_id: v.family_id, annee_scolaire: db.ANNEE, date_paiement: `${date ?? echeance}T12:00:00`,
        montant_cents: montantCents ?? v.montant_cents, mode_paiement: 'VIREMENT', numero_cheque: null, encaisse_par_nom: `${me.prenom ?? ''} ${me.nom}`.trim(),
        reference_recu: reference, commentaire: `Virement mensuel du ${echeance.split('-').reverse().join('/')}`, annule: false, annule_motif: null })
    }
    const i = db.virementsRecus.findIndex((x) => x.virement_id === id && x.echeance === echeance)
    if (i >= 0) db.virementsRecus.splice(i, 1)
    db.virementsRecus.push({ virement_id: id, echeance, statut: recu ? 'RECU' : 'NON_RECU' })
    return latence({ reference })
  },
  async validateOnlinePayment(id) {
    assertWrite('secretariat', 'admin')
    const p = db.payments.find((x) => x.id === id)
    if (!p || p.annule) throw new ApiError('validation', 'Paiement introuvable.')
    const me = effective()!
    Object.assign(p, { a_valider: false, valide_par_nom: `${me.prenom ?? ''} ${me.nom}`.trim(), valide_le: new Date().toISOString() })
    return latence(undefined)
  },
  async updatePayment(id, v, motif) {
    assertWrite('secretariat', 'admin')
    if (!motif.trim()) throw new ApiError('validation', 'Motif de la modification obligatoire.')
    const p = db.payments.find((x) => x.id === id)!
    if (p.annule) throw new ApiError('validation', 'Ce paiement est supprimé : il ne se modifie plus.')
    const avant = { ...p }
    Object.assign(p, v)
    historiqueDemo.push({ id: historiqueDemo.length + 1, payment_id: id, action: 'MODIFIE', avant, apres: { ...p }, motif, acteur_nom: effective()?.nom ?? null, le: new Date().toISOString() })
    return latence(undefined)
  },
  async requestPaymentDeletion(id, motif) {
    assertWrite('secretariat', 'admin')
    if (suppressionsDemo.some((d) => d.payment_id === id)) throw new ApiError('validation', 'Une demande de suppression est déjà en cours pour ce paiement.')
    suppressionsDemo.push({ id: db.newId('sup'), payment_id: id, motif, demandeur_nom: effective()?.nom ?? null, cree_le: new Date().toISOString(),
      expire_le: new Date(Date.now() + 7 * 864e5).toISOString(), validations: [{ valideur_nom: 'Secrétariat 1', decision: null }, { valideur_nom: 'Secrétariat 2', decision: null }] })
    historiqueDemo.push({ id: historiqueDemo.length + 1, payment_id: id, action: 'SUPPRESSION_DEMANDEE', avant: null, apres: null, motif, acteur_nom: effective()?.nom ?? null, le: new Date().toISOString() })
    return latence(['Secrétariat 1', 'Secrétariat 2'])
  },
  async abandonPaymentDeletion(demandeId) {
    assertWrite('secretariat', 'admin')
    const i = suppressionsDemo.findIndex((d) => d.id === demandeId)
    if (i >= 0) suppressionsDemo.splice(i, 1)
    return latence(undefined)
  },
  async listPendingDeletions() { return latence(suppressionsDemo) },
  async listPaymentHistory(id) {
    const p = db.payments.find((x) => x.id === id)
    const base: HistoriquePaiement[] = p ? [{ id: 0, payment_id: id, action: 'ENREGISTRE', avant: null, apres: { ...p }, motif: null, acteur_nom: p.encaisse_par_nom, le: p.date_paiement }] : []
    return latence([...base, ...historiqueDemo.filter((h) => h.payment_id === id)])
  },
  async viewDeletionRequest() { throw new ApiError('validation', 'Indisponible en démonstration.') },
  async decideDeletionRequest() { throw new ApiError('validation', 'Indisponible en démonstration.') },

  async createChangeRequest(input) {
    assertWrite()
    const me = effective()!
    const row = toPendingRow(input)
    const s = row.record_id ? db.students.find((x) => x.id === row.record_id) : undefined
    db.pendingChanges.push({
      ...(row as Pick<PendingChange, 'table_cible' | 'action' | 'record_id' | 'donnees_proposees'>),
      id: db.newId('pc'), commentaire_auteur: row.commentaire_auteur ?? null,
      donnees_avant: row.table_cible === 'family' ? { ...db.families.find((f) => f.id === row.record_id) }
        : row.table_cible === 'class' ? { nom_classe: db.classes.find((c) => c.id === row.record_id)?.nom_classe }
        : s ? { eleve: `${s.prenom} ${s.nom}`, family_id: s.family_id, nom: s.nom, prenom: s.prenom, date_naissance: s.date_naissance, genre: s.genre,
            famille: row.table_cible === 'student' ? db.families.find((f) => f.id === s.family_id) ?? null : undefined } : null,
      auteur_id: me.id, role_auteur: me.role, statut: 'EN_ATTENTE', date_demande: new Date().toISOString(),
      date_decision: null, motif_rejet: null, auteur: { nom: me.nom, prenom: me.prenom },
    })
    return latence(undefined, 350)
  },
  listMyRequests: (authorId) => latence(db.pendingChanges.filter((p) => p.auteur_id === authorId)
    .sort((a, b) => b.date_demande.localeCompare(a.date_demande))),
  listChangeRequests: (scope) => latence(db.pendingChanges.filter((p) => (scope === 'pending') === (p.statut === 'EN_ATTENTE')
    && (effRole() === 'admin' || (valideProfs() && p.role_auteur === 'professeur')))),
  async reviewChangeRequest(id, decision, comment, patch) {
    assertWrite('admin', 'professeur', 'secretariat')
    const pc = db.pendingChanges.find((p) => p.id === id)!
    if (effRole() !== 'admin' && !(valideProfs() && pc.role_auteur === 'professeur')) throw new ApiError('forbidden', 'Accès refusé.')
    if (pc.statut !== 'EN_ATTENTE') throw new ApiError('validation', 'Cette demande a déjà été traitée.')
    if (decision === 'REJETE' && !comment?.trim()) throw new ApiError('validation', 'Un commentaire est obligatoire pour refuser une demande.')
    if (patch) pc.donnees_proposees = { ...pc.donnees_proposees, ...patch }
    if (decision === 'APPROUVE') applyChange(pc)
    pc.statut = decision; pc.motif_rejet = decision === 'REJETE' ? comment!.trim() : null
    pc.date_decision = new Date().toISOString()
    return latence(undefined, 300)
  },

  getOverviewStats() {
    const since = format(new Date(Date.now() - 30 * 864e5), 'yyyy-MM-dd')
    const recents = db.attendance.filter((a) => a.date_seance > since)
    const presents = (l: typeof recents) => l.filter((a) => a.statut === 'PRESENT' || a.statut === 'RETARD').length
    const parMois = new Map<string, number>()
    const parSemaine = new Map<string, typeof recents>()
    for (const p of db.payments.filter((x) => !x.annule)) {
      const m = format(new Date(p.date_paiement), 'yyyy-MM')
      parMois.set(m, (parMois.get(m) ?? 0) + p.montant_cents)
    }
    for (const a of db.attendance) {
      const s = format(startOfWeek(new Date(a.date_seance), { weekStartsOn: 1 }), 'yyyy-MM-dd')
      parSemaine.set(s, [...(parSemaine.get(s) ?? []), a])
    }
    const debutMois = startOfMonth(new Date()).toISOString()
    return latence({
      eleves_actifs: db.students.filter((s) => s.statut === 'ACTIF').length,
      familles: db.families.length,
      classes: db.classes.length,
      taux_presence_30j: recents.length ? Math.round((1000 * presents(recents)) / recents.length) / 10 : null,
      encaisse_mois_cents: db.payments.filter((p) => !p.annule && p.date_paiement >= debutMois).reduce((a, p) => a + p.montant_cents, 0),
      reste_a_recouvrer_cents: db.families.map(balance).reduce((a, b) => a + Math.max(b.solde_cents, 0), 0),
      demandes_en_attente: db.pendingChanges.filter((p) => p.statut === 'EN_ATTENTE').length,
      eleves_sans_famille: db.students.filter((s) => s.statut === 'ACTIF' && !s.family_id).length,
      familles_sans_enfant: db.families.filter((f) => !db.students.some((s) => s.family_id === f.id && s.statut === 'ACTIF')).length,
      familles_sans_telephone: db.families.filter((f) => !f.resp1_tel && !f.resp2_tel && db.students.some((s) => s.family_id === f.id && s.statut === 'ACTIF')).length,
      ecarts_a_traiter: ecarts.filter((e) => e.etat === 'A_TRAITER').length,
      encaissements_par_mois: [...parMois].sort().map(([mois, total_cents]) => ({ mois, total_cents })),
      presence_par_semaine: [...parSemaine].sort().map(([semaine, l]) => ({ semaine, taux: Math.round((1000 * presents(l)) / l.length) / 10 })),
    })
  },
  listProfiles: () => latence(db.profiles),

  // ---------------------------------------------------------------- Administration
  async saveFamily({ id, ...input }) {
    assertWrite('admin', 'secretariat')
    const row = { ...input, nom_famille: input.nom_famille.trim().toUpperCase(), resp1_nom: input.resp1_nom.trim().toUpperCase() }
    if (id) {
      const f = db.families.find((x) => x.id === id)!
      Object.assign(f, row)
      return latence(f)
    }
    if (row.code_famille && db.families.some((f) => f.code_famille === row.code_famille)) throw new ApiError('validation', 'Ce code famille existe déjà.')
    const max = Math.max(0, ...db.families.map((x) => Number(/^F(\d+)$/.exec(x.code_famille ?? '')?.[1] ?? 0)))
    const f = { ...row, code_famille: row.code_famille?.trim().toUpperCase() || `F${String(max + 1).padStart(3, '0')}`, id: db.newId('f') }
    db.families.push(f)
    return latence(f)
  },
  listStudentsAdmin: (annee) => latence(db.students.map((s) => ({
    ...s, famille: db.families.find((f) => f.id === s.family_id)?.nom_famille ?? '—',
    class_ids: db.classStudents.filter((cs) => cs.student_id === s.id && db.classes.find((c) => c.id === cs.class_id)?.annee_scolaire === annee).map((cs) => cs.class_id),
  })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.prenom.localeCompare(b.prenom, 'fr'))),
  async saveStudent({ id, ...input }, classIds, annee) {
    assertWrite('admin', 'secretariat')
    const row = { ...input, nom: input.nom.trim().toUpperCase(), prenom: input.prenom.trim() }
    let s = id ? db.students.find((x) => x.id === id)! : undefined
    if (s) Object.assign(s, row); else { s = { ...row, id: db.newId('s') }; db.students.push(s) }
    const annuelles = new Set(db.classes.filter((c) => c.annee_scolaire === annee).map((c) => c.id))
    for (let i = db.classStudents.length - 1; i >= 0; i--) {
      const cs = db.classStudents[i]!
      if (cs.student_id === s.id && annuelles.has(cs.class_id) && !classIds.includes(cs.class_id)) db.classStudents.splice(i, 1)
    }
    for (const c of classIds) if (!db.classStudents.some((cs) => cs.class_id === c && cs.student_id === s!.id)) db.classStudents.push({ class_id: c, student_id: s.id })
    return latence(s)
  },
  async saveClass({ id, ...input }, annee) {
    assertWrite('admin', 'secretariat')
    if (db.classes.some((c) => normaliser(c.nom_classe) === normaliser(input.nom_classe) && c.annee_scolaire === annee && c.id !== id)) {
      throw new ApiError('validation', 'Une classe porte déjà ce nom cette année.')
    }
    const row = { ...input, nom_classe: input.nom_classe.trim(), annee_scolaire: annee }
    if (id) { const c = db.classes.find((x) => x.id === id)!; Object.assign(c, row); return latence(c) }
    const c = { ...row, id: db.newId('c'), creneau_defaut: null }
    db.classes.push(c)
    return latence(c)
  },
  async deleteClass(classId) {
    assertWrite('admin', 'secretariat')
    const n = db.classStudents.filter((cs) => cs.class_id === classId).length
    if (n) throw new ApiError('validation', `Cette classe compte encore ${n} élève(s) : retirez-les d'abord.`)
    db.classes.splice(db.classes.findIndex((c) => c.id === classId), 1)
    return latence(undefined)
  },
  async createAccounts(accounts) {
    assertWrite('admin', 'secretariat')
    const out = accounts.map((a) => {
      const email = identifiantVersEmail(a.identifiant)
      if (db.profiles.some((p) => p.email === email)) return { identifiant: a.identifiant, ok: false, error: 'identifiant déjà utilisé' }
      const familyId = a.family_id ?? db.families.find((f) => f.code_famille === a.code_famille)?.id ?? null
      if (a.role === 'famille' && !familyId) return { identifiant: a.identifiant, ok: false, error: 'famille introuvable' }
      const id = db.newId('u')
      db.profiles.push({ id, nom: a.nom, prenom: a.prenom, role: a.role, email, telephone: a.telephone, actif: true,
        family_id: a.role === 'famille' ? familyId : null, famille: db.families.find((f) => f.id === familyId)?.nom_famille ?? null })
      return { identifiant: a.identifiant, ok: true, id }
    })
    return latence(out, 600)
  },
  async setAccountActive(id, actif) {
    assertWrite('admin')
    if (id === session.userId) throw new ApiError('validation', 'Impossible de désactiver votre propre compte.')
    db.profiles.find((p) => p.id === id)!.actif = actif
    return latence(undefined)
  },
  async setStatutProf(id, statut) {
    assertWrite('admin')
    Object.assign(db.profiles.find((p) => p.id === id)!, { statut_prof: statut, stagiaire: statut === 'STAGIAIRE' })
    return latence(undefined)
  },
  async resetPassword(_id, password) {
    assertWrite('admin', 'secretariat')
    if (password.length < 8) throw new ApiError('validation', 'Mot de passe trop court (8 caractères minimum).')
    return latence(db.profiles.find((p) => p.id === _id)?.email ?? null)
  },
  getBareme: () => latence(db.bareme),
  async saveBareme(_annee, rows) {
    assertWrite('admin')
    db.bareme.splice(0, db.bareme.length, ...rows.sort((a, b) => a.nb_enfants - b.nb_enfants))
    return latence(undefined)
  },
  async importData(p) {
    assertWrite('admin')
    const avert: string[] = []
    const codes: Record<string, string> = {}
    let ec = 0, em = 0, ni = 0
    for (const f of p.familles) {
      const row = {
        code_famille: f.code, nom_famille: f.nom_famille.toUpperCase(), adresse_postale: f.adresse || null, email_principal: f.email.toLowerCase() || null,
        resp1_nom: (f.resp1_nom || f.nom_famille).toUpperCase(), resp1_prenom: f.resp1_prenom, resp1_lien: f.resp1_lien, resp1_tel: f.resp1_tel,
        resp2_nom: f.resp2_nom.toUpperCase() || null, resp2_prenom: f.resp2_prenom || null, resp2_lien: f.resp2_lien || null, resp2_tel: f.resp2_tel || null,
      }
      const ex = db.families.find((x) => x.code_famille === f.code)
      if (ex) { Object.assign(ex, row); codes[f.code] = ex.id } else { const id = db.newId('f'); db.families.push({ ...row, id }); codes[f.code] = id }
    }
    for (const c of p.classes) {
      const prof = db.profiles.find((x) => x.role === 'professeur' && x.email?.toLowerCase() === c.prof_email.toLowerCase())
      if (c.prof_email && !prof) avert.push(`Classe « ${c.nom} » : professeur ${c.prof_email} introuvable (classe créée sans professeur).`)
      const row = { teacher_id: prof?.id ?? null, jour_semaine: c.jour === '' ? null : Number(c.jour), heure_debut: c.debut || null, heure_fin: c.fin || null }
      const ex = db.classes.find((x) => normaliser(x.nom_classe) === normaliser(c.nom) && x.annee_scolaire === db.ANNEE)
      if (ex) Object.assign(ex, Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null)))
      else db.classes.push({ ...row, id: db.newId('c'), nom_classe: c.nom, annee_scolaire: db.ANNEE, creneau_defaut: null })
    }
    for (const e of p.eleves) {
      // Sans code famille : élève sans fiche famille (coordonnées à compléter)
      const fid = !e.code_famille ? null : codes[e.code_famille] ?? db.families.find((f) => f.code_famille === e.code_famille)?.id
      if (fid === undefined) { avert.push(`Élève ${e.prenom} : code famille « ${e.code_famille} » inconnu (ignoré).`); continue }
      let s = db.students.find((x) => x.family_id === fid && normaliser(x.prenom) === normaliser(e.prenom) && (fid || normaliser(x.nom) === normaliser(e.nom)))
      if (s) { s.statut = 'ACTIF'; if (e.date_naissance) s.date_naissance = e.date_naissance; if (e.genre) s.genre = e.genre; em++ }
      else {
        s = { id: db.newId('s'), family_id: fid, nom: (e.nom || db.families.find((f) => f.id === fid)?.resp1_nom || '').toUpperCase(), prenom: e.prenom,
          date_naissance: e.date_naissance || null, genre: e.genre || null, statut: 'ACTIF' }
        db.students.push(s); ec++
      }
      if (e.classe) {
        const c = db.classes.find((x) => normaliser(x.nom_classe) === normaliser(e.classe) && x.annee_scolaire === db.ANNEE)
        if (!c) avert.push(`Élève ${e.prenom} : classe « ${e.classe} » inconnue (non inscrit).`)
        else { if (!db.classStudents.some((cs) => cs.class_id === c.id && cs.student_id === s!.id)) db.classStudents.push({ class_id: c.id, student_id: s.id }); ni++ }
      }
    }
    let np = 0
    for (const pa of p.paiements ?? []) {
      const fid = codes[pa.code_famille] ?? db.families.find((f) => f.code_famille === pa.code_famille)?.id
      if (!fid) { avert.push(`Paiement de ${pa.montant} € : code famille « ${pa.code_famille} » inconnu (ignoré).`); continue }
      db.payments.push({ id: db.newId('p'), family_id: fid, annee_scolaire: db.ANNEE, date_paiement: `${pa.date}T12:00:00.000Z`, montant_cents: Math.round(Number(pa.montant) * 100),
        mode_paiement: pa.mode, numero_cheque: pa.reference || null, encaisse_par_nom: pa.encaisse_par || 'Import Excel', reference_recu: db.nextReceipt(),
        commentaire: 'Paiement antérieur importé', annule: false, annule_motif: null })
      np++
    }
    return latence({ codes, familles: p.familles.length, classes: p.classes.length, eleves_crees: ec, eleves_mis_a_jour: em, inscriptions: ni, paiements: np, paiements_deja_presents: 0, avertissements: avert }, 800)
  },
  async deleteFamily(id) {
    assertWrite('admin')
    if (db.payments.some((p) => p.family_id === id)) throw new ApiError('validation', 'Cette famille a des paiements enregistrés : elle est conservée pour la comptabilité.')
    if (db.students.some((s) => s.family_id === id && s.statut === 'ACTIF')) throw new ApiError('validation', 'Cette famille a encore des enfants actifs.')
    for (let i = db.students.length - 1; i >= 0; i--) if (db.students[i]!.family_id === id) db.students.splice(i, 1)
    db.families.splice(db.families.findIndex((f) => f.id === id), 1)
    return latence(undefined)
  },

  // Relances groupées : simulées (aucun SMS ni e-mail réellement envoyé en démo)
  async sendReminders({ family_ids, canaux }) {
    assertWrite('admin', 'secretariat')
    const res: ReminderResult[] = []
    for (const id of family_ids) {
      const f = db.families.find((x) => x.id === id)
      if (!f || balance(f).solde_cents <= 0) continue
      for (const canal of canaux) {
        const dest = canal === 'SMS' ? f.resp1_tel : f.email_principal
        if (!dest && canal === 'EMAIL') continue   // pas d'e-mail : non applicable, pas un échec
        const ok = !!dest
        res.push({ family_id: id, canal, ok, destinataire: dest, erreur: ok ? undefined : canal === 'SMS' ? 'Téléphone invalide' : 'Pas d’e-mail' })
        if (ok) relancesHistorique.unshift({ family_id: id, canal, statut: 'ENVOYE', envoye_le: new Date().toISOString() })
      }
    }
    return latence(res, 900)
  },
  listReminderHistory: () => latence(relancesHistorique),

  // Paiement en ligne : simulé (paiement immédiatement confirmé, sans redirection vers HelloAsso)
  async startOnlinePayment(familyId, demande, fournisseur = 'helloasso') {
    assertWrite()
    const f = visibleFamilies().find((x) => x.id === familyId)
    if (!f) throw new ApiError('forbidden', 'Accès refusé')
    let plan
    try { plan = calculerEcheancier(demande, balance(f).solde_cents) } catch (e) { throw new ApiError('validation', (e as Error).message) }
    const montantCents = plan.total_cents, nbEcheances = plan.echeances.length
    const id = db.newId('pel')
    // Démo : seule la 1re échéance est « prélevée » immédiatement ; les suivantes le seraient automatiquement par HelloAsso
    const echeances = plan.echeances
    const p = { id: db.newId('p'), family_id: familyId, annee_scolaire: db.ANNEE, date_paiement: new Date().toISOString(), montant_cents: echeances[0]!.montant_cents,
      mode_paiement: fournisseur === 'paypal' ? 'PAYPAL' as const : 'HELLOASSO' as const, numero_cheque: null,
      encaisse_par_nom: fournisseur === 'paypal' ? 'PayPal (paiement en ligne)' : 'HelloAsso (paiement en ligne)', reference_recu: db.nextReceipt(),
      commentaire: nbEcheances > 1 ? `Échéance 1/${nbEcheances} (démo)` : 'Paiement simulé (démo)', annule: false, annule_motif: null, a_valider: true }
    db.payments.push(p)
    paiementsEnLigne.unshift({ id, family_id: familyId, montant_cents: montantCents, statut: nbEcheances > 1 ? 'EN_COURS' : 'PAYE',
      cree_le: new Date().toISOString(), payment_id: p.id, nb_echeances: nbEcheances, echeances })
    return latence({ redirectUrl: `demo:${id}`, paiement_id: id }, 900)
  },
  verifyOnlinePayment: (id) => latence(paiementsEnLigne.find((p) => p.id === id)?.statut ?? 'ECHEC'),
  listOnlinePayments: (familyId) => latence(paiementsEnLigne.filter((p) => p.family_id === familyId)),

  // ---------------------------------------------------------------- Suivi de l'élève
  listMissingInfo() {
    if (!['professeur', 'admin', 'secretariat'].includes(effRole() ?? '')) return latence([])
    const rows: InfoManquante[] = []
    for (const cs of db.classStudents) {
      const c = db.classes.find((x) => x.id === cs.class_id && x.annee_scolaire === db.ANNEE)
      const s = db.students.find((x) => x.id === cs.student_id && x.statut === 'ACTIF')
      if (!c || !s) continue
      const f = db.families.find((x) => x.id === s.family_id) ?? null
      const sansTel = !f || (!f.resp1_tel?.trim() && !f.resp2_tel?.trim() && !f.tel_domicile?.trim())
      if (s.date_naissance && s.genre && f && !sansTel) continue
      rows.push({ student_id: s.id, prenom: s.prenom, nom: s.nom, class_id: c.id, classe: c.nom_classe, date_naissance: s.date_naissance, genre: s.genre,
        sans_famille: !f, sans_telephone: sansTel, family: f })
    }
    return latence(rows.sort((a, b) => a.classe.localeCompare(b.classe, 'fr') || a.nom.localeCompare(b.nom, 'fr')))
  },
  async completeStudent(studentId, dateNaissance, genre) {
    assertWrite('professeur', 'admin', 'secretariat')
    const s = db.students.find((x) => x.id === studentId)!
    if ((dateNaissance && s.date_naissance) || (genre && s.genre)) throw new ApiError('validation', 'Cette information est déjà renseignée : pour la corriger, utilisez « Modifier la fiche ».')
    if (dateNaissance) s.date_naissance = dateNaissance
    if (genre) s.genre = genre
    return latence(undefined)
  },
  listIncidents: (studentId) => latence(incidentsDemo.filter((i) => i.student_id === studentId)
    .sort((a, b) => b.date_incident.localeCompare(a.date_incident) || b.cree_le.localeCompare(a.cree_le))),
  async addIncident(input) {
    assertWrite('professeur', 'admin', 'secretariat')
    incidentsDemo.push({ ...input, id: db.newId('inc'), saisi_par: session.userId, saisi_nom: nomProf(session.userId), cree_le: new Date().toISOString() })
    return latence(undefined)
  },
  async deleteIncident(id) {
    assertWrite('professeur', 'admin', 'secretariat')
    const i = incidentsDemo.findIndex((x) => x.id === id)
    if (i < 0 || (incidentsDemo[i]!.saisi_par !== session.userId && !aDroitsDirection())) throw new ApiError('forbidden', 'Seul l’auteur (ou la direction) peut supprimer cet incident.')
    incidentsDemo.splice(i, 1)
    return latence(undefined)
  },
  listBulletins: (classId, periode) => latence(bulletinsDemo.filter((b) => b.class_id === classId && b.periode === periode)),
  async saveBulletin(b) {
    assertWrite('professeur', 'admin', 'secretariat')
    const i = bulletinsDemo.findIndex((x) => x.student_id === b.student_id && x.class_id === b.class_id && x.periode === b.periode)
    const row = { ...b, appreciation_generale: b.appreciation_generale?.trim() || null, maj_le: new Date().toISOString() }
    if (i >= 0) bulletinsDemo[i] = row; else bulletinsDemo.push(row)
    return latence(undefined)
  },

  // ---------------------------------------------------------------- Accueil / do'as (démo : même règle que la base)
  listPlanning: (debut, fin) => { return latence(permDemo.filter((p) => p.date_seance >= debut && p.date_seance <= fin)
    .map((p) => ({ ...p, prof: p.prof_id ? nomProf(p.prof_id) : null }))) },
  listCompteursPermanences() {
    const m = new Map<string, { accueils: number; douas: number; faits: number }>()
    for (const p of permDemo) if (p.prof_id) {
      const c = m.get(p.prof_id) ?? { accueils: 0, douas: 0, faits: 0 }
      if (p.role === 'ACCUEIL') c.accueils++; else c.douas++
      m.set(p.prof_id, c)
    }
    return latence([...m].map(([prof_id, c]) => ({ prof_id, prof: nomProf(prof_id), ...c })))
  },
  async choisirPermanence(date, creneau, role, profId) {
    if (!aDroitsDirection()) throw new ApiError('forbidden', 'Réservé à la direction.')
    const i = permDemo.findIndex((p) => p.date_seance === date && p.creneau === creneau && p.role === role)
    if (!profId) { if (i >= 0) permDemo.splice(i, 1) } else {
      if (permDemo.some((p) => p.date_seance === date && p.creneau === creneau && p.role !== role && p.prof_id === profId)) throw new ApiError('validation', 'Elle fait déjà l’autre rôle sur ce créneau.')
      const row = { date_seance: date, creneau, role, prof_id: profId, manuel: true }
      if (i >= 0) permDemo[i] = row; else permDemo.push(row)
    }
    return latence(undefined)
  },
  async recalculerPermanences() { return latence(0) },
  async setPresenceProf(profId, date, creneau, present) {
    if (!aDroitsDirection()) throw new ApiError('forbidden', 'Réservé à la direction.')
    const i = absencesDemo.findIndex((a) => a.prof_id === profId && a.date_absence === date && a.creneau === creneau)
    if (present && i >= 0) absencesDemo.splice(i, 1)
    if (!present && i < 0) absencesDemo.push({ id: db.newId('abs'), prof_id: profId, date_absence: date, creneau, motif: null, remplacante_id: null })
    return latence(undefined)
  },
  listEmploiDuTemps: () => latence(edtDemo),
  async saveEmploiDuTemps(profId, lignes) {
    if (!aDroitsDirection()) throw new ApiError('forbidden', 'Réservé à la direction.')
    for (let i = edtDemo.length - 1; i >= 0; i--) if (edtDemo[i]!.prof_id === profId) edtDemo.splice(i, 1)
    edtDemo.push(...lignes.map((l) => ({ ...l, prof_id: profId })))
    return latence(undefined)
  },
  listAbsencesProfs: (debut, fin) => latence(absencesDemo.filter((a) => a.date_absence >= debut && a.date_absence <= fin)),
  async saveAbsenceProf({ id, ...a }) {
    if (!aDroitsDirection()) throw new ApiError('forbidden', 'Réservé à la direction.')
    const i = absencesDemo.findIndex((x) => x.id === id || (x.prof_id === a.prof_id && x.date_absence === a.date_absence && x.creneau === a.creneau))
    const row = { ...a, id: id ?? db.newId('abs') }
    if (i >= 0) absencesDemo[i] = row; else absencesDemo.push(row)
    return latence(undefined)
  },
  async deleteAbsenceProf(id) {
    const i = absencesDemo.findIndex((x) => x.id === id); if (i >= 0) absencesDemo.splice(i, 1)
    return latence(undefined)
  },
  listContactsProfs: () => latence(db.profiles.filter((p) => p.role === 'professeur')
    .map((p) => ({ id: p.id, prenom: p.prenom, nom: p.nom, telephone: p.telephone ?? null, email_contact: null, statut_prof: p.statut_prof ?? 'PROFESSEUR', actif: p.actif }))),
  async saveContactProf(profId, _email, tel) {
    const p = db.profiles.find((x) => x.id === profId); if (p) p.telephone = tel || null
    return latence(undefined)
  },
  // Inscriptions : non simulées en mode démo (aucune campagne)
  listCampaigns: () => latence([]),
  openCampaign: () => Promise.reject(new ApiError('validation', 'Non disponible en mode démo.')),
  setCampaignDeadline: () => Promise.reject(new ApiError('validation', 'Non disponible en mode démo.')),
  listInscriptions: () => latence([]),
  listFamiliesForInscription: () => latence([]),
  getNotice: () => latence(null),
  acceptNotice: () => Promise.reject(new ApiError('validation', 'Non disponible en mode démo.')),
  requestInscription: () => Promise.reject(new ApiError('validation', 'Non disponible en mode démo.')),
  decideInscription: () => Promise.reject(new ApiError('validation', 'Non disponible en mode démo.')),
  assignInscription: () => Promise.reject(new ApiError('validation', 'Non disponible en mode démo.')),
  switchSchoolYear: () => Promise.reject(new ApiError('validation', 'Non disponible en mode démo.')),
}
