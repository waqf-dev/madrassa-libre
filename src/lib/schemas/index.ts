import { z } from 'zod'
import { parseAmountToCents } from '../format'

const tel = z.string().trim().regex(/^\+?[\d\s.-]{9,20}$/, 'Numéro de téléphone invalide')
const optionalTel = z.union([z.literal(''), tel])
const lien = z.enum(['PERE', 'MERE', 'TUTEUR', 'AUTRE'])
export const LIEN_REQUIS = 'Précisez le lien : père, mère, tuteur ou autre'
/** Un responsable renseigné (prénom, nom ou téléphone) doit toujours avoir son lien avec l'enfant. */
const lienSiRenseigne = (champs: string[], champLien: string) => (v: Record<string, string>, ctx: z.RefinementCtx) => {
  if (champs.some((c) => v[c]?.trim()) && !v[champLien]) ctx.addIssue({ code: 'custom', path: [champLien], message: LIEN_REQUIS })
}

export const paymentSchema = z.object({
  family_id: z.string(),   // vide = élève sans fiche famille (à compléter)
  montant: z.string().refine((v) => parseAmountToCents(v) > 0, 'Montant invalide'),
  date: z.string().min(10, 'Date requise'),
  mode_paiement: z.enum(['ESPECES', 'CHEQUE', 'VIREMENT', 'VIREMENT_MENSUEL', 'CB']),
  encaisse_par_nom: z.string().trim().min(2, 'Indiquez qui a encaissé'),
  reference: z.string().trim().max(40),
  note: z.string().trim().max(200),
})
export type PaymentForm = z.infer<typeof paymentSchema>

export const contactSchema = z.object({
  resp1_lien: lien,
  resp1_tel: tel,
  email_principal: z.union([z.literal(''), z.email('E-mail invalide')]),
  adresse_postale: z.string().trim().max(200),
  resp2_lien: z.union([z.literal(''), lien]),
  resp2_prenom: z.string().trim().max(60),
  resp2_nom: z.string().trim().max(60),
  resp2_tel: optionalTel,
}).superRefine(lienSiRenseigne(['resp2_prenom', 'resp2_nom', 'resp2_tel'], 'resp2_lien'))
export type ContactForm = z.infer<typeof contactSchema>

export const changeRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('remove'), motif: z.string().trim().min(3, 'Motif obligatoire') }),
  z.object({ kind: z.literal('move'), motif: z.string().trim().min(3, 'Motif obligatoire'), to_class_id: z.string().min(1, 'Choisissez une classe') }),
  z.object({
    kind: z.literal('add'), motif: z.string().trim().min(3, 'Motif obligatoire'),
    prenom: z.string().trim().min(1, 'Prénom requis'), nom: z.string().trim().min(1, 'Nom requis'),
    date_naissance: z.string(), genre: z.enum(['', 'F', 'M']),
    // Responsable FACULTATIF : le professeur ne le connaît pas toujours ; l'élève est alors créé « sans fiche famille »
    resp_prenom: z.string().trim(),
    resp_nom: z.string().trim(),
    resp_lien: z.enum(['', 'PERE', 'MERE', 'TUTEUR', 'AUTRE']), resp_tel: optionalTel,
  }).superRefine(lienSiRenseigne(['resp_prenom', 'resp_nom', 'resp_tel'], 'resp_lien')),
])
export type ChangeRequestForm = z.infer<typeof changeRequestSchema>

export const evaluationSchema = z.object({
  intitule: z.string().trim().min(2, 'Intitulé requis'),
  matiere: z.string().trim().min(2, 'Matière requise'),
  date: z.string().min(10),
  bareme: z.coerce.number<string>().positive('Barème > 0').max(100),
  coefficient: z.coerce.number<string>().positive('Coefficient > 0').max(10),
  type_eval: z.enum(['CONTROLE', 'EXAMEN', 'SIMPLE']).default('SIMPLE'),
})
export type EvaluationForm = z.infer<typeof evaluationSchema>

/** Note saisie : vide autorisé (élève non évalué), sinon 0 ≤ note ≤ barème. */
export const gradeValue = (bareme: number) =>
  z.string().trim().refine((v) => {
    if (v === '') return true
    const n = Number(v.replace(',', '.'))
    return Number.isFinite(n) && n >= 0 && n <= bareme
  })

// ------------------------------------------------------------ Administration

export const familySchema = z.object({
  code_famille: z.string().trim().toUpperCase().max(20),
  nom_famille: z.string().trim().min(1, 'Nom de famille requis'),
  resp1_prenom: z.string().trim().min(1, 'Prénom requis'),
  resp1_nom: z.string().trim(),
  resp1_lien: lien,
  resp1_tel: optionalTel,   // facultatif : la famille est alors signalée « ! » aux professeurs
  resp2_prenom: z.string().trim(),
  resp2_nom: z.string().trim(),
  resp2_lien: z.union([z.literal(''), lien]),
  resp2_tel: optionalTel,
  email_principal: z.union([z.literal(''), z.email('E-mail invalide')]),
  email_secondaire: z.union([z.literal(''), z.email('E-mail invalide')]),
  adresse_postale: z.string().trim().max(200),
  resp1_lien_precision: z.string().trim().max(40),
  resp2_lien_precision: z.string().trim().max(40),
  tel_domicile: optionalTel,
}).superRefine(lienSiRenseigne(['resp2_prenom', 'resp2_nom', 'resp2_tel'], 'resp2_lien'))
  .superRefine((v, ctx) => {
    for (const r of ['resp1', 'resp2'] as const) {
      if (v[`${r}_lien`] === 'AUTRE' && !v[`${r}_lien_precision`]) ctx.addIssue({ code: 'custom', path: [`${r}_lien_precision`], message: 'Précisez (frère, grand-mère…)' })
    }
  })
export type FamilyForm = z.infer<typeof familySchema>

export const studentSchema = z.object({
  prenom: z.string().trim().min(1, 'Prénom requis'),
  nom: z.string().trim().min(1, 'Nom requis'),
  family_id: z.string(),   // vide = élève sans fiche famille (à compléter)
  date_naissance: z.string(),
  genre: z.enum(['', 'F', 'M']),
  infos_importantes: z.string().max(500, '500 caractères au maximum'),
  actif: z.boolean(),
  class_ids: z.array(z.string()),
})
export type StudentForm = z.infer<typeof studentSchema>

export const classSchema = z.object({
  nom_classe: z.string().trim().min(2, 'Nom requis'),
  teacher_id: z.string(),
  jour_semaine: z.string(),
  heure_debut: z.string(),
  heure_fin: z.string(),
  groupe: z.enum(['', 'GRANDS', 'PETITS']),
}).refine((v) => !v.heure_debut || !v.heure_fin || v.heure_fin > v.heure_debut, { message: 'La fin doit suivre le début', path: ['heure_fin'] })
export type ClassForm = z.infer<typeof classSchema>

export const accountSchema = z.object({
  role: z.enum(['professeur', 'famille', 'secretariat', 'admin']),
  family_id: z.string(),
  prenom: z.string().trim(),
  nom: z.string().trim().min(1, 'Nom requis'),
  identifiant: z.string().trim().min(3, 'Identifiant requis').refine((v) => !v.includes('@') || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'E-mail invalide'),
  telephone: z.string().trim(),
  password: z.string().min(10, '10 caractères minimum'),
}).refine((v) => v.role !== 'famille' || v.family_id, { message: 'Choisissez la famille', path: ['family_id'] })
export type AccountForm = z.infer<typeof accountSchema>