import type { LucideIcon } from 'lucide-react'

type Tone = 'default' | 'success' | 'danger' | 'warning' | 'accent'
const TONES: Record<Tone, string> = {
  default: 'text-ink', success: 'text-success', danger: 'text-danger', warning: 'text-warning', accent: 'text-accent-ink',
}

export function StatTile({ label, value, hint, icon: Icon, tone = 'default', progression }: {
  label: string
  value: string
  hint?: string
  icon?: LucideIcon
  tone?: Tone
  /** Barre de progression (ex. réglé / total dû) avec son libellé */
  progression?: { part: number; libelle: string }
}) {
  return (
    <div className="@container min-w-0 rounded-[1.25rem] bg-surface p-4 shadow-doux ring-1 ring-line">
      <div className="flex items-center gap-2 text-xs font-medium text-muted">
        {Icon && <Icon aria-hidden size={14} />}{label}
      </div>
      {/* Taille du chiffre selon la largeur de la tuile : un montant ne déborde jamais, même en grand texte */}
      <div className={`mt-1 text-[min(1.5rem,20cqi)] leading-tight font-bold tabular-nums whitespace-nowrap ${TONES[tone]}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
      {progression && (
        <div className="mt-2">
          <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progression.part * 100)}
            className="h-2 overflow-hidden rounded-full bg-surface-2 ring-1 ring-line">
            <div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${Math.min(100, Math.max(0, progression.part * 100))}%` }} />
          </div>
          <div className="mt-1 text-xs text-muted">{progression.libelle}</div>
        </div>
      )}
    </div>
  )
}
