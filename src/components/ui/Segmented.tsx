/** Sélecteur segmenté (filtres, onglets) : radiogroup accessible au clavier. */
export function Segmented<T extends string>({ value, onChange, options, label, className = '' }: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string; count?: number }[]
  label: string
  className?: string
}) {
  // Pleine largeur (sans largeur minimale imposée) : les choix se partagent la place
  // au lieu de défiler hors de l'écran : s'ils ne tiennent pas sur une ligne, ils passent sur deux (petits téléphones, grand texte).
  const partage = /(^|\s)w-full(\s|$)/.test(className) && !/min-w-/.test(className)
  return (
    <div role="radiogroup" aria-label={label} className={`inline-flex gap-1 rounded-[1.4rem] bg-surface-2 p-1 ${partage ? 'flex-wrap' : 'overflow-x-auto'} ${className}`}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={`pressable min-h-9 rounded-[1.1rem] px-3.5 text-sm font-medium ${partage ? 'flex-auto whitespace-nowrap px-3' : 'shrink-0'} transition-colors duration-150 ${
            value === o.value ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'}`}>
          {o.label}{o.count !== undefined && <span className="ms-1.5 tabular-nums opacity-70">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}
