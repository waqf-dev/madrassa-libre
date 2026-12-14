import { Segmented } from '../ui/Segmented'
import { MOIS_SCOLAIRES, periodeCourante, typePeriode, type TypePeriode } from '../../lib/hooks/vieEleve'
import type { Periode } from '../../lib/types'

const TYPES: { value: TypePeriode; label: string }[] = [
  { value: 'ANNEE', label: 'Annuel' }, { value: 'SEMESTRE', label: 'Semestriel' },
  { value: 'TRIMESTRE', label: 'Trimestriel' }, { value: 'MOIS', label: 'Mensuel' },
]
const SOUS: Record<Exclude<TypePeriode, 'ANNEE'>, { value: Periode; label: string }[]> = {
  SEMESTRE: [{ value: 'S1', label: '1er semestre' }, { value: 'S2', label: '2e semestre' }],
  TRIMESTRE: [{ value: 'T1', label: '1er trim.' }, { value: 'T2', label: '2e trim.' }, { value: 'T3', label: '3e trim.' }],
  MOIS: MOIS_SCOLAIRES.map((m, i) => ({ value: m, label: ['sept.', 'oct.', 'nov.', 'déc.', 'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin'][i]! })),
}

/** Choix de la période : annuel, semestriel, trimestriel ou mensuel, puis le semestre / trimestre / mois. */
export function ChoixPeriode({ value, onChange }: { value: Periode; onChange: (p: Periode) => void }) {
  const type = typePeriode(value)
  return (
    <div className="space-y-2">
      <Segmented label="Type de période" value={type} options={TYPES} className="w-full"
        onChange={(t) => onChange(periodeCourante(t))} />
      {type !== 'ANNEE' && <Segmented label="Période" value={value} options={SOUS[type]} className="w-full" onChange={onChange} />}
    </div>
  )
}
