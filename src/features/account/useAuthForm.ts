import { createSignal, type Accessor } from 'solid-js'
import { adminLogin } from '@/lib/api/admin'
import { login, register } from '@/lib/api/auth'
import { toErrorMessage, type AsyncStatus } from '@/lib/async-state'
import type { AuthState } from '@/types/auth'
import type { Lang } from '@/types/content'

type AuthFormOptions = {
  lang: Accessor<Lang>
  setSession: (state: AuthState | ((prev: AuthState) => AuthState)) => void
  setIsAdmin: (value: boolean | ((prev: boolean) => boolean)) => void
  navigate: (href: string, event?: MouseEvent) => void
}

export function useAuthForm(options: AuthFormOptions) {
  const [email, setEmail] = createSignal('')
  const [password, setPassword] = createSignal('')
  const [mode, setMode] = createSignal<'login' | 'register'>('login')
  const [status, setStatus] = createSignal<AsyncStatus>('idle')
  const [message, setMessage] = createSignal('')

  async function submit() {
    setStatus('loading')
    setMessage('')
    const payload = { email: email().trim(), password: password() }
    try {
      const result = mode() === 'login' ? await login(payload) : await register(payload)
      options.setSession({ authenticated: Boolean(result?.user), user: result?.user ?? null })
      await adminLogin(payload)
        .then(() => options.setIsAdmin(true))
        .catch(() => options.setIsAdmin(false))
      setStatus('success')
    } catch (error) {
      if (mode() === 'login') {
        const adminResult = await adminLogin(payload).catch(() => null)
        if (adminResult?.ok) {
          options.setIsAdmin(true)
          setStatus('success')
          setMessage(
            options.lang() === ('ru' as string)
              ? 'Вход выполнен как админ. Перенаправляю в /admin.'
              : 'Logged in as admin. Redirecting to /admin.',
          )
          options.navigate(`/${options.lang()}/admin`)
          return
        }
      }
      setStatus('error')
      setMessage(toErrorMessage(error, 'Authentication failed'))
    }
  }

  return { email, setEmail, password, setPassword, mode, setMode, status, message, submit }
}
