/**
 * Types de domaine : alignés sur le schéma Supabase (noms de colonnes du backend),
 * sauf les montants, convertis en CENTIMES entiers par la couche api/.
 */
export type Role = 'admin' | 'secretariat' | 'professeur' | 'famille'
export type StatutPresence = 'PRESENT' | 'ABSENT_JUSTIFIE' | 'ABSENT_NON_JUSTIFIE' | 'RETARD'
export type ModePaiement = 'ESPECES' | 'CHEQUE' | 'VIREMENT' | 'CB' | 'HELLOASSO' | 'PAYPAL'
/** Paiement en ligne : HelloAsso ou PayPal (migration 48). */
export type FournisseurEnLigne = 'helloasso' | 'paypal'
export const estEnLigne = (m: ModePaiement) => m === 'HELLOASSO' || m === 'PAYPAL'
export type LienParente = 'PERE' | 'MERE' | 'TUTEUR' | 'AUTRE'
/** Statut affiché d'un professeur : mêmes droits pour les trois. */
export type StatutProf = 'PROFESSEUR' | 'USTADHA' | 'STAGIAIRE'
export type Palier = 'ACQUIS' | 'EN_COURS' | 'NON_ACQUIS'
export type PcTable = 'family' | 'student' | 'class_student' | 'class'
export type PcAction = 'CREATION' | 'MODIFICATION' | 'SUPPRESSION' | 'TRANSFERT_CLASSE'
export type PcStatut = 'EN_ATTENTE' | 'APPROUVE' | 'REJETE'
/** Direction de la madrassa : le directeur (« super prof ») et jusqu'à 2 adjoints qu'il désigne. */
export type Direction = 'DIRECTEUR' | 'ADJOINT'
/** Demi-journée de l'appel (le jour est donné par la date : samedi ou mercredi). */
export type Creneau = 'MATIN' | 'APRES_MIDI'
/** Explication d'un écart entre deux appels de la même demi-journée. */
export type MotifEcart = 'RETARD' | 'ERREUR' | 'PARTI_AVEC_PARENT' | 'AUTRE'

export interface Whoami {
  real_id: string
  real_role: Role
  effective_id: string
  role: Role
  family_id: string | null
  nom: string
  prenom: string | null
  direction: Direction | null
  /** Compte de l'école (administration de la madrassa) */
  compte_ecole?: boolean
  impersonating: boolean
  expires_at: string | null
}

export interface Parametres {
  nom_etablissement: string
  annee_courante: string
  telephone_contact: string | null
  email_contact: string | null
  // Réglages de la structure (migration 45, Administration → Structure)
  nom_association?: string | null
  /** Nom en arabe, en tête des bulletins (vide = « مدرسة ») */
  nom_arabe?: string | null
  adresse?: string | null
  iban?: string | null
  lien_paiement?: string | null
  logo_url?: string | null
  logo2_url?: string | null
  reglement_pdf_url?: string | null
  reglement_images?: string[]
  encaisseurs?: string[]
  partager_suggestions?: boolean
  // Moyens de paiement en ligne proposés aux familles (migration 48)
  paiement_helloasso?: boolean
  paiement_paypal?: boolean
}

/** Champs modifiables par l'administrateur (modifier_structure). */
export type ReglagesStructure = Partial<Pick<Parametres, 'nom_etablissement' | 'nom_arabe' | 'nom_association' | 'adresse' | 'telephone_contact' | 'email_contact'
  | 'iban' | 'lien_paiement' | 'logo_url' | 'logo2_url' | 'reglement_pdf_url' | 'reglement_images' | 'encaisseurs' | 'partager_suggestions' | 'paiement_helloasso' | 'paiement_paypal'>>

export interface Family {
  id: string
  code_famille: string | null
  nom_famille: string
  adresse_postale: string | null
  email_principal: string | null
  /** 2e e-mail (relances envoyées aux deux) */
  email_secondaire?: string | null
  resp1_nom: string
  resp1_prenom: string
  resp1_lien: LienParente
  resp1_tel: string | null   // null = aucun numéro connu (signalé « ! » aux professeurs)
  resp2_nom: string | null
  resp2_prenom: string | null
  resp2_lien: LienParente | null
  resp2_tel: string | null
  /** Précision quand le lien est « Autre » (frère, grand-mère…) */
  resp1_lien_precision?: string | null
  resp2_lien_precision?: string | null
  /** Téléphone du domicile */
  tel_domicile?: string | null
}

