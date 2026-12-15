import { Show, splitProps, type JSX } from 'solid-js'

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost'
export type ButtonSize = 'sm' | 'md' | 'lg'

export type ButtonProps = JSX.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
  block?: boolean
  loading?: boolean
}

const variantClass: Record<ButtonVariant, string> = {
  primary: '',
  secondary: 'ui-btn--secondary',
  danger: 'ui-btn--danger',
  ghost: 'ui-btn--ghost',
}

const sizeClass: Record<ButtonSize, string> = {
  sm: 'ui-btn--sm',
  md: '',
  lg: 'ui-btn--lg',
}

export function Button(props: ButtonProps) {
  const [local, rest] = splitProps(props, ['variant', 'size', 'block', 'loading', 'class', 'children', 'disabled'])

  return (
    <button
      {...rest}
      type={rest.type ?? 'button'}
      classList={{
        'ui-btn': true,
        [variantClass[local.variant ?? 'primary']]: Boolean(variantClass[local.variant ?? 'primary']),
        [sizeClass[local.size ?? 'md']]: Boolean(sizeClass[local.size ?? 'md']),
        'ui-btn--block': local.block,
        'ui-btn--loading': local.loading,
        [local.class ?? '']: Boolean(local.class),
      }}
      disabled={local.disabled || local.loading}
      aria-busy={local.loading ? 'true' : undefined}
    >
      <Show when={local.loading}>
        <span class="ui-spinner" aria-hidden="true" />
      </Show>
      {local.children}
    </button>
  )
}
