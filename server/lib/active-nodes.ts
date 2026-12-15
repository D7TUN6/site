// Sliding-window count of active visitor nodes. Every request touches the
// tracking identity (e.g. "<ip>::<user-agent>") with the current timestamp;
// entries older than the window are pruned. Counting ordinary page viewers
// keeps `GET /api/home/system`'s `activeNodes` alive even when no SSE client
// is connected.

const ACTIVE_WINDOW_MS = 60_000
const seen = new Map<string, number>()
let seq = 0

function nowMs(): number {
  return Date.now()
}

function prune(): void {
  const cutoff = nowMs() - ACTIVE_WINDOW_MS
  for (const [key, t] of seen) {
    if (t < cutoff) seen.delete(key)
  }
}

/** Touch an identity and return a release fn (used by long-lived SSE streams). */
export function trackActiveNode(ident?: string): () => void {
  const key = ident ?? `anon:${nowMs()}:${++seq}`
  seen.set(key, nowMs())
  prune()
  let released = false
  return () => {
    if (released) return
    released = true
    seen.delete(key)
  }
}

export function getActiveNodes(): number {
  prune()
  return seen.size
}

export function resetActiveNodesForTests(): void {
  seen.clear()
}

export const activeNodesWindowMs = ACTIVE_WINDOW_MS