export type FamilyContact = Pick<Family,
  'id' | 'nom_famille' | 'resp1_prenom' | 'resp1_nom' | 'resp1_lien' | 'resp1_tel' | 'resp2_prenom' | 'resp2_nom' | 'resp2_lien' | 'resp2_tel'>
  & Partial<Pick<Family, 'code_famille' | 'adresse_postale' | 'email_principal' | 'resp1_lien_precision' | 'resp2_lien_precision' | 'tel_domicile'>>   // fiche complète pour les professeurs

export interface Student {
  id: string
  family_id: string | null        // null = élève sans fiche famille (à compléter)
  infos_famille?: string | null   // indications partielles données par le professeur
  nom: string
  prenom: string
  date_naissance: string | null
  genre: 'F' | 'M' | null
  statut: 'ACTIF' | 'ARCHIVE'
  infos_importantes?: string | null   // allergie, traitement, handicap… (parents, professeurs, personnel)
}

export type StudentLite = { id: string; family_id: string; nom: string; prenom: string }

export interface Classe {
  id: string
  nom_classe: string
  annee_scolaire: string
  teacher_id: string | null
  creneau_defaut: string | null
  jour_semaine: number | null   // 0 = dimanche
  heure_debut: string | null    // « 09:00:00 »
  heure_fin: string | null
  groupe?: Groupe | null        // « grands » le matin (samedi, vacances), « petits » le matin le mercredi
  exempte_cotisation?: boolean  // élèves non comptés dans la cotisation familiale (ex. classes 10)
  complementaire?: boolean      // classe complémentaire (ex. HIFDH) : seule, elle ne compte pas dans la cotisation
}
export type Groupe = 'GRANDS' | 'PETITS'

/** Vacances : seuls les jours listés ont cours (hors vacances : samedi et mercredi). */
export interface PeriodeVacances { id: string; nom: string; debut: string; fin: string; jours: string[] }

/** Paiement reçu par le lien HelloAsso fixe, à rattacher à une famille. */
export interface PaiementLibre {
  id: string; order_id: number; montant_cents: number; date_paiement: string; payeur: string; email: string | null
  details: string | null; family_suggeree: string | null
}

export interface ClassCard extends Classe {
  effectif: number
  appel_fait_aujourdhui: boolean
}

export interface RosterEntry {
  id: string
  nom: string
  prenom: string
  date_naissance?: string | null
  genre?: 'F' | 'M' | null
  infos_importantes?: string | null
  family: FamilyContact | null
}

/** Élève trouvé dans toute l'école (ajout depuis l'appel) ; `classes` = classes actuelles de l'année. */
export interface EleveTrouve { id: string; prenom: string; nom: string; date_naissance: string | null; genre: 'F' | 'M' | null; classes: string | null }
export interface NouvelEleve { prenom: string; nom: string; date_naissance: string | null; genre: 'F' | 'M' | null }
/** AJOUTE = créé ; DEPLACE = venu d'une autre classe ; INSCRIT = connu mais sans classe ; DEJA = déjà dans la classe. */
export interface InscriptionResultat { action: 'AJOUTE' | 'DEPLACE' | 'INSCRIT' | 'DEJA'; student_id: string; eleve: string; anciennes?: string | null }

export interface AttendanceRecord {
  student_id: string
  class_id: string
  date_seance: string
  creneau?: Creneau | 'principal'
  statut: StatutPresence
  remarque: string | null
  minutes_retard: number | null
  parti_a?: string | null       // récupéré par un parent pendant la demi-journée
  saisi_par?: string | null
}

export type RollCallInput = Pick<AttendanceRecord, 'student_id' | 'statut' | 'remarque' | 'minutes_retard'> & { motif?: MotifEcart | null }
export interface RollCallResult { ecarts: number; non_expliques: number }

/** Passage d'un professeur dans une classe pour une demi-journée (appel fait ou confirmé). */
export interface Passage { id: string; prof_id: string | null; prof: string; fait_le: string; nb_ecarts: number }

/** Écart entre l'appel d'un professeur et celui du suivant. */
export interface Ecart {
  id: string; student_id: string; eleve: string; family_id: string | null; class_id: string; classe: string
  date_seance: string; creneau: Creneau; statut_avant: StatutPresence; statut_apres: StatutPresence
  avant_par: string; signale_par: string; signale_le: string
  motif: MotifEcart | null; commentaire: string | null; etat: 'EXPLIQUE' | 'A_TRAITER' | 'TRAITE'
  traite_par: string | null; traite_le: string | null
}

