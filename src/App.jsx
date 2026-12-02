import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { MODES } from './modes'
import './App.css'

const withLinks = (t) =>
  t.replace(/^\s*QIDIRUV:\s*(.+)$/gm, (_, q) =>
    `- [▶ ${q.trim()}](https://www.youtube.com/results?search_query=${encodeURIComponent(q.trim())})`)

const api = async (url, opts) => {
  const r = await fetch(url, opts)
  const text = await r.text()
  let j = null
  try { j = JSON.parse(text) } catch { }
  if (!j) throw new Error(`Server javobi noto'g'ri (HTTP ${r.status}). API ga yetib bormayapti`)
  if (!r.ok) throw new Error(j.error || 'Xatolik')
  return j
}

function Message({ role, content }) {
  return (
    <div className={`msg ${role}`}>
      {role === 'user' ? content : (
        <ReactMarkdown components={{ a: (p) => <a {...p} target="_blank" rel="noopener noreferrer" /> }}>
          {withLinks(content)}
        </ReactMarkdown>
      )}
    </div>
  )
}

function Main({ me, setMe }) {
  const [mode, setMode] = useState('tushuntir')
  const [hist, setHist] = useState({})
  const [mem, setMem] = useState('')
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [nav, setNav] = useState(false)
  const [memOpen, setMemOpen] = useState(false)
  const [setOpen, setSetOpen] = useState(false)
  const [adminOpen, setAdminOpen] = useState(false)
  const end = useRef(null)
  const cur = MODES.find((m) => m.id === mode)
  const list = hist[mode] || []

  useEffect(() => { api('/api/state').then((s) => { setHist(s.hist); setMem(s.mem) }).catch((e) => setErr(e.message)) }, [])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [list.length, busy, mode])

  async function send(text) {
    const m = mode
    text = (text ?? input).trim()
    if (!text || busy) return
    setInput(''); setErr(''); setBusy(true)
    setHist((h) => ({ ...h, [m]: [...(h[m] || []), { role: 'user', content: text }] }))
    try {
      const { reply } = await api('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: m, text }) })
      setHist((h) => ({ ...h, [m]: [...h[m], { role: 'assistant', content: reply }] }))
      setTimeout(() => api('/api/state').then((s) => setMem(s.mem)).catch(() => { }), 5000)
    } catch (e) {
      if (e.message === 'AUTH') return setMe(null)
      setErr(e.message)
      setHist((h) => ({ ...h, [m]: h[m].slice(0, -1) }))
      setInput(text)
    }
    setBusy(false)
  }

  async function reset() {
    if (!confirm("Barcha xotira va suhbatlar o'chiriladi. Davom etasizmi?")) return
    await api('/api/state', { method: 'DELETE' }); setHist({}); setMem(''); setMemOpen(false)
  }

  return (
    <div className="app">
      <aside className={`side ${nav ? 'open' : ''}`}>
        <div className="brand"><span className="logo">U</span><div><h1>Ustoz AI</h1><p>Shaxsiy ustozingiz</p></div></div>
        <nav>
          {MODES.map((m) => (
            <button key={m.id} className={`nav-item ${m.id === mode ? 'on' : ''}`} onClick={() => { setMode(m.id); setNav(false) }}>
              <span>{m.icon}</span>{m.name}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <button className="mem-btn" onClick={() => { setMemOpen(true); setNav(false) }}>🧾 Ustoz xotirasi</button>
          <button className="mem-btn" onClick={() => { setSetOpen(true); setNav(false) }}>⚙️ Sozlamalar</button>
          {me.isAdmin && <button className="mem-btn" onClick={() => { setAdminOpen(true); setNav(false) }}>🛡 Foydalanuvchilar</button>}
          <button className="mem-btn" onClick={async () => { await api('/api/logout', { method: 'POST' }); setMe(null) }}>🚪 Chiqish ({me.email})</button>
        </div>
      </aside>
      {nav && <div className="scrim" onClick={() => setNav(false)} />}

      <main className="main">
        <header className="top">
          <button className="icon-btn menu" onClick={() => setNav(true)} aria-label="Menyu">☰</button>
          <h2>{cur.icon} {cur.name}</h2>
        </header>

        <section className="feed">
          {list.length === 0 && (
            <div className="hero">
              <h3>{cur.name}</h3>
              <p>{cur.hello}</p>
              <div className="chips">{cur.chips.map((c) => <button key={c} className="chip" onClick={() => send(c)}>{c}</button>)}</div>
            </div>
          )}
          {list.map((x, i) => <Message key={i} {...x} />)}
          {busy && <div className="msg assistant typing"><i /><i /><i /></div>}
          {err && <div className="error">⚠️ {err}</div>}
          <div ref={end} />
        </section>

        <footer className="composer">
          <textarea rows={1} value={input} placeholder="Savolingizni yozing…" onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
          <button className="send" disabled={busy || !input.trim()} onClick={() => send()}>Yuborish</button>
        </footer>
      </main>

      {adminOpen && <Admin onClose={() => setAdminOpen(false)} />}
      {setOpen && <Settings me={me} onSave={setMe} onClose={() => setSetOpen(false)} />}
      {memOpen && (
        <div className="modal" onClick={() => setMemOpen(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3>🧾 Ustoz xotirasi</h3>
            <p className="pre">{mem || "Hozircha bo'sh. Suhbatlashgan sari to'lib boradi."}</p>
            <div className="row"><button className="danger" onClick={reset}>🗑 Tozalash</button><button className="send" onClick={() => setMemOpen(false)}>Yopish</button></div>
          </div>
        </div>
      )}
    </div>
  )
}

const post = (method, data) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })

function Auth({ onDone }) {
  const [reg, setReg] = useState(false)
  const [f, setF] = useState({ email: '', password: '', code: '' })
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)      // ← shu qator
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr(''); setMsg('')
    try {
      const r = await api(reg ? '/api/register' : '/api/login', post('POST', f))
      if (r.pending) { setMsg("Ro'yxatdan o'tdingiz. Admin tasdiqlagach kira olasiz."); setReg(false) } else onDone(r)
    }
    catch (x) { setErr(x.message) }
    setBusy(false)
  }
  return (
    <div className="auth">
      <form className="sheet" onSubmit={submit}>
        <div className="brand"><span className="logo">U</span><div><h1>Ustoz AI</h1><p>{reg ? "Ro'yxatdan o'tish" : 'Kirish'}</p></div></div>
        <label>Email<input type="email" required value={f.email} onChange={set('email')} autoComplete="email" /></label>
        <label>Parol (kamida 8 belgi)
          <div className="pw">
            <input type={show ? 'text' : 'password'} required minLength={8} value={f.password} onChange={set('password')} autoComplete={reg ? 'new-password' : 'current-password'} />
            <button type="button" className="eye" onClick={() => setShow(!show)} aria-label={show ? 'Parolni yashirish' : "Parolni ko'rsatish"}>{show ? '🙈' : '👁'}</button>
          </div>
        </label>
        {reg && <label>Taklif kodi<input required value={f.code} onChange={set('code')} /></label>}
        {msg && <div className="ok">✅ {msg}</div>}
        {err && <div className="error">⚠️ {err}</div>}
        <button className="send wide" disabled={busy}>{reg ? "Ro'yxatdan o'tish" : 'Kirish'}</button>
        <p className="pre">{reg ? 'Akkauntingiz bormi? ' : "Akkaunt yo'qmi? "}<button type="button" className="link" onClick={() => { setReg(!reg); setErr('') }}>{reg ? 'Kirish' : "Ro'yxatdan o'tish"}</button></p>
      </form>
    </div>
  )
}

function Settings({ me, onSave, onClose }) {
  const [p, setP] = useState(me.provider)
  const [model, setModel] = useState(me.model || '')
  const [key, setKey] = useState('')
  const [err, setErr] = useState('')
  async function save() {
    try { onSave(await api('/api/settings', post('PUT', { provider: p, model, key }))); onClose() }
    catch (e) { setErr(e.message) }
  }
  return (
    <div className="modal" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3>⚙️ AI sozlamalari</h3>
        <label>AI provayder<select value={p} onChange={(e) => setP(e.target.value)}>{Object.entries(me.providers).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Model nomi (bo'sh qoldirsangiz standart)<input value={model} onChange={(e) => setModel(e.target.value)} /></label>
        <label>API kalit<input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={me.hasKey.includes(p) ? 'Saqlangan. Almashtirish uchun yangisini yozing' : 'Kalitni shu yerga qo\'ying'} autoComplete="off" /></label>
        {err && <div className="error">⚠️ {err}</div>}
        <div className="row"><button className="danger" onClick={onClose}>Bekor</button><button className="send" onClick={save}>Saqlash</button></div>
      </div>
    </div>
  )
}

function Admin({ onClose }) {
  const [list, setList] = useState([])
  const [err, setErr] = useState('')
  const load = () => api('/api/admin/users').then(setList).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  async function act(email, action) {
    if (action === 'delete' && !confirm(email + " va uning barcha ma'lumotlari o'chiriladi. Davom etasizmi?")) return
    try { await api('/api/admin/users', post('POST', { email, action })); load() } catch (e) { setErr(e.message) }
  }
  const label = { pending: '⏳ Kutmoqda', active: '✅ Faol', blocked: '⛔ Bloklangan' }
  return (
    <div className="modal" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3>🛡 Foydalanuvchilar</h3>
        {err && <div className="error">⚠️ {err}</div>}
        {list.map((u) => (
          <div key={u.email} className="user-row">
            <div><b>{u.email}</b><br /><small>{label[u.status]}</small></div>
            {u.status !== 'active' && <button className="chip" onClick={() => act(u.email, 'approve')}>Tasdiqlash</button>}
            {u.status === 'active' && <button className="chip" onClick={() => act(u.email, 'block')}>Bloklash</button>}
            <button className="chip" onClick={() => act(u.email, 'delete')}>🗑</button>
          </div>
        ))}
        <div className="row"><span /><button className="send" onClick={onClose}>Yopish</button></div>
      </div>
    </div>
  )
}

export default function App() {
  const [me, setMe] = useState(undefined)
  useEffect(() => { api('/api/me').then(setMe).catch(() => setMe(null)) }, [])
  if (me === undefined) return null
  if (!me) return <Auth onDone={setMe} />
  return <Main me={me} setMe={setMe} />
}
