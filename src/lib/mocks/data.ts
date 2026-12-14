/* Données FICTIVES de démonstration — uniquement chargées si VITE_USE_MOCKS=true. */
import { addDays, format, subDays } from 'date-fns'
import type {
  AttendanceRecord, Classe, Family, Grade, Payment, PendingChange, ProfileRow, StatutPresence, Student,
} from '../types'

// Générateur pseudo-aléatoire déterministe (même démo à chaque lancement)
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}
const rand = rng(42)
const iso = (d: Date) => format(d, 'yyyy-MM-dd')
let seq = 0
const uid = (p: string) => `${p}-${(++seq).toString().padStart(4, '0')}`

export const ANNEE = '2026-2027'
export const ETABLISSEMENT = 'Madrassa An-Nour (démo)'

export const profiles: ProfileRow[] = [
  { id: 'u-admin', nom: 'Directeur', prenom: 'Admin', role: 'admin', email: 'admin@demo.fr', telephone: null, famille: null, family_id: null, actif: true },
  { id: 'u-sec', nom: 'Secrétariat', prenom: 'Samia', role: 'secretariat', email: 'secretariat@demo.fr', telephone: null, famille: null, family_id: null, actif: true },
  { id: 'u-prof1', nom: 'Benyahia', prenom: 'Youssef', role: 'professeur', email: 'y.benyahia@demo.fr', telephone: '06 10 00 00 01', famille: null, family_id: null, actif: true, direction: 'DIRECTEUR' },
  { id: 'u-prof2', nom: 'Toumi', prenom: 'Khadija', role: 'professeur', email: 'k.toumi@demo.fr', telephone: '06 10 00 00 02', famille: null, family_id: null, actif: true, direction: null },
  { id: 'u-prof3', nom: 'Haddad', prenom: 'Amina', role: 'professeur', email: 'a.haddad@demo.fr', telephone: '06 10 00 00 03', famille: null, family_id: null, actif: true, direction: null },
]

const FAMILLES: [string, string, string, 'PERE' | 'MERE', string | null, number][] = [
  ['BENALI', 'Karim', '06 11 22 33 44', 'PERE', 'Samia', 3],
  ['HADDAD', 'Samira', '06 22 33 44 55', 'MERE', null, 1],
  ['MOUSSA', 'Ibrahim', '07 33 44 55 66', 'PERE', 'Fatou', 2],
  ['EL AMRANI', 'Rachid', '06 44 55 66 77', 'PERE', 'Leila', 2],
  ['DIALLO', 'Aminata', '07 55 66 77 88', 'MERE', null, 1],
  ['CHERIF', 'Mehdi', '06 66 77 88 99', 'PERE', 'Nora', 2],
  ['OUALI', 'Hanane', '06 77 88 99 00', 'MERE', 'Said', 1],
  ['KACI', 'Yacine', '07 88 99 00 11', 'PERE', null, 2],
  ['BOUZID', 'Farid', '06 12 21 34 43', 'PERE', 'Karima', 3],
  ['TRAORE', 'Mariam', '07 23 32 45 54', 'MERE', null, 2],
  ['LAHLOU', 'Nabil', '06 34 43 56 65', 'PERE', 'Salma', 2],
  ['SAIDI', 'Amina', '06 45 54 67 76', 'MERE', 'Omar', 3],
  ['NACERI', 'Hakim', '07 56 65 78 87', 'PERE', null, 1],
  ['BELKACEM', 'Sofia', '06 67 76 89 98', 'MERE', 'Reda', 2],
]
const PRENOMS_F = ['Yasmine', 'Maryam', 'Aïcha', 'Inès', 'Sara', 'Lina', 'Hafsa', 'Nour', 'Safiya']
const PRENOMS_M = ['Adam', 'Ilyes', 'Souleymane', 'Yanis', 'Bilal', 'Hamza', 'Zakaria', 'Imran', 'Ayoub']