export interface Collegue { id: string; nom: string; prenom: string | null }

export interface ProfEquipe { id: string; nom: string; prenom: string | null; direction: Direction | null }

export interface Grade {
  id: string
  student_id: string
  class_id: string
  date: string
  matiere: string
  intitule: string | null
  note: number | null
  bareme: number
  coefficient: number
  palier: Palier | null
  appreciation: string | null
  /** Élève absent à l'évaluation (note vide, « abs ») */
  absent?: boolean
  /** Contrôle continu (par défaut) ou examen : colonnes du bulletin */
  type_eval?: TypeEval
  /** Professeur qui a créé la ligne (jamais modifié) */
  cree_par?: string | null
  /** Collègues autorisés par la créatrice à modifier l'évaluation (migration 51) */
  co_editeurs?: string[]
  created_at?: string
}

export type TypeEval = 'CONTROLE' | 'EXAMEN' | 'SIMPLE'

export interface EvaluationInput {
  intitule: string
  matiere: string
  date: string
  bareme: number
  coefficient: number
  type_eval?: TypeEval
}

/** Ce qui peut être changé sur une évaluation déjà enregistrée (notes conservées). */
export interface EvaluationModif { intitule: string; matiere: string; date: string; bareme: number; coefficient: number; type_eval: TypeEval }

export interface GradeEntryInput {
  id?: string                 // note déjà enregistrée (mise à jour) ; absent = nouvelle ligne
  student_id: string
  note: number | null         // null = non noté
  absent?: boolean            // absent à l'évaluation (note null)
  appreciation: string | null
}

export interface FamilyBalance {
  family_id: string
  nom_famille: string
  resp1_prenom: string
  resp1_nom: string
  resp1_tel: string | null
  resp2_prenom: string | null
  resp2_nom: string | null
  resp2_tel: string | null
  email_principal: string | null
  email_secondaire?: string | null
  code_famille: string | null
  annee_scolaire: string
  total_du_cents: number
  total_regle_cents: number
  solde_cents: number
  dernier_paiement: string | null
  nb_eleves: number
}

export interface Payment {
  id: string
  family_id: string
  annee_scolaire: string
  date_paiement: string
  montant_cents: number
  mode_paiement: ModePaiement
  numero_cheque: string | null
  encaisse_par_nom: string
  reference_recu: string
  commentaire: string | null
  annule: boolean
  annule_motif: string | null
  annule_le?: string | null
  /** Paiement en ligne arrivé automatiquement, en attente de contrôle par l'administrateur ou le secrétariat. */
  a_valider?: boolean
  valide_par_nom?: string | null
  valide_le?: string | null
}

/** Modification d'un paiement (admin / secrétariat) : motif obligatoire, tracée dans l'historique. */
export type PaymentUpdate = Pick<Payment, 'family_id' | 'date_paiement' | 'montant_cents' | 'mode_paiement' | 'numero_cheque' | 'encaisse_par_nom' | 'commentaire'>

/** Ligne de l'historique d'un paiement (jamais modifiée ni effacée). */
export interface HistoriquePaiement {
  id: number; payment_id: string
  action: 'ENREGISTRE' | 'MODIFIE' | 'SUPPRESSION_DEMANDEE' | 'SUPPRESSION_VALIDEE_PAR' | 'SUPPRESSION_REFUSEE' | 'SUPPRESSION_ABANDONNEE' | 'SUPPRIME'
  avant: Record<string, unknown> | null; apres: Record<string, unknown> | null
  motif: string | null; acteur_nom: string | null; le: string
}

/** Demande de suppression en cours : 2 validations du secrétariat par e-mail. */
export interface SuppressionEnCours {
  id: string; payment_id: string; motif: string; demandeur_nom: string | null; cree_le: string; expire_le: string
  validations: { valideur_nom: string; decision: 'VALIDE' | 'REFUSE' | null }[]
}

/** Ce que voit le membre du secrétariat qui ouvre son lien de validation. */
export interface DemandeSuppressionVue {
  valideur: string; ma_decision: 'VALIDE' | 'REFUSE' | null
  statut: 'EN_ATTENTE' | 'VALIDEE' | 'REFUSEE' | 'ABANDONNEE' | 'EXPIREE'
  motif: string; demandeur: string | null; cree_le: string; expire_le: string
  famille: string; code_famille: string | null; montant: number; date_paiement: string
  mode_paiement: ModePaiement; reference_recu: string; encaisse_par_nom: string
  validations: { nom: string; decision: 'VALIDE' | 'REFUSE' | null; le: string | null }[]
}

