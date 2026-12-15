import { Show, splitProps, type JSX } from 'solid-js'

export type FieldProps = {
  label?: string
  for?: string
  hint?: string
  error?: string
  full?: boolean
  children: JSX.Element
}

export function Field(props: FieldProps) {
  return (
    <div classList={{ 'ui-field': true, 'ui-field--full': props.full }}>
      <Show when={props.label}>
        <label class="ui-label" for={props.for}>
          {props.label}
        </label>
      </Show>
      {props.children}
      <Show when={props.hint}>
        <p class="ui-message">{props.hint}</p>
      </Show>
      <Show when={props.error}>
        <p class="ui-message ui-message--error">{props.error}</p>
      </Show>
    </div>
  )
}

export function Input(props: JSX.InputHTMLAttributes<HTMLInputElement>) {
  const [local, rest] = splitProps(props, ['class'])
  return <input {...rest} classList={{ 'ui-input': true, [local.class ?? '']: Boolean(local.class) }} />
}

export function Textarea(props: JSX.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const [local, rest] = splitProps(props, ['class'])
  return <textarea {...rest} classList={{ 'ui-textarea': true, [local.class ?? '']: Boolean(local.class) }} />
}
