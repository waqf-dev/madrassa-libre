import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'

const base = 'pressable block rounded-[1.25rem] bg-surface p-4 text-start shadow-doux ring-1 ring-line hover:ring-primary/30'

export function PressableCard({ to, onClick, children, className = '', label, style }: {
  to?: string
  style?: CSSProperties
  onClick?: () => void
  children: ReactNode
  className?: string
  label?: string
}) {
  if (to) return <Link to={to} aria-label={label} style={style} className={`${base} ${className}`}>{children}</Link>
  return <button type="button" onClick={onClick} aria-label={label} style={style} className={`${base} w-full ${className}`}>{children}</button>
}

export function Card({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <section className={`rounded-[1.25rem] bg-surface p-4 shadow-doux ring-1 ring-line ${className}`} style={style}>{children}</section>
}