/** Virement permanent d'une famille : montant et jour du mois. */
export interface VirementPermanent {
  id: string; family_id: string; montant_cents: number; jour: number
  date_debut: string; date_fin: string | null; titulaire: string | null; note: string | null; actif: boolean
}
export type VirementInput = Pick<VirementPermanent, 'family_id' | 'montant_cents' | 'jour' | 'date_debut' | 'titulaire' | 'note'> & { id?: string }
/** Virement attendu, à confirmer sur le relevé bancaire (`statut` NON_RECU = déjà signalé non reçu). */
export interface VirementAttendu {
  virement_id: string; family_id: string; nom_famille: string; code_famille: string | null; resp1_prenom: string
  titulaire: string | null; echeance: string; montant_cents: number; statut: 'NON_RECU' | null
}

/** Demande d'accès envoyée sans compte depuis l'écran de connexion. */
export interface DemandeAccesInput {
  nom: string; prenom: string; lien: LienParente; nb_enfants: number; email: string; telephone: string; message: string
}
export interface DemandeAcces extends Omit<DemandeAccesInput, 'email' | 'message'> {
  id: string; email: string | null; message: string | null; statut: 'NOUVELLE' | 'TRAITEE' | 'REJETEE'; family_id: string | null; cree_le: string
}
/** Compte famille existant (pour renouveler l'accès). */
export interface CompteFamille { id: string; email: string; prenom: string | null; nom: string }

export interface PaymentInput {
  family_id: string
  annee_scolaire: string
  date_paiement: string
  montant_cents: number
  mode_paiement: ModePaiement
  numero_cheque: string | null
  encaisse_par_nom: string
  commentaire: string | null
}

export interface PendingChange {
  id: string
  table_cible: PcTable
  record_id: string | null
  action: PcAction
  donnees_proposees: Record<string, unknown>
  donnees_avant: Record<string, unknown> | null
  commentaire_auteur: string | null
  auteur_id: string
  role_auteur: Role
  statut: PcStatut
  date_demande: string
  date_decision: string | null
  motif_rejet: string | null
  auteur: { nom: string; prenom: string | null } | null
}

export type ChangeRequestInput =
  | { kind: 'remove'; class_id: string; student_id: string; motif: string }
  | { kind: 'move'; class_id: string; to_class_id: string; student_id: string; motif: string }
  | { kind: 'add'; class_id: string; motif: string; eleve: { prenom: string; nom: string; date_naissance: string | null; genre: 'F' | 'M' | null }
      responsable: { prenom: string; nom: string; lien: LienParente | ''; tel: string } }   // tout est facultatif
  | { kind: 'contact'; family_id: string; changes: Partial<Record<ContactField, string>> }
  // Numéros des parents obtenus par un professeur (famille existante, ou élève sans fiche famille)
  | { kind: 'phones'; family_id: string | null; student_id: string; motif: string
      changes: Partial<Record<RespField, string>>
      famille?: { resp1_prenom: string; resp1_lien: LienParente; resp1_tel: string; resp2_prenom: string; resp2_lien: LienParente | ''; resp2_tel: string } }
  // Fiche élève corrigée par le professeur : orthographe de l'élève, responsables corrigés ou ajoutés
  | { kind: 'fiche'; student_id: string; motif: string; eleve: { prenom?: string; nom?: string; date_naissance?: string; genre?: 'F' | 'M' }
      famille: Partial<Record<RespField, string>> | null }
  // « La liste de la 1A correspond en fait à la 2B » (si la 2B existe, les deux noms sont échangés)
  | { kind: 'class-name'; class_id: string; nom_classe: string; motif: string }

export type RespField = `${'resp1' | 'resp2'}_${'prenom' | 'nom' | 'lien' | 'tel'}`

export const CONTACT_FIELDS = ['resp1_lien', 'resp1_tel', 'resp2_lien', 'resp2_prenom', 'resp2_nom', 'resp2_tel', 'email_principal', 'adresse_postale'] as const
export type ContactField = (typeof CONTACT_FIELDS)[number]

export interface FamilleLite {
  id: string; code_famille: string | null; nom_famille: string
  resp1_prenom: string; resp1_nom: string; resp1_tel: string | null
  resp2_prenom: string | null; resp2_nom: string | null; resp2_tel: string | null
}

