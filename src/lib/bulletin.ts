import type { Groupe } from './types'
import { normaliser } from './search'

/**
 * Lignes du bulletin, d'après les modèles papier (petits / grands).
 * Une note est rangée sur une ligne si sa matière correspond au libellé ou à l'un des alias (sans accents ni casse).
 * Les autres matières sont ajoutées sous ces lignes, telles qu'elles ont été saisies.
 */
export interface LigneModele { cle: string; ar: string; fr: string; alias: string[] }

export function lignesModele(groupe: Groupe | null | undefined): LigneModele[] {
  const petits = groupe === 'PETITS'
  return [
    { cle: 'lecture', ar: petits ? 'تلاوة القرآن' : 'حروف الهجاء', fr: 'Lecture', alias: ['lecture', 'tilawa', 'tilawah', 'lecture coran'] },
    { cle: 'sourates', ar: petits ? 'حفظ السور' : 'سور', fr: 'Sourates', alias: ['sourates', 'sourate', 'memorisation coran', 'memorisation', 'hifdh', 'coran'] },
    { cle: 'dictee', ar: 'إملاء', fr: 'Dictée', alias: ['dictee', 'imla'] },
    { cle: 'ecriture', ar: 'كتابة', fr: 'Écriture', alias: ['ecriture', 'kitaba'] },
    ...(petits
      ? [
          { cle: 'kalimaat', ar: 'كلمات', fr: 'Kalimaat', alias: ['kalimaat', 'kalimat', 'kalimah', 'vocabulaire'] },
          { cle: 'doua', ar: 'دعوات', fr: 'Doua', alias: ['doua', "dou'a", 'douas', 'invocations'] },
        ]
      : [
          { cle: 'doua', ar: 'دعاء', fr: 'Doua', alias: ['doua', "dou'a", 'douas', 'invocations'] },
          { cle: 'kalimaat', ar: 'كلمات', fr: 'Kalimah', alias: ['kalimaat', 'kalimat', 'kalimah', 'vocabulaire'] },
        ]),
    { cle: 'croyances', ar: 'عقائد', fr: 'Croyances', alias: ['croyances', 'aqida', 'aqidah', 'aqa\'id'] },
    // Sans la formule ﷺ en logo (retirée du modèle « petits » le 14/12/2026 ; absente du modèle « grands »)
    { cle: 'sira', ar: 'سيرة النبي', fr: 'Vie du Prophète', alias: ['vie du prophete', 'sira', 'sirah', 'sira nabawiya'] },
    { cle: 'participation', ar: 'إشتراك في الفصل', fr: 'Participation en classe et comportement', alias: ['participation', 'comportement', 'participation et comportement', 'participation en classe et comportement', 'vie de classe', 'vie scolaire'] },
  ]
}


/** Clé de la ligne du modèle correspondant à une matière saisie, ou null. */
export function ligneDeMatiere(matiere: string, lignes: LigneModele[]): string | null {
  const m = normaliser(matiere).replace(/\s+/g, ' ').trim()
  return lignes.find((l) => normaliser(l.fr) === m || l.alias.some((a) => normaliser(a) === m))?.cle ?? null
}

/** Bulletin sur 10 pour les petits, sur 20 pour les grands (et les classes sans groupe). */
export const echelleBulletin = (groupe: Groupe | null | undefined) => (groupe === 'PETITS' ? 10 : 20)

/** Années hégiriennes couvertes par l'année scolaire « 2026-2027 » (1er sept. → 30 juin) : « 1448 - 1449 ». */
export function anneesHegire(annee: string): string | null {
  const [a1, a2] = annee.split('-').map(Number)
  if (!a1 || !a2) return null
  try {
    const f = new Intl.DateTimeFormat('fr-FR-u-ca-islamic-umalqura', { year: 'numeric' })
    const an = (d: Date) => (f.formatToParts(d).find((p) => p.type === 'year')?.value ?? '').replace(/\D/g, '')
    const h1 = an(new Date(a1, 8, 1)), h2 = an(new Date(a2, 5, 30))
    if (!h1 || !h2) return null
    return h1 === h2 ? h1 : `${h1} - ${h2}`
  } catch { return null }
}