export const families: Family[] = []
export const students: Student[] = []
FAMILLES.forEach(([nom, prenom, tel, lien, prenom2, nbEnfants], i) => {
  const id = `f-${i + 1}`
  families.push({
    id, code_famille: `F${String(i + 1).padStart(3, '0')}`, nom_famille: nom, adresse_postale: `${10 + i} rue des Oliviers`, email_principal: i % 3 === 1 ? null : `${nom.toLowerCase().replace(' ', '')}@exemple.fr`,
    resp1_nom: nom, resp1_prenom: prenom, resp1_lien: lien, resp1_tel: tel,
    resp2_nom: prenom2 ? nom : null, resp2_prenom: prenom2, resp2_lien: prenom2 ? (lien === 'PERE' ? 'MERE' : 'PERE') : null,
    resp2_tel: prenom2 ? `07 0${i} 12 34 56` : null,
  })
  profiles.push({ id: `u-fam-${i + 1}`, nom, prenom, role: 'famille', email: `famille${i + 1}@demo.fr`, telephone: tel, famille: nom, family_id: id, actif: true })
  for (let k = 0; k < nbEnfants; k++) {
    const fille = rand() > 0.5
    const liste = fille ? PRENOMS_F : PRENOMS_M
    students.push({
      id: uid('s'), family_id: id, nom, prenom: liste[(i * 3 + k) % liste.length]!,
      date_naissance: `${2013 + k * 2 + (i % 2)}-0${1 + (i % 9)}-1${k}`, genre: fille ? 'F' : 'M', statut: 'ACTIF',
    })
  }
})

// Cas réels : parents aux noms différents, enfants portant l'un ou l'autre nom ; foyer homonyme d'un autre
const CAS_PARTICULIERS = [
  { code: 'F015', foyer: 'BENALI / DIALLO', r1: ['Karim', 'BENALI', 'PERE', '06 15 15 15 15'], r2: ['Awa', 'DIALLO', 'MERE', '07 15 15 15 15'],
    enfants: [['Inès', 'BENALI', 'F', '2015-04-02'], ['Moussa', 'DIALLO', 'M', '2017-09-21']] },
  { code: 'F016', foyer: 'BENALI', r1: ['Mourad', 'BENALI', 'PERE', '06 16 16 16 16'], r2: null,
    enfants: [['Anaïs', 'BENALI', 'F', '2016-01-30']] },
  // Famille dont l'unique enfant n'est jamais venu (radié) → alerte « famille sans enfant »
  { code: 'F017', foyer: 'KONATE', r1: ['Issa', 'KONATE', 'PERE', '06 17 17 17 17'], r2: null, enfants: [] },
  // Fiche sans aucun numéro de téléphone → « ! » pour les professeurs
  { code: 'F018', foyer: 'NDIAYE', r1: ['Moussa', 'NDIAYE', 'PERE', null], r2: null, enfants: [['Awa', 'NDIAYE', 'F', '2016-05-03']] },
] as const
CAS_PARTICULIERS.forEach((c, k) => {
  const id = `f-${FAMILLES.length + k + 1}`
  families.push({
    id, code_famille: c.code, nom_famille: c.foyer, adresse_postale: null, email_principal: null,
    resp1_prenom: c.r1[0], resp1_nom: c.r1[1], resp1_lien: c.r1[2], resp1_tel: c.r1[3],
    resp2_prenom: c.r2?.[0] ?? null, resp2_nom: c.r2?.[1] ?? null, resp2_lien: c.r2?.[2] ?? null, resp2_tel: c.r2?.[3] ?? null,
  })
  profiles.push({ id: `u-fam-${FAMILLES.length + k + 1}`, nom: c.r1[1], prenom: c.r1[0], role: 'famille', email: `${c.code.toLowerCase()}@madrassa.invalid`,
    telephone: c.r1[3], famille: c.foyer, family_id: id, actif: true })
  for (const [prenom, nom, genre, dn] of c.enfants) {
    students.push({ id: uid('s'), family_id: id, nom, prenom, date_naissance: dn, genre, statut: 'ACTIF' })
  }
})

// Information importante signalée par les parents (visible des professeurs)
students[1]!.infos_importantes = 'Allergie aux arachides : pas de gâteaux apportés par les autres enfants.'

// Élève ajouté par un professeur sans coordonnées des parents → alerte « sans fiche famille »
students.push({ id: uid('s'), family_id: null, nom: 'TRAORE', prenom: 'Fanta', date_naissance: '2017-06-12', genre: 'F', statut: 'ACTIF',
  infos_famille: 'Signalé par le professeur : maman prénommée Mariam · arrivée en cours d’année' })

export const classes: Classe[] = [
  { id: 'c-1', nom_classe: 'Débutant 1', annee_scolaire: ANNEE, teacher_id: 'u-prof1', creneau_defaut: 'Samedi 9h–12h', jour_semaine: 6, heure_debut: '09:00:00', heure_fin: '12:00:00', groupe: 'PETITS' },
  { id: 'c-2', nom_classe: 'Coran Niveau 3', annee_scolaire: ANNEE, teacher_id: 'u-prof2', creneau_defaut: 'Dimanche 9h–12h', jour_semaine: 0, heure_debut: '09:00:00', heure_fin: '12:00:00', groupe: 'GRANDS' },
  { id: 'c-3', nom_classe: 'Langue arabe 2', annee_scolaire: ANNEE, teacher_id: 'u-prof1', creneau_defaut: 'Mercredi 14h–16h', jour_semaine: 3, heure_debut: '14:00:00', heure_fin: '16:00:00' },
]
export const classStudents: { class_id: string; student_id: string }[] = students.map((s, i) => ({
  class_id: (['c-1', 'c-2', 'c-3'] as const)[i % 3]!, student_id: s.id,
}))