export interface ProfileRow {
  id: string
  nom: string
  prenom: string | null
  role: Role
  email: string | null
  telephone: string | null
  famille: string | null
  family_id: string | null
  actif: boolean
  direction?: Direction | null
  /** Professeur stagiaire (statut_prof = STAGIAIRE) */
  stagiaire?: boolean
  /** Professeur, Ustadha ou Stagiaire : mêmes droits */
  statut_prof?: StatutProf
  /** Compte de l'école (administration de la madrassa) : droits de directeur, n'est pas une enseignante */
  compte_ecole?: boolean
}

export interface OverviewStats {
  eleves_actifs: number
  familles: number
  classes: number
  taux_presence_30j: number | null
  encaisse_mois_cents: number
  reste_a_recouvrer_cents: number
  demandes_en_attente: number
  eleves_sans_famille: number
  familles_sans_enfant: number
  familles_sans_telephone: number
  ecarts_a_traiter: number
  encaissements_par_mois: { mois: string; total_cents: number }[]
  presence_par_semaine: { semaine: string; taux: number }[]
}

// ------------------------------------------------------------ Administration
export type FamilyInput = Omit<Family, 'id'> & { id?: string }

export interface StudentInput {
  id?: string
  family_id: string | null
  nom: string
  prenom: string
  date_naissance: string | null
  genre: 'F' | 'M' | null
  statut: 'ACTIF' | 'ARCHIVE'
  infos_importantes?: string | null
}

export interface StudentAdmin extends Student {
  famille: string
  class_ids: string[]   // inscriptions de l'année courante
}

export interface ClasseInput {
  id?: string
  nom_classe: string
  teacher_id: string | null
  jour_semaine: number | null
  heure_debut: string | null
  heure_fin: string | null
  groupe?: Groupe | null
  exempte_cotisation?: boolean
  complementaire?: boolean
}

export interface AccountInput {
  identifiant: string            // e-mail, ou identifiant simple (code famille) sans « @ »
  password: string
  role: Role
  nom: string
  prenom: string | null
  telephone: string | null
  family_id?: string | null
  code_famille?: string | null
}
export interface AccountResult { identifiant: string; ok: boolean; id?: string; error?: string }

export interface BaremeRow { nb_enfants: number; montant_cents: number }

export interface ImportFamille {
  code: string; nom_famille: string; resp1_prenom: string; resp1_nom: string; resp1_lien: LienParente; resp1_tel: string
  resp2_prenom: string; resp2_nom: string; resp2_lien: LienParente | ''; resp2_tel: string; email: string; adresse: string
  creer_compte: boolean
}
export interface ImportEleve { code_famille: string; prenom: string; nom: string; date_naissance: string; genre: 'F' | 'M' | ''; classe: string }
export interface ImportClasse { nom: string; prof_email: string; jour: string; debut: string; fin: string; sans_cotisation?: '' | 'true' | 'false' }
export interface ImportEquipe { role: Role; prenom: string; nom: string; email: string; telephone: string; direction?: Direction | null; statut?: StatutProf }
export interface ImportPaiement { code_famille: string; date: string; montant: string; mode: 'ESPECES' | 'CHEQUE' | 'VIREMENT' | 'CB'; reference: string; encaisse_par: string; note: string }
export interface ImportPayload { familles: ImportFamille[]; eleves: ImportEleve[]; classes: ImportClasse[]; equipe: ImportEquipe[]; paiements: ImportPaiement[] }
export interface ImportResult {
  codes: Record<string, string>
  familles: number; classes: number; eleves_crees: number; eleves_mis_a_jour: number; inscriptions: number
  paiements?: number; paiements_deja_presents?: number
  avertissements: string[]
}
// ------------------------------------------------------------ Relances groupées
export type CanalRelance = 'SMS' | 'EMAIL'
export interface ReminderRequest { family_ids: string[]; canaux: CanalRelance[]; modele: string; sujet: string }
export interface ReminderResult { family_id: string; canal: CanalRelance; ok: boolean; destinataire: string | null; erreur?: string }
export interface ReminderHistory { family_id: string; canal: CanalRelance; statut: 'ENVOYE' | 'ECHEC'; envoye_le: string }

