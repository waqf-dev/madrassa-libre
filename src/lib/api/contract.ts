import type {
  ReglagesStructure,
  AccountInput, AccountResult, AttendanceRecord, BaremeRow, ChangeRequestInput, ClassCard, Classe, Collegue, ClasseInput, Creneau, Direction, Ecart, EleveTrouve, EvaluationInput, EvaluationModif, FamilleLite, Family, FamilyBalance, FamilyInput, Grade, GradeEntryInput, ImportPayload, ImportResult, InscriptionResultat, MotifEcart, NouvelEleve, OnlinePayment, OverviewStats, Parametres, Passage, Payment, PaymentInput, PendingChange, ProfEquipe, ProfileRow, ReminderHistory, ReminderRequest, ReminderResult, RollCallInput, RollCallResult, RosterEntry, Student, StudentAdmin, StudentInput, StudentLite, VirementAttendu, Groupe, PeriodeVacances, PaiementLibre, DemandeAcces, DemandeAccesInput, CompteFamille, VirementInput, VirementPermanent, Whoami, PaymentUpdate, HistoriquePaiement, SuppressionEnCours, DemandeSuppressionVue, CampagneInscription, DemandeInscription, FamillePourInscription, NoticeStatut,
  Bulletin, Incident, IncidentInput, InfoManquante, Periode, StatutProf,
  AbsenceInput, AbsenceProf, CompteurPermanence, ContactProf, EdtLigne, Permanence, RolePermanence,
  FournisseurEnLigne,
} from '../types'
import type { DemandeEcheancier } from '../echeancier'

/**
 * Contrat unique implémenté deux fois : Supabase (réel) et /lib/mocks (démo).
 * Les composants ne connaissent que ce contrat, via les hooks SWR de /lib/hooks.
 */
export interface Api {
  // Session
  whoami(): Promise<Whoami | null>
  startImpersonation(targetId: string): Promise<Whoami>
  stopImpersonation(): Promise<Whoami | null>
  getParametres(): Promise<Parametres>
  updateStructure(reglages: ReglagesStructure): Promise<void>
  uploadStructureFile(nom: string, fichier: File): Promise<string>

  // Classes
  getTeacherClasses(teacherId: string | null, annee: string, today: string): Promise<ClassCard[]>
  listClasses(annee: string): Promise<Classe[]>
  getClass(classId: string): Promise<Classe>
  getClassRoster(classId: string): Promise<RosterEntry[]>
  /** Directeur, adjoints, administrateur : nom de la classe et professeur principal, sans validation. */
  updateClass(classId: string, nom: string, teacherId: string | null, groupe: Groupe | null): Promise<void>
  /** Noms de classe personnels du professeur connecté (lui seul les voit). */
  listClassAliases(): Promise<Record<string, string>>
  setClassAlias(classId: string, alias: string | null): Promise<void>
  // Calendrier des vacances (direction, administrateur)
  listVacances(): Promise<PeriodeVacances[]>
  saveVacances(periode: Omit<PeriodeVacances, 'id'> & { id?: string }): Promise<void>
  deleteVacances(id: string): Promise<void>
  // Lien HelloAsso fixe
  listPaiementsLibres(): Promise<PaiementLibre[]>
  rattacherPaiementLibre(id: string, familyId: string | null): Promise<{ reference: string | null }>
  getMainTeacher(classId: string): Promise<string | null>
  /** Recherche dans toute l'école (prénom / nom, sans accents). */
  searchStudents(q: string, annee: string): Promise<EleveTrouve[]>
  /** Depuis l'appel : élève existant déplacé dans la classe, ou nouvel élève créé ; direction et secrétariat prévenus. */
  enrollStudent(classId: string, studentId: string | null, eleve?: NouvelEleve): Promise<InscriptionResultat>

  // Présences
  getClassAttendance(classId: string, date: string, creneau: Creneau): Promise<AttendanceRecord[]>
  /** Historique de l'appel d'une classe entre deux dates (feuille d'appel) ; `eleve` = « Prénom NOM » si lisible. */
  getClassAttendanceHistory(classId: string, debut: string, fin: string): Promise<(AttendanceRecord & { eleve?: string | null })[]>
  /** Passage d'appel : liste vide = confirmation de l'appel précédent. Les écarts sans explication alertent la direction. */
  submitRollCall(classId: string, date: string, creneau: Creneau, records: RollCallInput[]): Promise<RollCallResult>
  getRollCallPassages(classId: string, date: string, creneau: Creneau): Promise<Passage[]>
  getChildrenAttendance(since: string): Promise<AttendanceRecord[]>