// Présences : 8 dernières semaines, à chaque jour de cours (sauf aujourd'hui → « Appel à faire »)
export const attendance: AttendanceRecord[] = []
const today = new Date()
for (const c of classes) {
  for (let d = subDays(today, 56); d < today; d = addDays(d, 1)) {
    if (d.getDay() !== c.jour_semaine || iso(d) === iso(today)) continue
    for (const cs of classStudents.filter((x) => x.class_id === c.id)) {
      const r = rand()
      const statut: StatutPresence = r < 0.82 ? 'PRESENT' : r < 0.9 ? 'RETARD' : r < 0.95 ? 'ABSENT_JUSTIFIE' : 'ABSENT_NON_JUSTIFIE'
      attendance.push({ student_id: cs.student_id, class_id: c.id, date_seance: iso(d), creneau: 'MATIN', saisi_par: c.teacher_id, statut, remarque: null,
        minutes_retard: statut === 'RETARD' ? [5, 10, 15][Math.floor(rand() * 3)]! : null })
    }
  }
}

const MATIERES: Record<string, string> = { 'c-1': 'Lecture', 'c-2': 'Mémorisation Coran', 'c-3': 'Langue arabe' }
export const grades: Grade[] = []
for (const c of classes) {
  ;[['Contrôle 1', 21], ['Récitation', 7]].forEach(([intitule, joursAvant]) => {
    for (const cs of classStudents.filter((x) => x.class_id === c.id)) {
      grades.push({
        id: uid('g'), student_id: cs.student_id, class_id: c.id, date: iso(subDays(today, joursAvant as number)),
        matiere: MATIERES[c.id]!, intitule: intitule as string, note: Math.round((9 + rand() * 11) * 2) / 2,
        bareme: 20, coefficient: intitule === 'Récitation' ? 2 : 1, type_eval: intitule === 'Récitation' ? 'EXAMEN' : 'CONTROLE', palier: null, cree_par: c.teacher_id ?? null,
        appreciation: rand() > 0.6 ? 'Bon travail, continue ainsi.' : null,
      })
    }
  })
}

// Barème forfaitaire par famille (le dernier palier vaut « N et plus »), en centimes
export const bareme: { nb_enfants: number; montant_cents: number }[] = [
  { nb_enfants: 1, montant_cents: 17000 }, { nb_enfants: 2, montant_cents: 34000 },
  { nb_enfants: 3, montant_cents: 51000 }, { nb_enfants: 4, montant_cents: 66000 },
]
/** Même règle que recalculer_cotisation() en SQL : nombre d'enfants ACTIFS → palier. */
export function montantDu(familyId: string): number {
  const n = students.filter((s) => s.family_id === familyId && s.statut === 'ACTIF').length
  if (n === 0) return 0
  return [...bareme].reverse().find((b) => b.nb_enfants <= n)?.montant_cents ?? 0
}

