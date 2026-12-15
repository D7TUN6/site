import { Show } from 'solid-js'
import { Alert, Button, Field, Input } from '@/components/ui'
import { useAuthForm } from '@/features/account/useAuthForm'
import type { UiCopy } from '@/lib/uiText'
import type { Lang } from '@/types/content'
import type { AuthState } from '@/types/auth'

export function AuthForm(props: {
  lang: Lang
  copy: UiCopy
  navigate: (href: string, event?: MouseEvent) => void
  setSession: (state: AuthState | ((prev: AuthState) => AuthState)) => void
  setIsAdmin: (value: boolean | ((prev: boolean) => boolean)) => void
}) {
  const auth = useAuthForm({
    lang: () => props.lang,
    setSession: (...args) => props.setSession(...args),
    setIsAdmin: (...args) => props.setIsAdmin(...args),
    navigate: (...args) => props.navigate(...args),
  })

  return (
    <section class="auth" aria-label={props.lang === 'ru' ? 'Вход или регистрация' : 'Sign in or register'}>
      <div class="auth-tabs" role="tablist">
        <Button
          variant={auth.mode() === 'login' ? 'primary' : 'secondary'}
          role="tab"
          aria-selected={auth.mode() === 'login'}
          onClick={() => auth.setMode('login')}
        >
          {props.copy.login}
        </Button>
        <Button
          variant={auth.mode() === 'register' ? 'primary' : 'secondary'}
          role="tab"
          aria-selected={auth.mode() === 'register'}
          onClick={() => auth.setMode('register')}
        >
          {props.copy.register}
        </Button>
      </div>
      <div class="auth-form">
        <Field label="email">
          <Input type="email" value={auth.email()} onInput={(event) => auth.setEmail(event.currentTarget.value)} />
        </Field>
        <Field label="password">
          <Input
            type="password"
            value={auth.password()}
            onInput={(event) => auth.setPassword(event.currentTarget.value)}
          />
        </Field>
        <div class="auth-actions">
          <Button loading={auth.status() === 'loading'} onClick={() => void auth.submit()}>
            {auth.mode() === 'login' ? props.copy.authLogin : props.copy.authRegister}
          </Button>
        </div>
        <Show when={auth.status() === 'error'}>
          <Alert tone="error">{auth.message()}</Alert>
        </Show>
        <Show when={auth.status() === 'success' && auth.message()}>
          <Alert tone="success">{auth.message()}</Alert>
        </Show>
      </div>
    </section>
  )
}
