import { createEffect, createMemo, createSignal } from 'solid-js'
import { getAdminMe } from '@/lib/api/admin'
import { getSession } from '@/lib/api/auth'
import { getMyOrders, type OrderSummary } from '@/lib/api/orders'
import type { AuthState } from '@/types/auth'

export function useSession() {
  const [session, setSession] = createSignal<AuthState>({ authenticated: false, user: null })
  const [isAdmin, setIsAdmin] = createSignal(false)
  const [adminProfileEmail, setAdminProfileEmail] = createSignal('')
  const [adminSections, setAdminSections] = createSignal<string[]>([])
  const [orders, setOrders] = createSignal<OrderSummary[]>([])

  createEffect(() => {
    void getSession()
      .then(setSession)
      .catch(() => setSession({ authenticated: false, user: null }))
  })

  createEffect(() => {
    void getAdminMe()
      .then((payload) => {
        setIsAdmin(Boolean(payload.isAdmin))
        setAdminProfileEmail(payload.email || '')
        setAdminSections(Array.isArray(payload.sections) ? payload.sections : [])
      })
      .catch(() => {
        setIsAdmin(false)
        setAdminProfileEmail('')
        setAdminSections([])
      })
  })

  createEffect(() => {
    if (!session().authenticated) {
      setOrders([])
      return
    }
    void getMyOrders()
      .then((result) => setOrders(result.orders || []))
      .catch(() => setOrders([]))
  })

  // Section grants arrive on the user session; full admins hold every section.
  const sections = createMemo<string[]>(() => {
    if (isAdmin()) return ['analogue', 'exethyl']
    const fromMe = adminSections()
    if (fromMe.length > 0) return fromMe
    return session().user?.sections ?? []
  })

  async function refreshOrders() {
    if (!session().authenticated) {
      setOrders([])
      return
    }
    try {
      const result = await getMyOrders()
      setOrders(result.orders || [])
    } catch {
      setOrders([])
    }
  }

  return {
    session,
    setSession,
    isAdmin,
    setIsAdmin,
    adminProfileEmail,
    setAdminProfileEmail,
    adminSections,
    setAdminSections,
    orders,
    setOrders,
    refreshOrders,
    sections,
  }
}