let recu = 0
export const payments: Payment[] = []
// Virement permanent de démo : 55 € le 5 de chaque mois depuis la rentrée
export const virements: import('../types').VirementPermanent[] = [
  { id: 'v-1', family_id: 'f-2', montant_cents: 5500, jour: 5, date_debut: '2026-09-01', date_fin: null, titulaire: 'M. ou Mme', note: null, actif: true },
]
export const demandesAcces: import('../types').DemandeAcces[] = [
  { id: 'da-1', nom: 'BENALI', prenom: 'Samia', lien: 'MERE', nb_enfants: 3, email: 'samia.benali@exemple.fr', telephone: '0700123456',
    message: 'Je n’ai jamais reçu mes identifiants.', statut: 'NOUVELLE', family_id: null, cree_le: new Date().toISOString() },
]
export const aliases: Record<string, string> = {}
export const vacances: import('../types').PeriodeVacances[] = []
export const paiementsLibres: import('../types').PaiementLibre[] = [
  { id: 'pl-1', order_id: 1001, montant_cents: 17000, date_paiement: new Date().toISOString(), payeur: 'Karim BENALI', email: 'benali@exemple.fr',
    details: 'Nom de l’enfant : Yasmine', family_suggeree: 'f-1' },
]
export const virementsRecus: { virement_id: string; echeance: string; statut: 'RECU' | 'NON_RECU' }[] = []
families.forEach((f, i) => {
  if (!montantDu(f.id)) return   // famille sans enfant actif : rien à payer
  const versements = i % 4 === 0 ? 3 : i % 4 === 1 ? 0 : 1
  for (let k = 0; k < versements; k++) {
    const montant = i % 4 === 0 ? Math.round(montantDu(f.id) / 3) : 15000
    payments.push({
      id: uid('p'), family_id: f.id, annee_scolaire: ANNEE, date_paiement: subDays(today, 38 - k * 18).toISOString(),
      montant_cents: montant, mode_paiement: (['ESPECES', 'CHEQUE', 'CB', 'VIREMENT'] as const)[k % 4]!, numero_cheque: null,
      encaisse_par_nom: 'Samia Secrétariat', reference_recu: `R2026-${String(++recu).padStart(5, '0')}`,
      commentaire: null, annule: false, annule_motif: null,
    })
  }
})
// Démo : deux paiements en ligne arrivés automatiquement, en attente de validation par le secrétariat
families.filter((f, i) => montantDu(f.id) && i % 4 === 2).slice(0, 2).forEach((f, k) => {
  payments.push({
    id: uid('p'), family_id: f.id, annee_scolaire: ANNEE, date_paiement: subDays(today, k).toISOString(), montant_cents: 5000,
    mode_paiement: k === 0 ? 'PAYPAL' : 'HELLOASSO', numero_cheque: null, encaisse_par_nom: k === 0 ? 'PayPal (paiement en ligne)' : 'HelloAsso (paiement en ligne)',
    reference_recu: `R2026-${String(++recu).padStart(5, '0')}`, commentaire: k === 0 ? 'Commande PayPal n° 5O190127TN364715T' : 'Commande HelloAsso n° 41872',
    annule: false, annule_motif: null, a_valider: true,
  })
})
export const nextReceipt = () => `R2026-${String(++recu).padStart(5, '0')}`

const auteur = (id: string) => {
  const p = profiles.find((x) => x.id === id)!
  return { nom: p.nom, prenom: p.prenom }
}
export const pendingChanges: PendingChange[] = [
  {
    id: uid('pc'), table_cible: 'family', record_id: 'f-2', action: 'MODIFICATION',
    donnees_proposees: { resp1_tel: '06 99 88 77 66', email_principal: 'samira.haddad@exemple.fr' },
    donnees_avant: { nom_famille: 'HADDAD', resp1_tel: '06 22 33 44 55', email_principal: null },
    commentaire_auteur: null, auteur_id: 'u-fam-2', role_auteur: 'famille', statut: 'EN_ATTENTE',
    date_demande: subDays(today, 1).toISOString(), date_decision: null, motif_rejet: null, auteur: auteur('u-fam-2'),
  },
  {
    id: uid('pc'), table_cible: 'class_student', record_id: students[0]!.id, action: 'TRANSFERT_CLASSE',
    donnees_proposees: { class_id: classStudents[0]!.class_id, to_class_id: classStudents[0]!.class_id === 'c-2' ? 'c-1' : 'c-2' },
    donnees_avant: { eleve: `${students[0]!.prenom} ${students[0]!.nom}`, family_id: students[0]!.family_id },
    commentaire_auteur: 'Niveau avancé, récite déjà 5 hizb.', auteur_id: 'u-prof1', role_auteur: 'professeur', statut: 'EN_ATTENTE',
    date_demande: subDays(today, 2).toISOString(), date_decision: null, motif_rejet: null, auteur: auteur('u-prof1'),
  },
  {
    id: uid('pc'), table_cible: 'student', record_id: null, action: 'CREATION',
    donnees_proposees: { class_id: 'c-1', prenom: 'Lina', nom: 'MOUSSA', date_naissance: '2019-05-04', genre: 'F',
      famille: { nom_famille: 'MOUSSA', resp1_prenom: 'Ibrahim', resp1_lien: 'PERE', resp1_tel: '07 33 44 55 66' } },
    donnees_avant: null, commentaire_auteur: 'Petite sœur de Maryam, présente à l’essai samedi.', auteur_id: 'u-prof1',
    role_auteur: 'professeur', statut: 'EN_ATTENTE', date_demande: subDays(today, 3).toISOString(),
    date_decision: null, motif_rejet: null, auteur: auteur('u-prof1'),
  },
]
export const newId = uid
