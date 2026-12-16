import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Link,
  Loader2,
  QrCode,
  RefreshCw,
  Smartphone,
  Unplug,
} from 'lucide-react'
import {
  connectWhatsAppAccount,
  disconnectWhatsAppAccount,
  fetchWhatsAppChats,
  fetchWhatsAppStatus,
  saveWhatsAppBotSettings,
  syncSelectedWhatsAppChats,
  toggleWhatsAppChatLiveSync,
  type WhatsAppAccessibleChat,
  type WhatsAppConnectionSummary,
} from '../lib/api'

interface ConnectionsPanelProps {
  onSynced: () => Promise<void> | void
}

export function ConnectionsPanel({ onSynced }: ConnectionsPanelProps) {
  const [summary, setSummary] = useState<WhatsAppConnectionSummary | null>(null)
  const [chats, setChats] = useState<WhatsAppAccessibleChat[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [limitPerChat, setLimitPerChat] = useState(100)
  const [loadingChats, setLoadingChats] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [selfBotEnabled, setSelfBotEnabled] = useState(true)
  const [commandPrefix, setCommandPrefix] = useState('/recall')
  const [selfChatId, setSelfChatId] = useState('')
  const [includeSources, setIncludeSources] = useState(false)
  const [savingBot, setSavingBot] = useState(false)

  async function refreshStatus() {
    try {
      const data = await fetchWhatsAppStatus()
      setSummary(data)
      if (data.botSettings) {
        setSelfBotEnabled(data.botSettings.selfBotEnabled)
        setCommandPrefix(data.botSettings.commandPrefix)
        setSelfChatId(data.botSettings.selfChatId || '')
        setIncludeSources(data.botSettings.includeSourcesInReply)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load connection status')
    }
  }

  async function loadChats() {
    setLoadingChats(true)
    setError(null)
    try {
      const list = await fetchWhatsAppChats()
      setChats(list)
      setSelectedIds(
        new Set(list.filter((c) => c.syncEnabled).map((c) => c.externalChatId)),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load chats')
    } finally {
      setLoadingChats(false)
    }
  }

  useEffect(() => {
    void refreshStatus()
  }, [])

  // Poll while connecting or waiting for QR scan
  useEffect(() => {
    if (
      summary?.status === 'connecting' ||
      summary?.status === 'qr_ready'
    ) {
      const timer = setInterval(() => {
        void refreshStatus()
      }, 2000)
      return () => clearInterval(timer)
    }
    if (summary?.status === 'connected' && chats.length === 0) {
      void loadChats()
    }
  }, [summary?.status])

  async function handleConnect() {
    setActionBusy(true)
    setError(null)
    setNotice(null)
    try {
      await connectWhatsAppAccount()
      await refreshStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initiate WhatsApp connection')
    } finally {
      setActionBusy(false)
    }
  }

  async function handleDisconnect() {
    setActionBusy(true)
    setError(null)
    setNotice(null)
    try {
      await disconnectWhatsAppAccount()
      setChats([])
      setSelectedIds(new Set())
      await refreshStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disconnect')
    } finally {
      setActionBusy(false)
    }
  }

  function toggleSelection(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function handleToggleLive(chat: WhatsAppAccessibleChat) {
    try {
      await toggleWhatsAppChatLiveSync({
        externalChatId: chat.externalChatId,
        chatName: chat.chatName,
        isGroup: chat.isGroup,
        enabled: !chat.syncEnabled,
      })
      await loadChats()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update live sync')
    }
  }

  async function handleSyncSelected() {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) {
      setError('Select at least one chat to sync.')
      return
    }
    setSyncing(true)
    setError(null)
    setNotice(null)
    try {
      const res = await syncSelectedWhatsAppChats(ids, limitPerChat)
      const totalInserted = (res.results || []).reduce(
        (acc: number, r: { inserted?: number }) => acc + (r.inserted || 0),
        0,
      )
      setNotice(
        `Synced ${ids.length} chat${ids.length === 1 ? '' : 's'}: ${totalInserted} new messages ingested & queued for embeddings.`,
      )
      await Promise.all([refreshStatus(), loadChats(), onSynced()])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed')
    } finally {
      setSyncing(false)
    }
  }

  async function handleSaveBotSettings() {
    setSavingBot(true)
    setError(null)
    setNotice(null)
    try {
      const saved = await saveWhatsAppBotSettings({
        selfBotEnabled,
        commandPrefix: commandPrefix.trim() || '/recall',
        selfChatId: selfChatId || null,
        includeSourcesInReply: includeSources,
      })
      setCommandPrefix(saved.commandPrefix)
      setNotice(
        saved.selfBotEnabled
          ? `Self-chat bot active! Send "${saved.commandPrefix} <your question>" in your WhatsApp (You) chat.`
          : 'Self-chat bot paused.',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save self-chat bot settings')
    } finally {
      setSavingBot(false)
    }
  }

  const status = summary?.status ?? 'disconnected'

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">WhatsApp Connection (M12)</h2>
              <p className="text-xs text-zinc-400">
                Experimental personal WhatsApp Web link via <span className="font-mono">whatsapp-web.js</span> · Selective sync &amp; live listener
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
              status === 'connected'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : status === 'qr_ready' || status === 'connecting'
                  ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                  : 'border-zinc-700 bg-zinc-800 text-zinc-300'
            }`}
          >
            {status === 'connected' && <CheckCircle2 className="h-3.5 w-3.5" />}
            {(status === 'connecting' || status === 'qr_ready') && (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            )}
            Status: {status.replace('_', ' ')}
          </span>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>
            Unofficial WhatsApp Web integration. Test with a secondary account when experimenting and keep sync scoped to selected chats.
          </span>
        </div>

        {!summary?.connectorOnline && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            WhatsApp Connector service (port <code>4020</code>) is offline. Start it via{' '}
            <code>cd whatsapp-connector &amp;&amp; npm run dev</code>.
          </div>
        )}

        {summary?.lastError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {summary.lastError}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {notice && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
            {notice}
          </div>
        )}

        {/* Connected summary OR Connect + QR */}
        {status === 'connected' ? (
          <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div>
                <div className="text-zinc-500">Account</div>
                <div className="mt-0.5 font-semibold text-white">
                  {summary?.accountName || 'Linked'}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Last Sync</div>
                <div className="mt-0.5 font-semibold text-zinc-200">
                  {summary?.lastSyncAt
                    ? new Date(summary.lastSyncAt).toLocaleString()
                    : 'Not synced yet'}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Chats Imported</div>
                <div className="mt-0.5 font-semibold text-emerald-300">
                  {summary?.chatsImported ?? 0}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Messages Imported</div>
                <div className="mt-0.5 font-semibold text-cyan-300">
                  {summary?.messagesImported ?? 0}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSyncSelected()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Syncing...' : 'Sync Selected Now'}
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleDisconnect()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
              >
                <Unplug className="h-3.5 w-3.5" />
                Disconnect
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-6 text-center">
            {summary?.qrDataUrl ? (
              <>
                <div className="rounded-2xl bg-white p-3 shadow-lg">
                  <img
                    src={summary.qrDataUrl}
                    alt="WhatsApp Web QR Code"
                    className="h-56 w-56"
                  />
                </div>
                <div className="text-xs text-zinc-300">
                  Open WhatsApp on your phone → <strong>Linked Devices</strong> → <strong>Link a Device</strong> and scan this QR code.
                </div>
              </>
            ) : (
              <>
                <QrCode className="h-10 w-10 text-zinc-500" />
                <p className="max-w-md text-xs text-zinc-400">
                  Link a WhatsApp Web session to select specific chats for historical sync and real-time message ingestion.
                </p>
                <button
                  type="button"
                  disabled={actionBusy || !summary?.connectorOnline}
                  onClick={() => void handleConnect()}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                >
                  <Link className="h-4 w-4" />
                  {actionBusy || status === 'connecting' ? 'Generating QR...' : 'Connect WhatsApp'}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* WhatsApp (You) Self-Chat Command Bot */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Bot className="h-5 w-5 text-cyan-400" />
            <div>
              <h3 className="text-sm font-semibold text-white">
                WhatsApp “(You)” Self-Chat Command Bot
              </h3>
              <p className="text-xs text-zinc-400">
                Message yourself starting with <code className="text-cyan-300">{commandPrefix || '/recall'}</code> and Recall replies directly inside that chat.
              </p>
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-200">
            <input
              type="checkbox"
              checked={selfBotEnabled}
              onChange={(e) => setSelfBotEnabled(e.target.checked)}
              className="accent-emerald-500"
            />
            Enabled
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-zinc-400">Command Prefix Flag</label>
            <input
              type="text"
              value={commandPrefix}
              onChange={(e) => setCommandPrefix(e.target.value)}
              placeholder="/recall"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-zinc-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-zinc-400">Your “(You)” Chat</label>
            <select
              value={selfChatId}
              onChange={(e) => setSelfChatId(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="">Auto-detect (self-chat)</option>
              {chats
                .filter((c) => !c.isGroup)
                .map((c) => (
                  <option key={c.externalChatId} value={c.externalChatId}>
                    {c.chatName} ({c.externalChatId})
                  </option>
                ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
            <input
              type="checkbox"
              checked={includeSources}
              onChange={(e) => setIncludeSources(e.target.checked)}
              className="accent-emerald-500"
            />
            Include brief source names in WhatsApp reply
          </label>

          <button
            type="button"
            disabled={savingBot}
            onClick={() => void handleSaveBotSettings()}
            className="rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-4 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-50"
          >
            {savingBot ? 'Saving...' : 'Save Bot Settings'}
          </button>
        </div>
      </div>

      {/* Selective Chat Sync List */}
      {status === 'connected' && (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Select Chats to Sync &amp; Live-Listen
              </h3>
              <p className="text-xs text-zinc-400">
                Only checked/enabled chats are imported and monitored for incoming messages.
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <label className="text-zinc-400">
                History depth:
                <select
                  value={limitPerChat}
                  onChange={(e) => setLimitPerChat(Number(e.target.value))}
                  className="ml-2 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-zinc-200"
                >
                  <option value={50}>50 msgs</option>
                  <option value={100}>100 msgs</option>
                  <option value={250}>250 msgs</option>
                </select>
              </label>

              <button
                type="button"
                disabled={loadingChats}
                onClick={() => void loadChats()}
                className="rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-zinc-200 hover:bg-zinc-700"
              >
                Refresh
              </button>
            </div>
          </div>

          {loadingChats ? (
            <div className="py-6 text-center text-xs text-zinc-400">
              Loading accessible WhatsApp chats...
            </div>
          ) : chats.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-500">
              No chats loaded yet. Click Refresh to fetch chats from your linked session.
            </div>
          ) : (
            <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
              {chats.map((chat) => (
                <div
                  key={chat.externalChatId}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5 text-xs"
                >
                  <label className="flex flex-1 cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(chat.externalChatId)}
                      onChange={() => toggleSelection(chat.externalChatId)}
                      className="accent-emerald-500"
                    />
                    <div>
                      <div className="font-medium text-white">
                        {chat.chatName}{' '}
                        {chat.isGroup && (
                          <span className="ml-1 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                            Group
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {chat.importedCount} synced msgs
                        {chat.lastSyncedAt
                          ? ` · last sync ${new Date(chat.lastSyncedAt).toLocaleTimeString()}`
                          : ''}
                      </div>
                    </div>
                  </label>

                  <button
                    type="button"
                    onClick={() => void handleToggleLive(chat)}
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                      chat.syncEnabled
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-zinc-700 bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {chat.syncEnabled ? 'Live On' : 'Live Off'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
