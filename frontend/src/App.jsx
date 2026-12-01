import { useEffect, useState } from 'react'
import { AlertCircle, ArrowDownToLine, Clock3, LockKeyhole, Music2, Search, ShieldCheck, UserRound } from 'lucide-react'

const formats = ['MP3', 'FLAC', 'M4A', 'OPUS']

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return '—'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

async function apiRequest(path, body, password) {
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
    throw error
  }
  return response
}

export default function App() {
  const [password, setPassword] = useState(() => localStorage.getItem('muzik_password') || '')
  const [url, setUrl] = useState('')
  const [format, setFormat] = useState('MP3')
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  const [loadingInfo, setLoadingInfo] = useState(false)
  const [downloading, setDownloading] = useState(false)

  useEffect(() => { localStorage.setItem('muzik_password', password) }, [password])

  function showError(err) {
    setError(err.status === 401 ? 'Password non valida. Controlla il codice di accesso.' : err.message)
  }

  async function loadPreview(event) {
    event?.preventDefault()
    setError('')
    setPreview(null)
    if (!url.trim()) return setError('Inserisci un URL.')
    setLoadingInfo(true)
    try {
      const response = await apiRequest('/api/info', { url: url.trim() }, password)
      setPreview(await response.json())
    } catch (err) { showError(err) } finally { setLoadingInfo(false) }
  }

  async function download() {
    setError('')
    if (!url.trim()) return setError('Inserisci un URL.')
    setDownloading(true)
    try {
      const response = await apiRequest('/api/download', { url: url.trim(), format: format.toLowerCase() }, password)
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
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    } catch (err) { showError(err) } finally { setDownloading(false) }
  }

  return (
    <main className="min-h-screen overflow-hidden bg-[#08090d] px-4 py-6 text-white sm:px-6 lg:flex lg:items-center lg:justify-center">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_15%_10%,rgba(99,102,241,.12),transparent_24%),radial-gradient(circle_at_85%_90%,rgba(168,85,247,.08),transparent_28%)]" />
      <section className="relative mx-auto w-full max-w-5xl">
        <header className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/10"><Music2 size={19} /></div>
            <div><h1 className="text-lg font-semibold tracking-tight">muzik</h1><p className="text-xs text-white/40">downloader</p></div>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-emerald-400/10 bg-emerald-400/5 px-3 py-2 text-xs text-emerald-300/80"><ShieldCheck size={14} /><span className="hidden sm:inline">Private mode</span></div>
        </header>

        <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
          <div className="rounded-[28px] border border-white/[0.07] bg-white/[0.045] p-4 shadow-2xl backdrop-blur-xl sm:p-6">
            <form onSubmit={loadPreview} className="space-y-4">
              <label className="block">
                <span className="mb-2 block text-xs font-medium uppercase tracking-[0.18em] text-white/40">Password</span>
                <div className="flex items-center rounded-2xl border border-white/[0.08] bg-black/20 px-4 focus-within:border-indigo-400/50">
                  <LockKeyhole size={16} className="shrink-0 text-white/35" />
                  <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Codice di accesso" className="h-12 w-full bg-transparent px-3 text-sm outline-none placeholder:text-white/25" />
                </div>
              </label>

              <label className="block">
                <span className="mb-2 block text-xs font-medium uppercase tracking-[0.18em] text-white/40">URL del brano</span>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." className="h-12 min-w-0 flex-1 rounded-2xl border border-white/[0.08] bg-black/20 px-4 text-sm outline-none transition placeholder:text-white/25 focus:border-indigo-400/50" />
                  <button type="submit" disabled={loadingInfo || downloading} className="h-12 shrink-0 rounded-2xl bg-white px-5 text-sm font-semibold text-black transition hover:bg-indigo-100 disabled:opacity-50">
                    {loadingInfo ? <span className="mx-auto block h-5 w-5 animate-spin rounded-full border-2 border-black/20 border-t-black" /> : <span className="flex items-center justify-center gap-2"><Search size={16} />Anteprima</span>}
                  </button>
                </div>
              </label>

              {error && <div role="alert" className="flex items-start gap-2 rounded-2xl border border-red-400/15 bg-red-400/[0.07] px-4 py-3 text-sm text-red-200"><AlertCircle size={17} className="mt-0.5 shrink-0" /><span>{error}</span></div>}

              {preview && (
                <div className="grid grid-cols-[92px_1fr] gap-4 rounded-2xl border border-white/[0.07] bg-black/20 p-3 sm:grid-cols-[112px_1fr]">
                  {preview.thumbnail ? <img src={preview.thumbnail} alt="Copertina" className="aspect-square h-full w-full rounded-xl object-cover" referrerPolicy="no-referrer" /> : <div className="grid aspect-square place-items-center rounded-xl bg-white/5"><Music2 className="text-white/20" /></div>}
                  <div className="min-w-0 py-1">
                    <p className="line-clamp-2 text-base font-semibold leading-snug sm:text-lg">{preview.title}</p>
                    <p className="mt-2 flex items-center gap-2 truncate text-sm text-white/50"><UserRound size={14} />{preview.artist}</p>
                    <p className="mt-2 flex items-center gap-2 text-sm text-white/40"><Clock3 size={14} />{formatDuration(preview.duration)}</p>
                  </div>
                </div>
              )}
            </form>
          </div>

          <aside className="flex flex-col rounded-[28px] border border-white/[0.07] bg-white/[0.045] p-4 shadow-2xl backdrop-blur-xl sm:p-5">
            <span className="text-xs font-medium uppercase tracking-[0.18em] text-white/40">Formato</span>
            <div className="mt-3 grid grid-cols-4 gap-2 lg:grid-cols-2">
              {formats.map((item) => (
                <button key={item} type="button" onClick={() => setFormat(item)} className={`h-11 rounded-xl text-xs font-bold transition ${format === item ? 'bg-indigo-500 text-white shadow-lg shadow-indigo-500/20' : 'border border-white/[0.07] bg-black/20 text-white/50 hover:text-white'}`}>{item}</button>
              ))}
            </div>

            <div className="mt-4 flex-1 lg:mt-8">
              {downloading && <div className="mb-3 h-1 overflow-hidden rounded-full bg-white/5"><div className="h-full w-1/3 animate-[pulse_1.2s_ease-in-out_infinite] rounded-full bg-indigo-400" /></div>}
              <button type="button" onClick={download} disabled={downloading || loadingInfo} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-500 to-violet-500 text-sm font-semibold shadow-xl shadow-indigo-950/40 transition hover:brightness-110 disabled:opacity-60">
                {downloading ? <><span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />Preparazione...</> : <><ArrowDownToLine size={18} />Scarica {format}</>}
              </button>
            </div>
          </aside>
        </div>
      </section>
    </main>
  )
}