  // Notes
  getClassGrades(classId: string): Promise<Grade[]>
  submitGrades(classId: string, evaluation: EvaluationInput, entries: GradeEntryInput[]): Promise<void>
  getChildrenGrades(): Promise<Grade[]>
  /** Supprime une évaluation entière (réservé à son créateur et à l'administrateur). */
  deleteEvaluation(classId: string, ev: { date: string; matiere: string; intitule: string | null }): Promise<void>
  /** Renomme une évaluation (intitulé, matière, date) ; les notes sont conservées. */
  renameEvaluation(classId: string, ev: { date: string; matiere: string; intitule: string | null }, nouveau: EvaluationModif): Promise<void>
  /** Matières retirées des suggestions : `globale` = pour toute l'appli. */
  listMatieresMasquees(): Promise<{ matiere: string; globale: boolean }[]>
  /** Retire (ou remet) une matière des suggestions. Renvoie 'TOUS' (admin / compte école) ou 'MOI'. */
  masquerMatiere(matiere: string, masquer: boolean): Promise<'TOUS' | 'MOI'>
  /** Collègues autorisés à modifier une évaluation (choisis par sa créatrice ou la direction). */
  partagerEvaluation(classId: string, ev: { date: string; matiere: string; intitule: string | null }, profs: string[]): Promise<void>
  /** Professeurs de l'école (noms seulement). */
  listCollegues(): Promise<Collegue[]>

  // Familles
  getFamily(familyId: string): Promise<Family>
  getFamilyStudents(familyId: string): Promise<Student[]>
  listFamilyBalances(): Promise<FamilyBalance[]>
  getFamilyBalance(familyId: string): Promise<FamilyBalance | null>
  listStudentsLite(): Promise<StudentLite[]>
  listFamiliesLite(): Promise<FamilleLite[]>
  /** Allergie, traitement… : enregistré tout de suite (parents de l'enfant, professeurs, personnel) ; direction et secrétariat prévenus. */
  setImportantInfo(studentId: string, texte: string): Promise<void>

  // Paiements
  listPayments(filters: { familyId?: string; annee: string; limit?: number }): Promise<Payment[]>
  createPayment(input: PaymentInput): Promise<Payment>
  /** Modification directe (admin / secrétariat), motif obligatoire, conservée dans l'historique. */
  updatePayment(paymentId: string, input: PaymentUpdate, motif: string): Promise<void>
  /** Paiement en ligne (HelloAsso, PayPal) contrôlé par l'administrateur ou le secrétariat. */
  validateOnlinePayment(paymentId: string): Promise<void>
  /** Envoie un lien de validation à chaque membre du secrétariat ; supprimé après 2 validations. Renvoie les destinataires. */
  requestPaymentDeletion(paymentId: string, motif: string): Promise<string[]>
  abandonPaymentDeletion(demandeId: string): Promise<void>
  listPendingDeletions(): Promise<SuppressionEnCours[]>
  listPaymentHistory(paymentId: string): Promise<HistoriquePaiement[]>
  /** Page publique du lien reçu par e-mail. */
  viewDeletionRequest(jeton: string): Promise<DemandeSuppressionVue>
  decideDeletionRequest(jeton: string, valide: boolean): Promise<{ statut: string; validations?: number; deja?: string }>
  // Virements mensuels : notés par le secrétariat, enregistrés comme paiements une fois reçus
  listVirements(familyId: string): Promise<VirementPermanent[]>
  // Accès des familles (écran de connexion, sans compte)
  /** 'envoye' (réponse identique que l'adresse soit connue ou non) ou 'indisponible' (envoi d'e-mails non configuré). */
  requestCredentials(email: string): Promise<'envoye' | 'indisponible'>
  requestAccess(input: DemandeAccesInput): Promise<void>
  listAccessRequests(): Promise<DemandeAcces[]>
  resolveAccessRequest(id: string, statut: 'TRAITEE' | 'REJETEE', familyId?: string | null): Promise<void>
  listFamilyAccounts(familyId: string): Promise<CompteFamille[]>
  setFamilyEmail(familyId: string, email: string): Promise<void>
  saveVirement(input: VirementInput): Promise<void>
  stopVirement(virementId: string): Promise<void>
  listVirementsAttendus(): Promise<VirementAttendu[]>
  validerVirement(virementId: string, echeance: string, recu: boolean, montantCents?: number, date?: string): Promise<{ reference: string | null }>

  // Demandes de changement
  createChangeRequest(input: ChangeRequestInput): Promise<void>
  listMyRequests(authorId: string): Promise<PendingChange[]>
  listChangeRequests(scope: 'pending' | 'decided'): Promise<PendingChange[]>
  reviewChangeRequest(id: string, decision: 'APPROUVE' | 'REJETE', comment?: string, patch?: Record<string, unknown>): Promise<void>

  // Vie scolaire (directeur et adjoints)
  listEcarts(scope: 'A_TRAITER' | 'HISTORIQUE'): Promise<Ecart[]>
  resolveEcart(id: string, motif: MotifEcart, commentaire: string | null): Promise<void>
  listTeachersTeam(): Promise<ProfEquipe[]>
  setDirection(profileId: string, niveau: Direction | null): Promise<void>

