import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle, ArrowDownToLine, Clock3, Home, LockKeyhole, Music2,
  Search, Settings, Smartphone, UserRound, X, Play, Pause
} from 'lucide-react'

const formats = ['MP3', 'FLAC', 'M4A', 'OPUS']

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return '—'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  return h
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`
}

function useIsMobile() {
  const [mobile, setMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)').matches : false
  )
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)')
    const fn = () => setMobile(mq.matches)
    mq.addEventListener('change', fn)
    return () => mq.removeEventListener('change', fn)
  }, [])
  return mobile
}

async function apiRequest(path, body, password, { blob = false } = {}) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Auth-Token': password },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    let detail = `Errore ${response.status}`
    try { detail = (await response.json()).detail || detail } catch {}
    const error = new Error(detail)
    error.status = response.status
    const retryAfter = response.headers.get('Retry-After')
    if (retryAfter) error.retryAfter = Number(retryAfter)
    throw error
  }
  if (blob) return response
  const ct = response.headers.get('content-type') || ''
  if (ct.includes('application/json')) return response.json()
  return response
}

function LockScreen({ password, setPassword, onUnlock, error, locked, lockSecondsLeft }) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#05060a] text-white">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(99,102,241,.18),transparent_35%),radial-gradient(circle_at_70%_80%,rgba(168,85,247,.12),transparent_40%)]" />
      <form
        className="relative w-full max-w-sm rounded-3xl border border-white/10 bg-white/5 p-6 backdrop-blur-xl"
        onSubmit={(e) => { e.preventDefault(); onUnlock() }}
      >
        <div className="mb-5 flex items-center gap-3">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-white/10"><LockKeyhole size={20} /></div>
          <div>
            <h1 className="text-lg font-semibold">muzikOS</h1>
            <p className="text-xs text-white/45">Inserisci la password per sbloccare</p>
          </div>
        </div>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          disabled={locked}
          className="h-12 w-full rounded-2xl border border-white/10 bg-black/30 px-4 text-sm outline-none focus:border-indigo-400/50 disabled:opacity-50"
        />
        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-400/20 bg-red-400/10 px-3 py-2 text-sm text-red-200">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            <span>{locked ? `Troppi tentativi. Riprova tra ${lockSecondsLeft}s` : error}</span>
          </div>
        )}
        <button
          type="submit"
          disabled={locked || !password.trim()}
          className="mt-4 h-12 w-full rounded-2xl bg-white text-sm font-semibold text-black disabled:opacity-50"
        >
          Sblocca
        </button>
      </form>
    </div>
  )
}

function SearchApp({ password, onError, onSendToDownloader }) {
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [preview, setPreview] = useState(null)

  async function load(e) {
    e?.preventDefault()
    setPreview(null)
    if (!url.trim()) return onError('Inserisci un URL.')
    setLoading(true)
    try {
      const data = await apiRequest('/api/info', { url: url.trim() }, password)
      setPreview(data)
    } catch (err) {
      onError(err)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex h-full flex-col gap-3 p-4 text-white">
      <form onSubmit={load} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Incolla link YouTube / Music..."
          className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 text-sm outline-none focus:border-indigo-400/40"
        />
        <button type="submit" disabled={loading} className="h-11 rounded-xl bg-white px-4 text-sm font-semibold text-black disabled:opacity-50">
          {loading ? '...' : 'Cerca'}
        </button>
      </form>

      {preview && (
        <div className="rounded-2xl border border-white/10 bg-black/25 p-3">
          <div className="grid grid-cols-[88px_1fr] gap-3">
            {preview.thumbnail
              ? <img src={preview.thumbnail} alt="" className="aspect-square w-full rounded-xl object-cover" referrerPolicy="no-referrer" />
              : <div className="grid aspect-square place-items-center rounded-xl bg-white/5"><Music2 className="text-white/30" /></div>}
            <div className="min-w-0">
              <p className="line-clamp-2 font-semibold leading-snug">{preview.title}</p>
              <p className="mt-1 flex items-center gap-1 text-sm text-white/55"><UserRound size={14} />{preview.artist}</p>
              <p className="mt-1 flex items-center gap-1 text-sm text-white/40"><Clock3 size={14} />{formatDuration(preview.duration)}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSendToDownloader({ url: url.trim(), preview })}
            className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 text-sm font-semibold"
          >
            <ArrowDownToLine size={16} /> Invia al Downloader
          </button>
        </div>
      )}
    </div>
  )
}

function DownloaderApp({ password, seed, onError }) {
  const [url, setUrl] = useState(seed?.url || '')
  const [format, setFormat] = useState('MP3')
  const [preview, setPreview] = useState(seed?.preview || null)
  const [downloading, setDownloading] = useState(false)

  useEffect(() => {
    if (seed?.url) setUrl(seed.url)
    if (seed?.preview) setPreview(seed.preview)
  }, [seed])

  async function download() {
    if (!url.trim()) return onError('Inserisci un URL.')
    setDownloading(true)
    try {
      const response = await apiRequest('/api/download', { url: url.trim(), format: format.toLowerCase() }, password, { blob: true })
      const blob = await response.blob()
      const disposition = response.headers.get('Content-Disposition') || ''
      const matchStar = disposition.match(/filename\*=UTF-8''([^;]+)/i)
      const match = disposition.match(/filename="?([^";]+)"?/i)
      let filename = matchStar ? decodeURIComponent(matchStar[1]) : (match ? match[1] : '')
      if (!filename) {
        const base = preview?.artist && preview?.title
          ? `${preview.artist} - ${preview.title}`
          : (preview?.title || 'download')
        filename = `${base}.${format.toLowerCase()}`
      }
      const objectUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = objectUrl
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    } catch (err) {
      onError(err)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="flex h-full flex-col gap-3 p-4 text-white">
      <input
        type="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="Link da scaricare..."
        className="h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-sm outline-none focus:border-indigo-400/40"
      />
      <div className="grid grid-cols-4 gap-2">
        {formats.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFormat(f)}
            className={`h-10 rounded-xl text-xs font-bold ${format === f ? 'bg-indigo-500' : 'border border-white/10 bg-black/20 text-white/60'}`}
          >
            {f}
          </button>
        ))}
      </div>
      {preview && (
        <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white/70">
          {preview.artist} — {preview.title}
        </div>
      )}
      <button
        type="button"
        onClick={download}
        disabled={downloading}
        className="mt-auto flex h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 text-sm font-semibold disabled:opacity-60"
      >
        {downloading ? 'Download in corso...' : <><ArrowDownToLine size={16} /> Scarica {format}</>}
      </button>
    </div>
  )
}

function PlayerApp({ password, onError }) {
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [audioUrl, setAudioUrl] = useState(null)
  const [meta, setMeta] = useState(null)
  const [playing, setPlaying] = useState(false)

  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl) }, [audioUrl])

  async function loadPreview(e) {
    e?.preventDefault()
    if (!url.trim()) return onError('Inserisci un URL.')
    setLoading(true)
    setPlaying(false)
    try {
      if (audioUrl) URL.revokeObjectURL(audioUrl)
      const info = await apiRequest('/api/info', { url: url.trim() }, password)
      setMeta(info)
      const response = await apiRequest('/api/preview', { url: url.trim() }, password, { blob: true })
      const blob = await response.blob()
      setAudioUrl(URL.createObjectURL(blob))
    } catch (err) {
      onError(err)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex h-full flex-col gap-3 p-4 text-white">
      <form onSubmit={loadPreview} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Link per anteprima audio..."
          className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 text-sm outline-none"
        />
        <button type="submit" disabled={loading} className="h-11 rounded-xl bg-white px-4 text-sm font-semibold text-black disabled:opacity-50">
          {loading ? '...' : 'Carica'}
        </button>
      </form>
      {meta && (
        <div className="rounded-2xl border border-white/10 bg-black/25 p-3">
          <p className="font-semibold">{meta.title}</p>
          <p className="text-sm text-white/55">{meta.artist}</p>
        </div>
      )}
      {audioUrl && (
        <div className="mt-auto space-y-3">
          <audio
            src={audioUrl}
            controls
            className="w-full"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
          />
          <div className="flex items-center gap-2 text-xs text-white/45">
            {playing ? <Pause size={14} /> : <Play size={14} />}
            Anteprima compressa (qualità leggera)
          </div>
        </div>
      )}
    </div>
  )
}

function SettingsApp() {
  return (
    <div className="space-y-3 p-4 text-sm text-white/70">
      <p><strong className="text-white">muzikOS</strong> — shell desktop / iFruit</p>
      <p>Password gestita a lock screen e inviata come token API.</p>
      <p>Rate-limit: 5 tentativi falliti → ban 60s (poi raddoppia).</p>
    </div>
  )
}

const APPS = [
  { id: 'search', name: 'Cerca', icon: Search, color: 'from-sky-500 to-blue-600' },
  { id: 'downloader', name: 'Downloader', icon: ArrowDownToLine, color: 'from-indigo-500 to-violet-600' },
  { id: 'player', name: 'Player', icon: Music2, color: 'from-fuchsia-500 to-pink-600' },
  { id: 'settings', name: 'Impostazioni', icon: Settings, color: 'from-slate-500 to-slate-700' },
]

export default function App() {
  const isMobile = useIsMobile()
  const [password, setPassword] = useState(() => localStorage.getItem('muzik_password') || '')
  const [unlocked, setUnlocked] = useState(false)
  const [error, setError] = useState('')
  const [lockedUntil, setLockedUntil] = useState(0)
  const [openApp, setOpenApp] = useState(null)
  const [desktopWindows, setDesktopWindows] = useState([])
  const [seed, setSeed] = useState(null)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => { localStorage.setItem('muzik_password', password) }, [password])
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    if (!lockedUntil) return
    const t = setInterval(() => {
      if (Date.now() >= lockedUntil) {
        setLockedUntil(0)
        setError('')
      }
    }, 400)
    return () => clearInterval(t)
  }, [lockedUntil])

  const isLocked = lockedUntil > Date.now()
  const lockSecondsLeft = isLocked ? Math.max(1, Math.ceil((lockedUntil - Date.now()) / 1000)) : 0

  function handleError(err) {
    if (typeof err === 'string') {
      setError(err)
      return
    }
    if (err?.status === 429) {
      const sec = err.retryAfter || 60
      setLockedUntil(Date.now() + sec * 1000)
      setError(err.message || `Troppi tentativi. Riprova tra ${sec}s`)
      setUnlocked(false)
      return
    }
    if (err?.status === 401) {
      setError('Password non valida.')
      setUnlocked(false)
      return
    }
    setError(err?.message || 'Errore')
  }

  async function unlock() {
    if (isLocked) return
    setError('')
    try {
      // ping leggero: info con url invalido non serve; usiamo download? meglio endpoint dedicato-free:
      // validiamo con una chiamata info su URL fittizio? No: 400 confonde.
      // Usiamo /api/info con URL placeholder solo se password ok lato server con fail count.
      // Invece: tentativo con URL youtube corto invalido genera 400 dopo auth ok.
      await apiRequest('/api/info', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }, password)
      setUnlocked(true)
      setError('')
    } catch (err) {
      // 500 yt-dlp dopo auth ok conta comunque come sblocco se non 401/429
      if (err.status === 401 || err.status === 429) handleError(err)
      else {
        // auth passata (errore downstream) oppure rete: se 500 assumiamo password ok
        if (err.status && err.status !== 401 && err.status !== 429) {
          setUnlocked(true)
          setError('')
        } else handleError(err)
      }
    }
  }

  function open(appId) {
    if (isMobile) {
      setOpenApp(appId)
      return
    }
    setDesktopWindows((prev) => {
      if (prev.includes(appId)) return prev
      return [...prev, appId]
    })
    setOpenApp(appId)
  }

  function closeApp(appId) {
    if (isMobile) {
      setOpenApp(null)
      return
    }
    setDesktopWindows((prev) => prev.filter((id) => id !== appId))
    setOpenApp((cur) => (cur === appId ? null : cur))
  }

  function sendToDownloader(payload) {
    setSeed(payload)
    open('downloader')
  }

  const timeLabel = useMemo(
    () => now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }),
    [now]
  )

  function renderAppBody(appId) {
    if (appId === 'search') return <SearchApp password={password} onError={handleError} onSendToDownloader={sendToDownloader} />
    if (appId === 'downloader') return <DownloaderApp password={password} seed={seed} onError={handleError} />
    if (appId === 'player') return <PlayerApp password={password} onError={handleError} />
    if (appId === 'settings') return <SettingsApp />
    return null
  }

  if (!unlocked) {
    return (
      <LockScreen
        password={password}
        setPassword={setPassword}
        onUnlock={unlock}
        error={error}
        locked={isLocked}
        lockSecondsLeft={lockSecondsLeft}
      />
    )
  }

  // ----------------- iFruit (mobile) -----------------
  if (isMobile) {
    return (
      <div className="fixed inset-0 bg-black text-white">
        <div className="mx-auto flex h-full max-w-md flex-col bg-gradient-to-b from-[#1a1030] via-[#120a22] to-black">
          <div className="flex items-center justify-between px-5 pt-3 text-xs text-white/80">
            <span>{timeLabel}</span>
            <span className="flex items-center gap-1"><Smartphone size={12} /> iFruit 9X</span>
          </div>

          {!openApp ? (
            <div className="flex flex-1 flex-col px-6 pt-10">
              <div className="mb-8 text-center">
                <p className="text-3xl font-semibold tracking-tight">{timeLabel}</p>
                <p className="text-sm text-white/45">muzikOS</p>
              </div>
              <div className="grid grid-cols-4 gap-4">
                {APPS.map((app) => {
                  const Icon = app.icon
                  return (
                    <button key={app.id} type="button" onClick={() => open(app.id)} className="flex flex-col items-center gap-2">
                      <div className={`grid h-14 w-14 place-items-center rounded-[18px] bg-gradient-to-br ${app.color} shadow-lg`}>
                        <Icon size={22} />
                      </div>
                      <span className="text-[11px] text-white/80">{app.name}</span>
                    </button>
                  )
                })}
              </div>
              {error && <p className="mt-6 text-center text-xs text-red-300">{error}</p>}
              <div className="mt-auto flex justify-center pb-6">
                <div className="h-1.5 w-28 rounded-full bg-white/25" />
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <span className="text-sm font-medium">{APPS.find((a) => a.id === openApp)?.name}</span>
                <button type="button" onClick={() => setOpenApp(null)} className="rounded-full bg-white/10 p-1.5"><Home size={16} /></button>
              </div>
              <div className="min-h-0 flex-1 overflow-auto">{renderAppBody(openApp)}</div>
              {error && <div className="border-t border-red-400/20 bg-red-400/10 px-4 py-2 text-xs text-red-200">{error}</div>}
            </div>
          )}
        </div>
      </div>
    )
  }

  // ----------------- Desktop OS -----------------
  return (
    <div className="fixed inset-0 overflow-hidden bg-[#0b1020] text-white">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(99,102,241,.25),transparent_30%),radial-gradient(circle_at_80%_10%,rgba(236,72,153,.12),transparent_25%),linear-gradient(180deg,#10182e,#070a14)]" />

      <div className="relative flex h-10 items-center justify-between border-b border-white/10 bg-black/30 px-4 text-xs backdrop-blur">
        <span className="font-medium">muzikOS</span>
        <span className="text-white/70">{timeLabel}</span>
      </div>

      <div className="relative grid h-[calc(100%-3.5rem-3.5rem)] grid-cols-[100px_1fr] gap-4 p-4">
        <div className="flex flex-col gap-3">
          {APPS.map((app) => {
            const Icon = app.icon
            return (
              <button key={app.id} type="button" onClick={() => open(app.id)} className="flex flex-col items-center gap-1 rounded-xl p-2 hover:bg-white/5">
                <div className={`grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br ${app.color} shadow-lg`}>
                  <Icon size={20} />
                </div>
                <span className="text-[11px] text-white/80">{app.name}</span>
              </button>
            )
          })}
        </div>

        <div className="relative">
          {desktopWindows.map((appId, idx) => {
            const app = APPS.find((a) => a.id === appId)
            const Icon = app.icon
            const active = openApp === appId
            return (
              <div
                key={appId}
                className={`absolute rounded-2xl border border-white/10 bg-[#121722]/95 shadow-2xl backdrop-blur-xl ${active ? 'z-20' : 'z-10'}`}
                style={{ left: 24 + idx * 28, top: 16 + idx * 24, width: 'min(560px, 100%)', height: 'min(420px, 100%)' }}
                onMouseDown={() => setOpenApp(appId)}
              >
                <div className="flex h-10 items-center justify-between border-b border-white/10 px-3">
                  <div className="flex items-center gap-2 text-sm">
                    <Icon size={15} /> {app.name}
                  </div>
                  <button type="button" onClick={() => closeApp(appId)} className="rounded-md p-1 hover:bg-white/10"><X size={14} /></button>
                </div>
                <div className="h-[calc(100%-2.5rem)] overflow-auto">{renderAppBody(appId)}</div>
              </div>
            )
          })}
          {!desktopWindows.length && (
            <div className="grid h-full place-items-center text-white/35">
              <div className="text-center">
                <Music2 className="mx-auto mb-2 opacity-50" />
                <p>Apri un’app dalla scrivania</p>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-white/10 bg-black/40 px-3 py-2 backdrop-blur-xl">
        {APPS.map((app) => {
          const Icon = app.icon
          const openWin = desktopWindows.includes(app.id)
          return (
            <button
              key={app.id}
              type="button"
              onClick={() => open(app.id)}
              className={`grid h-11 w-11 place-items-center rounded-xl ${openWin ? 'bg-white/15' : 'hover:bg-white/10'}`}
              title={app.name}
            >
              <Icon size={18} />
            </button>
          )
        })}
      </div>

      {error && (
        <div className="absolute bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-red-400/20 bg-red-500/15 px-4 py-2 text-sm text-red-100">
          <AlertCircle size={16} /> {error}
        </div>
      )}
    </div>
  )
}
