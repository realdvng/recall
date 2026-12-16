import { Calendar, ExternalLink, MessageSquare, User } from 'lucide-react'
import type { SearchHit } from '../lib/api'

interface SearchResultCardProps {
  hit: SearchHit
  query: string
}

function formatDateTime(ts: string) {
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ts
  return d.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export function SearchResultCard({ hit, query }: SearchResultCardProps) {
  const simPct =
    typeof hit.semanticSimilarity === 'number'
      ? Math.round(hit.semanticSimilarity * 100)
      : null

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 transition hover:border-zinc-700">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5 text-xs text-zinc-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-300">
            <User className="h-3.5 w-3.5" />
            {hit.sender || 'System'}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md bg-zinc-800 px-2 py-0.5 text-zinc-200">
            <MessageSquare className="h-3 w-3 text-zinc-400" />
            {hit.chat_name}
          </span>
          {hit.matchedBy && (
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                hit.matchedBy === 'both'
                  ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                  : hit.matchedBy === 'semantic'
                    ? 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
              }`}
            >
              {hit.matchedBy === 'both'
                ? `Hybrid${simPct !== null ? ` · ${simPct}%` : ''}`
                : hit.matchedBy === 'semantic'
                  ? `Semantic${simPct !== null ? ` · ${simPct}%` : ''}`
                  : 'Keyword'}
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1.5 text-zinc-400">
          <Calendar className="h-3.5 w-3.5" />
          {formatDateTime(hit.timestamp)}
        </span>
      </div>

      <div className="space-y-2">
        {hit.contextBefore.map((ctx) => (
          <div
            key={ctx.id}
            className="rounded-lg border border-zinc-800/60 bg-zinc-950/40 px-3 py-1.5 text-xs text-zinc-500"
          >
            <span className="font-semibold text-zinc-400">{ctx.sender || 'System'}: </span>
            <span className="whitespace-pre-wrap">{ctx.message_text}</span>
          </div>
        ))}

        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-sm text-zinc-100">
          <div className="whitespace-pre-wrap leading-relaxed">
            <HighlightedText text={hit.message_text} query={query} />
          </div>

          {hit.urls.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {hit.urls.map((url) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20"
                >
                  <ExternalLink className="h-3 w-3" />
                  {url}
                </a>
              ))}
            </div>
          )}
        </div>

        {hit.contextAfter.map((ctx) => (
          <div
            key={ctx.id}
            className="rounded-lg border border-zinc-800/60 bg-zinc-950/40 px-3 py-1.5 text-xs text-zinc-500"
          >
            <span className="font-semibold text-zinc-400">{ctx.sender || 'System'}: </span>
            <span className="whitespace-pre-wrap">{ctx.message_text}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const terms = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))

  if (terms.length === 0) return <>{text}</>

  const regex = new RegExp(`(${terms.join('|')})`, 'gi')
  const parts = text.split(regex)

  return (
    <>
      {parts.map((part, idx) =>
        regex.test(part) ? (
          <mark
            key={idx}
            className="rounded bg-amber-400/30 px-0.5 text-amber-200"
          >
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        ),
      )}
    </>
  )
}
