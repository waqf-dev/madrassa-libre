import { NavLink } from 'react-router-dom'
import { t } from '../../lib/i18n'
import { useSession } from '../../lib/hooks/session'
import { haptic } from '../../lib/native/haptics'
import { navItems } from './nav'
import { PendingCount, SuiviCount } from './PendingCount'

export function BottomNav() {
  const me = useSession()
  return (
    <nav aria-label="Navigation principale"
      className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden">
      {/* Barre flottante en verre dépoli (fond presque opaque : contraste garanti, cf. prefers-reduced-transparency) */}
      <ul className="nav-verre @container mx-auto flex max-w-lg rounded-[1.6rem] p-1.5 ring-1 ring-line">
        {navItems(me).map((item) => (
          <li key={item.to} className="min-w-0 flex-1">
            <NavLink to={item.to} onClick={haptic.select}
              className={({ isActive }) => `pressable relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-[1.2rem] px-0.5 text-center text-[min(0.72rem,3.2cqi)] leading-tight font-medium transition-colors duration-200 ${
                isActive ? 'bg-primary-soft font-semibold text-primary' : 'text-muted'}`}>
              {({ isActive }) => (
                <>
                  <span className="relative grid h-7 w-10 place-items-center">
                    <item.icon aria-hidden size={22} strokeWidth={isActive ? 2.4 : 2} />
                    {item.badge === 'pending' && <PendingCount className="absolute -end-0.5 -top-1" />}
                    {item.badge === 'suivi' && <SuiviCount className="absolute -end-0.5 -top-1" />}
                  </span>
                  <span className="line-clamp-2 max-w-full overflow-hidden text-ellipsis">{t(item.label)}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