  // Suivi de l'élève (professeurs et personnel ; jamais visible des familles)
  /** Élèves des classes de l'année à qui il manque date de naissance, fille/garçon, famille ou téléphone. */
  listMissingInfo(): Promise<InfoManquante[]>
  /** Complète une date de naissance / un genre VIDES (une valeur existante se corrige par une demande). */
  completeStudent(studentId: string, dateNaissance: string | null, genre: 'F' | 'M' | null): Promise<void>
  listIncidents(studentId: string): Promise<Incident[]>
  addIncident(input: IncidentInput): Promise<void>
  deleteIncident(id: string): Promise<void>
  listBulletins(classId: string, periode: Periode): Promise<Bulletin[]>
  saveBulletin(b: Bulletin): Promise<void>

  // Accueil / do'as et effectifs (écriture : direction, professeurs avec ses droits, admin)
  listPlanning(debut: string, fin: string): Promise<Permanence[]>
  listCompteursPermanences(): Promise<CompteurPermanence[]>
  /** profId null = rendre le créneau au calcul automatique */
  choisirPermanence(date: string, creneau: Creneau, role: RolePermanence, profId: string | null): Promise<void>
  recalculerPermanences(): Promise<number>
  /** Calendrier vert / rouge : présente (retire l'absence) ou absente (non remplacée) sur une demi-journée. */
  setPresenceProf(profId: string, date: string, creneau: Creneau, present: boolean): Promise<void>
  listEmploiDuTemps(): Promise<EdtLigne[]>
  /** Remplace l'emploi du temps d'une professeure (le planning se recalcule tout seul). */
  saveEmploiDuTemps(profId: string, lignes: Omit<EdtLigne, 'prof_id'>[]): Promise<void>
  listAbsencesProfs(debut: string, fin: string): Promise<AbsenceProf[]>
  saveAbsenceProf(a: AbsenceInput): Promise<void>
  deleteAbsenceProf(id: string): Promise<void>
  listContactsProfs(): Promise<ContactProf[]>
  saveContactProf(profId: string, email: string, tel: string): Promise<void>

  // Admin
  getOverviewStats(): Promise<OverviewStats>
  listProfiles(): Promise<ProfileRow[]>

  // Administration (familles, élèves, classes, comptes, barème, import)
  saveFamily(input: FamilyInput): Promise<Family>
  listStudentsAdmin(annee: string): Promise<StudentAdmin[]>
  saveStudent(input: StudentInput, classIds: string[], annee: string): Promise<Student>
  saveClass(input: ClasseInput, annee: string): Promise<Classe>
  deleteClass(classId: string): Promise<void>
  createAccounts(accounts: AccountInput[]): Promise<AccountResult[]>
  setAccountActive(profileId: string, actif: boolean): Promise<void>
  /** Statut d'un professeur : Professeur, Ustadha ou Stagiaire (mêmes droits ; administrateur seulement). */
  setStatutProf(profileId: string, statut: StatutProf): Promise<void>
  /** Nouveau mot de passe, vérifié par une connexion test ; renvoie l'identifiant de connexion réel. */
  resetPassword(profileId: string, password: string): Promise<string | null>
  getBareme(annee: string): Promise<BaremeRow[]>
  saveBareme(annee: string, rows: BaremeRow[]): Promise<void>
  importData(payload: Omit<ImportPayload, 'equipe'>): Promise<ImportResult>
  deleteFamily(familyId: string): Promise<void>

  // Relances groupées (SMS / e-mail, envoi par le serveur)
  sendReminders(req: ReminderRequest): Promise<ReminderResult[]>
  listReminderHistory(): Promise<ReminderHistory[]>

  // Paiement en ligne HelloAsso
  startOnlinePayment(familyId: string, demande: DemandeEcheancier, fournisseur?: FournisseurEnLigne): Promise<{ redirectUrl: string; paiement_id: string }>
  verifyOnlinePayment(paiementId: string): Promise<OnlinePayment['statut']>
  listOnlinePayments(familyId: string): Promise<OnlinePayment[]>

  // Réinscriptions / nouvelles inscriptions
  listCampaigns(): Promise<CampagneInscription[]>
  openCampaign(annee: string | null, dateLimite: string | null, ouverte: boolean): Promise<string>
  setCampaignDeadline(annee: string, date: string | null): Promise<void>
  listInscriptions(annee: string): Promise<DemandeInscription[]>
  listFamiliesForInscription(): Promise<FamillePourInscription[]>
  getNotice(familyId: string): Promise<NoticeStatut | null>
  acceptNotice(familyId: string, sante: boolean): Promise<NoticeStatut>
  requestInscription(annee: string, familyId: string, studentId: string | null, reinscrire: boolean, enfant?: NouvelEleve | null, commentaire?: string | null): Promise<{ id: string; statut: DemandeInscription['statut'] }>
  decideInscription(id: string, valider: boolean, commentaire?: string | null): Promise<string>
  assignInscription(id: string, classId: string | null): Promise<void>
  switchSchoolYear(annee: string): Promise<{ classes: number; eleves: number; archives: number }>
}
