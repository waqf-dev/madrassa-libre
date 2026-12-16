import { useEffect, type CSSProperties, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSWRConfig } from 'swr'
import { t } from '../../lib/i18n'
import { useSession } from '../../lib/hooks/session'
import { installBackButton } from '../../lib/native/backButton'
import { activerPush } from '../../lib/native/push'
import { flush } from '../../lib/offline/rollCallQueue'
import { useToast } from '../ui/Toast'
import { BottomNav } from './BottomNav'
import { ImpersonationBanner } from './ImpersonationBanner'
import { SideNav } from './SideNav'

export function AppShell({ children }: { children: ReactNode }) {
  const me = useSession()
  const navigate = useNavigate()
  const toast = useToast()
  const { mutate } = useSWRConfig()

  // Bouton retour Android : bottom sheet → page précédente → quitter
  useEffect(() => {
    installBackButton(() => {
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
      if (idx > 0) { navigate(-1); return true }
      return false
    })
  }, [navigate])

  // Notifications push (Android) : enregistrement de l'appareil, ouverture de l'écran visé au toucher
  useEffect(() => { void activerPush((lien) => navigate(lien)) }, [navigate])

  // Rejoue les appels faits hors ligne dès le retour du réseau
  useEffect(() => {
    const sync = () => void flush(() => {
      toast.show(t('teacher.saved'))
      void mutate((k) => Array.isArray(k) && (k[0] === 'attendance' || k[0] === 'teacher-classes'))
    })
    sync()
    window.addEventListener('online', sync)
    return () => window.removeEventListener('online', sync)
  }, [toast, mutate])

  const style = { '--top-inset': me.impersonating ? 'calc(2.75rem + env(safe-area-inset-top))' : '0px' } as CSSProperties

  return (
    <div style={style} className="min-h-dvh">
      {me.impersonating && <ImpersonationBanner />}
      <SideNav />
      <main className="pb-[calc(6rem+env(safe-area-inset-bottom))] lg:ps-64 lg:pb-8">{children}</main>
      <BottomNav />
    </div>
  )
}
