import { BookOpenText, ChevronLeft, CloudOff, LogOut, MoreHorizontal, RefreshCw } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { t } from '../../lib/i18n'
import { libelleRole } from '../../lib/roles'
import { ADMIN_EXTRA, ADMIN_MANAGEMENT } from './nav'
import { useSession } from '../../lib/hooks/session'
import { useOnline, useRollCallQueue } from '../../lib/offline/rollCallQueue'
import { AppAndroid } from '../ui/AppAndroid'
import { Avatar, Badge } from '../ui/Badge'
import { BottomSheet } from '../ui/BottomSheet'
import { Button } from '../ui/Button'
import { ModeCompte } from './ModeCompte'
import { RoleSwitcher } from './RoleSwitcher'

function useScrolled(threshold = 28) {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [threshold])
  return scrolled
}

function SyncStatus() {
  const online = useOnline()
  const queue = useRollCallQueue()
  if (!online) return <Badge tone="warning"><CloudOff aria-hidden size={12} />Hors ligne</Badge>
  if (queue.length) return <Badge tone="warning"><RefreshCw aria-hidden size={12} />{t('common.unsynced')}</Badge>
  return null
}

/**
 * Barre du haut : grand titre qui se réduit au défilement (style natif),
 * retour optionnel, état de synchronisation, avatar → profil / compte.
 */
export function TopBar({ title, titleClass = '', subtitle, back, actions }: {
  title: string
  titleClass?: string            // ex. couleur fille / garçon quand le titre est le prénom d'un enfant
  subtitle?: ReactNode
  back?: string | true
  actions?: ReactNode
}) {
  const me = useSession()
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const scrolled = useScrolled()
  const [compte, setCompte] = useState(false)

  return (
    <>
      <header className={`sticky z-30 flex min-h-14 items-center gap-1.5 px-3 transition-[background-color,box-shadow] duration-200 ${
          me.impersonating ? '' : 'pt-safe'} ${scrolled ? 'bg-surface/95 shadow-sm backdrop-blur' : 'bg-transparent'}`}
        style={{ top: 'var(--top-inset)' }}>
        {back && (
          <button onClick={() => (back === true ? navigate(-1) : navigate(back))} aria-label={t('common.back')}
            className="pressable bouton-rond grid h-11 w-11 shrink-0 place-items-center rounded-full text-primary">
            <ChevronLeft aria-hidden size={26} className="rtl:rotate-180" />
          </button>
        )}
        <div aria-hidden={!scrolled}
          className={`min-w-0 flex-1 truncate px-2 text-base font-semibold transition-opacity duration-200 ${scrolled ? 'opacity-100' : 'opacity-0'} ${titleClass}`}>
          {title}
        </div>
        <SyncStatus />
        {actions}
        <Link to="/plus" aria-label="Plus : don, à propos, crédits" title="Plus"
          className="pressable grid h-11 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink">
          <MoreHorizontal aria-hidden size={20} />
        </Link>
        <Link to="/reglement" aria-label={t('reglement.title')} title={t('reglement.title')}
          className="pressable bouton-rond grid h-10 w-10 shrink-0 place-items-center rounded-full text-primary">
          <BookOpenText aria-hidden size={19} />
        </Link>
        {me.role === 'famille' ? (
          <Link to="/profile" aria-label={t('nav.profile')} className="pressable grid h-11 w-11 shrink-0 place-items-center lg:hidden">
            <Avatar prenom={me.prenom} nom={me.nom} size={34} />
          </Link>
        ) : (
          <button onClick={() => setCompte(true)} aria-label={t('nav.profile')} className="pressable grid h-11 w-11 shrink-0 place-items-center lg:hidden">
            <Avatar prenom={me.prenom} nom={me.nom} size={34} />
          </button>
        )}
      </header>

      <div className="px-4 pt-1 pb-4 lg:px-8 lg:pt-6">
        <ModeCompte />
        <h1 className={`titre-page break-words font-bold tracking-tight ${titleClass}`}>{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-muted">{subtitle}</div>}
      </div>

      <BottomSheet open={compte} onOpenChange={setCompte} title={`${me.prenom ?? ''} ${me.nom}`} description={libelleRole(me)}>
        <div className="space-y-4">
          {me.real_role === 'admin' && !me.impersonating && (
            <nav aria-label="Tous les écrans" className="space-y-2">
              <p className="text-sm font-semibold">Tous les écrans</p>
              <div className="grid grid-cols-2 gap-2">
                {[...ADMIN_MANAGEMENT, ...ADMIN_EXTRA].map((i) => (
                  <Link key={i.to} to={i.to} onClick={() => setCompte(false)}
                    className="pressable flex min-h-12 items-center gap-2 rounded-xl bg-surface-2 px-3 text-sm font-medium hover:bg-primary-soft">
                    <i.icon aria-hidden size={18} className="shrink-0 text-primary" />{t(i.label)}
                  </Link>
                ))}
              </div>
            </nav>
          )}
          <RoleSwitcher />
          <AppAndroid className="" />
          <Button variant="secondary" block onClick={() => void signOut()}><LogOut aria-hidden size={18} />{t('common.signOut')}</Button>
        </div>
      </BottomSheet>
    </>
  )
}