// ------------------------------------------------------------ Paiement en ligne (HelloAsso)
export interface OnlinePayment {
  id: string; family_id: string; montant_cents: number; statut: 'EN_ATTENTE' | 'EN_COURS' | 'PAYE' | 'ECHEC'; cree_le: string; payment_id: string | null
  nb_echeances: number; echeances: { date: string; montant_cents: number }[]
}
// ---------- Suivi de l'élève (migration 28) ----------
/** Trimestres du bulletin : T1 = sept.–déc., T2 = janv.–mars, T3 = avr.–juin. */
/** Période d'un bulletin / d'un relevé : année, semestre, trimestre ou mois (M01…M12). */
export type Periode = 'ANNEE' | 'S1' | 'S2' | 'T1' | 'T2' | 'T3' | `M${'01' | '02' | '03' | '04' | '05' | '06' | '07' | '08' | '09' | '10' | '11' | '12'}`
export type CategorieIncident = 'COMPORTEMENT' | 'TRAVAIL' | 'RETARD_ABSENCE' | 'MATERIEL' | 'AUTRE'
export interface Incident {
  id: string
  student_id: string
  class_id: string | null
  date_incident: string
  categorie: CategorieIncident
  description: string
  suite: string | null
  saisi_par: string | null
  saisi_nom: string | null
  cree_le: string
}
export type IncidentInput = Pick<Incident, 'student_id' | 'class_id' | 'date_incident' | 'categorie' | 'description' | 'suite'>
/** Élève à qui il manque une information (date de naissance, fille/garçon, famille, téléphone). */
export interface InfoManquante {
  student_id: string
  prenom: string
  nom: string
  class_id: string
  classe: string
  date_naissance: string | null
  genre: 'F' | 'M' | null
  sans_famille: boolean
  sans_telephone: boolean
  family: FamilyContact | null
}
export interface Bulletin {
  student_id: string
  class_id: string
  periode: Periode
  /** { matière: appréciation } */
  appreciations: Record<string, string>
  appreciation_generale: string | null
  maj_le?: string
}
/** Enfant saisi avec la fiche famille (création). */
export interface EnfantFiche { prenom: string; nom: string; date_naissance: string | null; genre: 'F' | 'M' | null; class_id: string | null; infos_importantes: string | null }

// ---------- Accueil / do'as et effectifs (migration 30) ----------
export type RolePermanence = 'ACCUEIL' | 'DOUA'
/** jour : 3 = mercredi, 6 = samedi (les jours de vacances suivent le samedi) */
export interface EdtLigne { prof_id: string; jour: 3 | 6; creneau: Creneau; class_id: string | null }
export interface Permanence { date_seance: string; creneau: Creneau; role: RolePermanence; prof_id: string | null; prof: string | null; manuel: boolean }
export interface CompteurPermanence { prof_id: string; prof: string; accueils: number; douas: number; faits: number }
export interface AbsenceProf { id: string; prof_id: string; date_absence: string; creneau: Creneau; motif: string | null; remplacante_id: string | null }
export type AbsenceInput = Omit<AbsenceProf, 'id'> & { id?: string }
export interface ContactProf { id: string; prenom: string | null; nom: string; telephone: string | null; email_contact: string | null; statut_prof: StatutProf; actif: boolean }

// ---------- Réinscriptions / nouvelles inscriptions (migration 43) ----------
export type StatutInscription = 'EN_ATTENTE' | 'LISTE_ATTENTE' | 'VALIDEE' | 'REFUSEE' | 'NON_REINSCRIT'
export interface CampagneInscription { annee_cible: string; ouverte: boolean; date_limite: string | null; basculee_le: string | null }
export interface DemandeInscription {
  id: string; annee_cible: string; type: 'REINSCRIPTION' | 'NOUVELLE'; source: 'APPLI' | 'HELLOASSO'; statut: StatutInscription
  family_id: string | null; famille: string | null; code_famille: string | null; student_id: string | null; eleve: string
  date_naissance: string | null; classe_actuelle: string | null; class_id: string | null; classe_affectee: string | null
  motif_attente: string | null; montant_impaye: number | null; commentaire: string | null
  famille_proposee: Record<string, string> | null; demande_par: string | null; cree_le: string; maj_le: string
}
export interface FamillePourInscription { id: string; nom_famille: string; code_famille: string | null; enfants: { id: string; prenom: string; nom: string }[] }
export interface NoticeStatut { version_en_vigueur: string; a_jour: boolean; version: string | null; sante_ok: boolean | null; mode: 'APPLI' | 'PAPIER' | 'HELLOASSO' | null; cree_le: string | null; par: string | null }
