import { useEffect, useState, type FormEvent } from 'react'
import {
  Bot,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  KeyRound,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react'
import {
  askRecallQuestion,
  deleteQaSession,
  fetchMessagesAround,
  fetchQaSession,
  fetchQaSessions,
  type CitationRef,
  type ContextMessage,
  type QaMessageItem,
  type QaSessionSummary,
} from '../lib/api'

interface AskRecallPanelProps {
  selectedChatId: number | null
}

type ProviderOption = 'auto' | 'gemini' | 'openai' | 'ollama' | 'extractive'

export function AskRecallPanel({ selectedChatId }: AskRecallPanelProps) {
  const [sessions, setSessions] = useState<QaSessionSummary[]>([])
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null)
  const [messages, setMessages] = useState<QaMessageItem[]>([])
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastMeta, setLastMeta] = useState<{
    provider: string
    latencyMs: number
    warning?: string
  } | null>(null)
  const [expandedRefs, setExpandedRefs] = useState<Set<number>>(new Set())

  const [showLlmSettings, setShowLlmSettings] = useState(false)
  const [provider, setProvider] = useState<ProviderOption>('auto')
  const [apiKey, setApiKey] = useState('')

  const [activeCitation, setActiveCitation] = useState<CitationRef | null>(null)
  const [citationContext, setCitationContext] = useState<ContextMessage[]>([])
  const [loadingContext, setLoadingContext] = useState(false)

  async function refreshSessions() {
    try {
      const list = await fetchQaSessions()
      setSessions(list)
    } catch {
      // ignore initial empty load errors
    }
  }

  useEffect(() => {
    void refreshSessions()
  }, [])

  async function handleSelectSession(id: number) {
    setError(null)
    try {
      const data = await fetchQaSession(id)
      setActiveSessionId(id)
      setMessages(data.messages)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load session')
    }
  }

  async function handleDeleteSession(id: number) {
    try {
      await deleteQaSession(id)
      if (activeSessionId === id) {
        setActiveSessionId(null)
        setMessages([])
      }
      await refreshSessions()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete session')
    }
  }

  async function handleAsk(e: FormEvent) {
    e.preventDefault()
    const trimmed = question.trim()
    if (!trimmed || asking) return

    setAsking(true)
    setError(null)

    const optimisticUser: QaMessageItem = {
      id: Date.now(),
      session_id: activeSessionId ?? 0,
      role: 'user',
      content: trimmed,
      sources: [],
      created_at: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, optimisticUser])
    setQuestion('')

    try {
      const res = await askRecallQuestion({
        question: trimmed,
        sessionId: activeSessionId,
        chatId: selectedChatId,
        topK: 10,
        provider,
        apiKey: apiKey.trim() || undefined,
      })

      setActiveSessionId(res.sessionId)
      setLastMeta({
        provider: res.providerUsed,
        latencyMs: res.latencyMs,
        warning: res.warning,
      })

      const assistantMsg: QaMessageItem = {
        id: Date.now() + 1,
        session_id: res.sessionId,
        role: 'assistant',
        content: res.answer,
        sources: res.citations,
        created_at: new Date().toISOString(),
      }
      setMessages((prev) => [...prev, assistantMsg])
      await refreshSessions()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to answer question')
    } finally {
      setAsking(false)
    }
  }

  async function handleOpenCitation(cit: CitationRef) {
    setActiveCitation(cit)
    setLoadingContext(true)
    try {
      const msgs = await fetchMessagesAround(cit.chatId, cit.seqIndex, 8)
      setCitationContext(msgs)
    } catch {
      setCitationContext([])
    } finally {
      setLoadingContext(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-sm font-semibold text-white">Ask Recall (RAG)</h2>
              <p className="text-[11px] text-zinc-400">
                Grounded answers with clickable citations to original WhatsApp messages
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveSessionId(null)
                setMessages([])
                setLastMeta(null)
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-700"
            >
              <Plus className="h-3.5 w-3.5" />
              New Chat
            </button>

            <button
              type="button"
              onClick={() => setShowLlmSettings((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                apiKey
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-zinc-700 bg-zinc-800 text-zinc-300'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              LLM: {provider}
            </button>
          </div>
        </div>

        {showLlmSettings && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-3 text-xs">
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as ProviderOption)}
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-200"
            >
              <option value="auto">Auto (Key or Extractive)</option>
              <option value="gemini">Google Gemini</option>
              <option value="openai">OpenAI</option>
              <option value="ollama">Ollama (Local)</option>
              <option value="extractive">Grounded Extractive (No LLM)</option>
            </select>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Optional API key (Gemini / OpenAI)"
              className="w-64 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-zinc-200 placeholder-zinc-600 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        )}

        {sessions.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-zinc-800 pt-3">
            {sessions.slice(0, 6).map((s) => (
              <div
                key={s.id}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] ${
                  activeSessionId === s.id
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void handleSelectSession(s.id)}
                  className="max-w-[160px] truncate text-left"
                >
                  {s.title}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteSession(s.id)}
                  className="text-zinc-500 hover:text-rose-400"
                  title="Delete session"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Conversation Messages */}
      <div className="min-h-[340px] space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
        {messages.length === 0 ? (
          <div className="flex h-[280px] flex-col items-center justify-center text-center">
            <Bot className="mb-3 h-10 w-10 text-zinc-600" />
            <h3 className="text-sm font-semibold text-zinc-200">
              Ask anything about your conversations
            </h3>
            <p className="mt-1 max-w-md text-xs text-zinc-400">
              Try: “Where did we plan to meet?”, “What GitHub repo was shared for Docker?”, or ask follow-ups like “Who suggested it?”.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-2xl p-4 ${
                msg.role === 'user'
                  ? 'ml-auto max-w-[85%] border border-emerald-500/30 bg-emerald-500/10 text-zinc-100'
                  : 'mr-auto max-w-[95%] border border-zinc-800 bg-zinc-950/80 text-zinc-200'
              }`}
            >
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                {msg.role === 'user' ? 'You' : 'Recall'}
              </div>
              <div className="whitespace-pre-wrap text-sm leading-relaxed">
                {msg.content}
              </div>

              {msg.role === 'assistant' && msg.sources && msg.sources.length > 0 && (
                <div className="mt-3 border-t border-zinc-800/80 pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedRefs((prev) => {
                        const next = new Set(prev)
                        if (next.has(msg.id)) next.delete(msg.id)
                        else next.add(msg.id)
                        return next
                      })
                    }
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-400 hover:text-cyan-300 transition"
                  >
                    {expandedRefs.has(msg.id) ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    References ({msg.sources.length})
                  </button>

                  {expandedRefs.has(msg.id) && (
                    <div className="mt-2 space-y-1.5">
                      {msg.sources.map((cit) => (
                        <button
                          key={`${cit.sourceId}-${cit.messageId}`}
                          type="button"
                          onClick={() => void handleOpenCitation(cit)}
                          className="flex w-full items-start justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-left text-xs transition hover:border-cyan-500/40 hover:bg-cyan-500/5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 text-[11px]">
                              <span className="font-mono font-bold text-cyan-400">
                                [{cit.sourceId}]
                              </span>
                              <span className="font-semibold text-zinc-200">{cit.sender}</span>
                              <span className="text-zinc-500">· {cit.chatName}</span>
                            </div>
                            <div className="mt-0.5 truncate text-zinc-400">{cit.content}</div>
                          </div>
                          <span className="shrink-0 text-[10px] text-zinc-500">
                            {new Date(cit.timestamp).toLocaleDateString()}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Input Bar */}
      <form onSubmit={handleAsk} className="flex gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask Recall a question (or follow-up)..."
          className="flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={asking || !question.trim()}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          {asking ? 'Thinking...' : 'Ask'}
        </button>
      </form>

      {lastMeta && (
        <div className="space-y-1 text-right text-[11px] text-zinc-500">
          <div>
            Provider: <span className="text-zinc-300">{lastMeta.provider}</span> ·{' '}
            {lastMeta.latencyMs}ms
          </div>
          {lastMeta.warning && (
            <div className="text-left rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-amber-200">
              {lastMeta.warning}
            </div>
          )}
        </div>
      )}

      {/* Citation Context Modal */}
      {activeCitation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-950 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-cyan-400" />
                <div>
                  <div className="text-sm font-semibold text-white">
                    {activeCitation.chatName} · Source [{activeCitation.sourceId}]
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    {new Date(activeCitation.timestamp).toLocaleString()}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveCitation(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[68vh] space-y-2 overflow-y-auto p-5">
              {loadingContext ? (
                <div className="text-xs text-zinc-400">Loading original conversation...</div>
              ) : (
                citationContext.map((m) => {
                  const isTarget = m.id === activeCitation.messageId
                  return (
                    <div
                      key={m.id}
                      className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                        isTarget
                          ? 'border-cyan-400/60 bg-cyan-500/15 text-white ring-1 ring-cyan-400/40'
                          : 'border-zinc-800/80 bg-zinc-900/50 text-zinc-400'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between text-[11px]">
                        <span className={isTarget ? 'font-bold text-cyan-300' : 'font-semibold text-zinc-300'}>
                          {m.sender || 'System'}
                        </span>
                        <span className="text-zinc-500">
                          {new Date(m.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="whitespace-pre-wrap leading-relaxed">{m.message_text}</div>
                      {m.urls && m.urls.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {m.urls.map((u) => (
                            <a
                              key={u}
                              href={u}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
                            >
                              <ExternalLink className="h-3 w-3" />
                              {u}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
