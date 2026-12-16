import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  Bot,
  Cpu,
  Database,
  Link,
  Link2,
  MessageSquareText,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { AskRecallPanel } from './components/AskRecallPanel'
import { ConnectionsPanel } from './components/ConnectionsPanel'
import { SearchResultCard } from './components/SearchResultCard'
import {
  deleteChat,
  fetchChats,
  fetchEmbeddingStatus,
  importWhatsAppFile,
  searchMessages,
  triggerGenerateEmbeddings,
  type ChatSummary,
  type EmbeddingStatus,
  type SearchHit,
  type SearchMode,
} from './lib/api'

const SAMPLE_WHATSAPP_CHAT = `14/12/26, 6:28 pm - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.
14/12/26, 6:30 pm - Aarav: Hey team, anyone have a solid resource for learning Docker from scratch?
14/12/26, 6:31 pm - Maya: Yeah! I used this official guide last month and also saved a GitHub repo.
14/12/26, 6:32 pm - Maya: https://github.com/docker/getting-started
Includes hands-on labs for containers, volumes, and compose.
14/12/26, 6:34 pm - Aarav: Looks super clean, thanks! Also check the PostgreSQL pgvector repo: https://github.com/pgvector/pgvector
14/12/26, 6:36 pm - Rohan: <Media omitted>`

