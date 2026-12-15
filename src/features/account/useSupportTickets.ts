import { createSignal, type Accessor } from 'solid-js'
import { createSupportTicket, getMySupportTickets, SUPPORT_CATEGORIES, type SupportTicket } from '@/lib/api/support'
import { toErrorMessage, type AsyncStatus } from '@/lib/async-state'

export function useSupportTickets(isAuthenticated: Accessor<boolean>) {
  const [tickets, setTickets] = createSignal<SupportTicket[]>([])
  const [subject, setSubject] = createSignal('')
  const [message, setMessage] = createSignal('')
  const [category, setCategory] = createSignal<string>(SUPPORT_CATEGORIES[0] ?? 'technical')
  const [status, setStatus] = createSignal<AsyncStatus>('idle')
  const [statusMessage, setStatusMessage] = createSignal('')
  const [open, setOpen] = createSignal(false)

  async function loadTickets() {
    if (!isAuthenticated()) return
    try {
      const data = await getMySupportTickets()
      setTickets(data.tickets)
    } catch {}
  }

  async function submit() {
    setStatus('loading')
    setStatusMessage('')
    try {
      await createSupportTicket({
        subject: subject().trim(),
        message: message().trim(),
        category: category(),
      })
      setSubject('')
      setMessage('')
      setCategory(SUPPORT_CATEGORIES[0] ?? 'technical')
      setOpen(false)
      setStatus('success')
      await loadTickets()
    } catch (error) {
      setStatus('error')
      setStatusMessage(toErrorMessage(error, 'Failed to submit ticket'))
    }
  }

  return {
    tickets,
    subject,
    setSubject,
    message,
    setMessage,
    category,
    setCategory,
    status,
    statusMessage,
    open,
    setOpen,
    loadTickets,
    submit,
  }
}