export default function App() {
  const [activeTab, setActiveTab] = useState<'ask' | 'search' | 'connections'>('ask')
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [selectedChatId, setSelectedChatId] = useState<number | null>(null)

  const [chatName, setChatName] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [pastedText, setPastedText] = useState('')
  const [dateOrder, setDateOrder] = useState<'auto' | 'DMY' | 'MDY'>('auto')
  const [importing, setImporting] = useState(false)
  const [importNotice, setImportNotice] = useState<string | null>(null)

  const [query, setQuery] = useState('')
  const [searchMode, setSearchMode] = useState<SearchMode>('hybrid')
  const [senderFilter, setSenderFilter] = useState('')
  const [linksOnly, setLinksOnly] = useState(false)
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<SearchHit[] | null>(null)
  const [activeSearchMode, setActiveSearchMode] = useState<SearchMode>('hybrid')
  const [searchFallback, setSearchFallback] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [embeddingStatus, setEmbeddingStatus] = useState<EmbeddingStatus | null>(null)
  const [generatingEmbeddings, setGeneratingEmbeddings] = useState(false)

  async function loadChats() {
    try {
      const [list, emb] = await Promise.all([
        fetchChats(),
        fetchEmbeddingStatus(selectedChatId),
      ])
      setChats(list)
      setEmbeddingStatus(emb)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load chats')
    }
  }

  useEffect(() => {
    void loadChats()
  }, [selectedChatId])

  function handleFilePick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null
    setSelectedFile(file)
    if (file && !chatName.trim()) {
      setChatName(file.name.replace(/\.txt$/i, '').replace(/^WhatsApp Chat with /i, ''))
    }
  }

  async function handleImport(e: FormEvent) {
    e.preventDefault()
    if (!selectedFile && !pastedText.trim()) {
      setError('Select a WhatsApp .txt file or paste chat text first.')
      return
    }
    setImporting(true)
    setError(null)
    setImportNotice(null)
    try {
      const data = await importWhatsAppFile({
        file: selectedFile || undefined,
        content: selectedFile ? undefined : pastedText,
        chatName: chatName.trim() || 'Imported WhatsApp Chat',
        dateOrder,
      })
      setImportNotice(
        `Imported "${data.chat.chat_name}": ${data.stats.total} messages (${data.stats.urlsCount} links, ${data.stats.media} media, ${data.stats.system} system).`,
      )
      setSelectedFile(null)
      setPastedText('')
      setChatName('')
      setSelectedChatId(Number(data.chat.id))
      await loadChats()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import chat')
    } finally {
      setImporting(false)
    }
  }

  async function handleLoadDemo() {
    setChatName('Engineering Study Group')
    setPastedText(SAMPLE_WHATSAPP_CHAT)
    setSelectedFile(null)
  }

  async function handleSearch(e: FormEvent) {
    e.preventDefault()
    if (!query.trim() && !linksOnly && !senderFilter.trim()) return
    setSearching(true)
    setError(null)
    setSearchFallback(null)
    try {
      const data = await searchMessages({
        q: query,
        chatId: selectedChatId,
        sender: senderFilter,
        hasLinks: linksOnly,
        contextWindow: 2,
        mode: searchMode,
      })
      setResults(data.results)
      setActiveSearchMode(data.mode)
      setSearchFallback(data.fallbackReason ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed')
    } finally {
      setSearching(false)
    }
  }

  async function handleDeleteChat(id: number) {
    try {
      await deleteChat(id)
      if (selectedChatId === id) setSelectedChatId(null)
      await loadChats()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  async function handleGenerateEmbeddings() {
    setGeneratingEmbeddings(true)
    setError(null)
    try {
      const res = await triggerGenerateEmbeddings({ chatId: selectedChatId })
      setImportNotice(
        `Embeddings ${res.status}: ${res.insertedOrUpdated} generated (${res.pendingRemaining} pending).`,
      )
      await loadChats()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Embedding generation failed')
    } finally {
      setGeneratingEmbeddings(false)
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white">
                Recall <span className="font-normal text-zinc-400">· Phase 1 (M1–M7 + M12)</span>
              </h1>
              <p className="text-xs text-zinc-500">
                WhatsApp Export &amp; Live Sync · Hybrid Search (RRF) · Grounded RAG Q&amp;A
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex rounded-xl border border-zinc-800 bg-zinc-900 p-1 text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('ask')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                  activeTab === 'ask'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Bot className="h-3.5 w-3.5" />
                Ask Recall
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('search')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                  activeTab === 'search'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Search className="h-3.5 w-3.5" />
                Search
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('connections')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                  activeTab === 'connections'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Link className="h-3.5 w-3.5" />
                Connections
              </button>
            </div>
            <span className="rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs text-zinc-400">
              {chats.length} imported chat{chats.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-5 py-6 lg:grid-cols-12">
        {/* Left column: Import & Imported Chats */}
        <div className="space-y-5 lg:col-span-4">
          <form
            onSubmit={handleImport}
            className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Import WhatsApp Export (.txt)</h2>
              <button
                type="button"
                onClick={handleLoadDemo}
                className="text-xs font-medium text-emerald-400 hover:underline"
              >
                Load sample
              </button>
            </div>

            <input
              type="text"
              value={chatName}
              onChange={(e) => setChatName(e.target.value)}
              placeholder="Chat name (e.g. Study Group)"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-emerald-500 focus:outline-none"
            />

            <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-zinc-700 bg-zinc-950/60 p-4 text-center hover:border-emerald-500/50">
              <Upload className="h-5 w-5 text-zinc-400" />
              <span className="text-xs text-zinc-300">
                {selectedFile ? selectedFile.name : 'Choose exported WhatsApp .txt file'}
              </span>
              <input type="file" accept=".txt" onChange={handleFilePick} className="hidden" />
            </label>

            {!selectedFile && (
              <textarea
                rows={5}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Or paste raw WhatsApp export lines here..."
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs text-zinc-200 placeholder-zinc-600 focus:border-emerald-500 focus:outline-none"
              />
            )}

            <div className="flex items-center justify-between gap-3">
              <label className="text-xs text-zinc-400">
                Date order:
                <select
                  value={dateOrder}
                  onChange={(e) => setDateOrder(e.target.value as 'auto' | 'DMY' | 'MDY')}
                  className="ml-2 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-200"
                >
                  <option value="auto">Auto-detect</option>
                  <option value="DMY">DD/MM/YY</option>
                  <option value="MDY">MM/DD/YY</option>
                </select>
              </label>

              <button
                type="submit"
                disabled={importing}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {importing ? 'Importing...' : 'Import Chat'}
              </button>
            </div>

            {importNotice && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                {importNotice}
              </div>
            )}
          </form>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Imported Chats</h2>
              {selectedChatId !== null && (
                <button
                  type="button"
                  onClick={() => setSelectedChatId(null)}
                  className="text-xs text-zinc-400 hover:text-white"
                >
                  Search all
                </button>
              )}
            </div>

            {chats.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No conversations imported yet. Upload a `.txt` file or click “Load sample”.
              </p>
            ) : (
              <div className="space-y-2">
                {chats.map((chat) => {
                  const active = selectedChatId === Number(chat.id)
                  return (
                    <div
                      key={chat.id}
                      onClick={() =>
                        setSelectedChatId(active ? null : Number(chat.id))
                      }
                      className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 transition ${
                        active
                          ? 'border-emerald-500/50 bg-emerald-500/10'
                          : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
                      }`}
                    >
                      <div>
                        <div className="text-sm font-medium text-white">{chat.chat_name}</div>
                        <div className="mt-0.5 text-[11px] text-zinc-400">
                          {chat.message_count} msgs · {chat.participant_count} people · {chat.link_count} links
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleDeleteChat(Number(chat.id))
                        }}
                        className="rounded p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                        title="Delete chat"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-cyan-400" />
                <h2 className="text-sm font-semibold text-white">Embeddings (M5)</h2>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  embeddingStatus?.mlService.online
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                }`}
              >
                {embeddingStatus?.mlService.online ? 'ML Online' : 'ML Offline'}
              </span>
            </div>

            {embeddingStatus && (
              <div className="space-y-1.5 text-xs text-zinc-400">
                <div className="flex justify-between">
                  <span>Model</span>
                  <span className="font-mono text-zinc-200">{embeddingStatus.modelName}</span>
                </div>
                <div className="flex justify-between">
                  <span>Embedded / Eligible</span>
                  <span className="font-semibold text-zinc-200">
                    {embeddingStatus.embeddedMessages} / {embeddingStatus.eligibleMessages}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Pending</span>
                  <span className="font-semibold text-cyan-300">
                    {embeddingStatus.pendingMessages}
                  </span>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={generatingEmbeddings || !embeddingStatus?.mlService.online}
              onClick={handleGenerateEmbeddings}
              className="w-full rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-500/25 disabled:opacity-40"
            >
              {generatingEmbeddings ? 'Generating...' : 'Generate Pending Embeddings'}
            </button>
          </div>
        </div>

        {/* Right column: Ask Recall (M7), Connections (M12), or Hybrid Search (M6) */}
        <div className="space-y-5 lg:col-span-8">
          {activeTab === 'ask' ? (
            <AskRecallPanel selectedChatId={selectedChatId} />
          ) : activeTab === 'connections' ? (
            <ConnectionsPanel onSynced={loadChats} />
          ) : (
            <>
          <form
            onSubmit={handleSearch}
            className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-3"
          >
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-zinc-500" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder='Search messages (e.g. "Docker", "github.com", "pgvector")...'
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2 pl-10 pr-3 text-sm text-white placeholder-zinc-600 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="rounded-xl bg-emerald-500 px-5 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {searching ? 'Searching...' : 'Search'}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400">
              <div className="flex flex-wrap items-center gap-4">
                <input
                  type="text"
                  value={senderFilter}
                  onChange={(e) => setSenderFilter(e.target.value)}
                  placeholder="Filter by sender..."
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-600 focus:border-emerald-500 focus:outline-none"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={linksOnly}
                    onChange={(e) => setLinksOnly(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <Link2 className="h-3.5 w-3.5 text-cyan-400" />
                  Only messages with links
                </label>
                {selectedChatId && (
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                    Filtered to selected chat
                  </span>
                )}
              </div>

              <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                {(['hybrid', 'semantic', 'keyword'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSearchMode(m)}
                    className={`rounded-md px-2.5 py-1 font-medium capitalize transition ${
                      searchMode === m
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {m === 'hybrid' ? 'Hybrid (RRF)' : m}
                  </button>
                ))}
              </div>
            </div>
          </form>

          {searchFallback && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              {searchFallback}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              {error}
            </div>
          )}

          {results === null ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-8 text-center">
              <MessageSquareText className="mb-3 h-10 w-10 text-zinc-600" />
              <h3 className="text-base font-semibold text-zinc-200">
                Search your imported WhatsApp history
              </h3>
              <p className="mt-1 max-w-md text-xs text-zinc-400">
                Import a `.txt` chat (or load the sample on the left), then search for keywords, URLs, or senders to retrieve exact messages with surrounding context.
              </p>
            </div>
          ) : results.length === 0 ? (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-8 text-center text-sm text-zinc-400">
              No messages matched your search query.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="text-xs text-zinc-400">
                Found <strong className="text-white">{results.length}</strong> matching message
                {results.length === 1 ? '' : 's'} via{' '}
                <strong className="capitalize text-emerald-300">{activeSearchMode}</strong> search
                (showing ±2 nearby messages for context):
              </div>
              {results.map((hit) => (
                <SearchResultCard key={hit.id} hit={hit} query={query} />
              ))}
            </div>
          )}
            </>
          )}
        </div>
      </main>
    </div>
  )
}
