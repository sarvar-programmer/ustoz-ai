import path from 'node:path'
import 'dotenv/config'
import express from 'express'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { SYS, GLOBAL } from './prompts.js'
import { PROVIDERS, complete } from './providers.js'

const SECRET = process.env.SESSION_SECRET
if (!SECRET || SECRET.length < 24) {
  console.error('.env ichida SESSION_SECRET (kamida 24 belgi) kerak. README yoki javobdagi buyruq bilan yarating.')
  process.exit(1)
}
const ADMIN = (process.env.ADMIN_EMAIL || '').trim().toLowerCase()
if (!ADMIN) console.warn('OGOHLANTIRISH: .env da ADMIN_EMAIL yo\'q, hech kim foydalanuvchilarni tasdiqlay olmaydi')
const KEY = crypto.createHash('sha256').update(SECRET).digest()
fs.mkdirSync('data', { recursive: true })

const app = express()
app.set('trust proxy', 1)
app.use(express.json({ limit: '100kb' }))
app.use(express.static('dist'))

/* ---------- saqlash ---------- */
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return d } }
const wr = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 1))
const users = () => rd('data/users.json', {})
const saveUsers = (u) => wr('data/users.json', u)
const stFile = (id) => `data/state-${id}.json`
const readSt = (id) => rd(stFile(id), { mem: '', hist: {}, turns: {} })

/* ---------- kripto ---------- */
const safeEq = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y) }
const hashPw = (p, s) => crypto.scryptSync(p, s, 64).toString('hex')
const enc = (t) => {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv)
  const b = Buffer.concat([c.update(t, 'utf8'), c.final()])
  return [iv, c.getAuthTag(), b].map((x) => x.toString('base64')).join('.')
}
const dec = (s) => {
  const [iv, tag, b] = s.split('.').map((x) => Buffer.from(x, 'base64'))
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, iv); d.setAuthTag(tag)
  return Buffer.concat([d.update(b), d.final()]).toString('utf8')
}
const sign = (v) => crypto.createHmac('sha256', SECRET).update(v).digest('base64url')
const makeToken = (id) => { const p = `${id}.${Date.now() + 30 * 864e5}`; return `${p}.${sign(p)}` }
const readToken = (t) => {
  const [id, exp, sig] = (t || '').split('.')
  if (!sig || !safeEq(sig, sign(`${id}.${exp}`)) || Date.now() > +exp) return null
  return id
}
const getCookie = (req) => (req.headers.cookie || '').split(';').map((s) => s.trim().split('=')).find(([k]) => k === 'ustoz')?.[1]

if (process.env.RESET_ADMIN_PASSWORD && ADMIN) {
  const U = users(), u = U[ADMIN]
  if (u) {
    u.salt = crypto.randomBytes(16).toString('hex')
    u.hash = hashPw(String(process.env.RESET_ADMIN_PASSWORD), u.salt)
    u.status = 'active'
    saveUsers(U)
    console.log('Admin paroli yangilandi')
  }
}
/* ---------- kirish ---------- */
function auth(req, res, next) {
  const id = readToken(getCookie(req))
  const u = id && Object.values(users()).find((x) => x.id === id)
  if (!u || (u.status || 'active') !== 'active') return res.status(401).json({ error: 'AUTH' })
  req.user = u
  next()
}
const publicUser = (u) => ({
  email: u.email, isAdmin: u.email === ADMIN, provider: u.provider, model: u.model, hasKey: Object.keys(u.keys),
  providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, v.label])),
})
function startSession(req, res, u) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''
  res.setHeader('Set-Cookie', `ustoz=${makeToken(u.id)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${secure}`)
  res.json(publicUser(u))
}

app.post('/api/register', (req, res) => {
  const { email, password, code } = req.body || {}
  const e = String(email || '').trim().toLowerCase()
  if (!/^\S+@\S+\.\S+$/.test(e) || String(password || '').length < 8)
    return res.status(400).json({ error: "Email to'g'ri bo'lsin va parol kamida 8 belgi bo'lsin" })
  if (!process.env.INVITE_CODE) return res.status(403).json({ error: "Ro'yxatdan o'tish hozircha yopiq" })
  if (!safeEq(String(code || ''), process.env.INVITE_CODE)) return res.status(403).json({ error: "Taklif kodi noto'g'ri" })
  const U = users()
  if (U[e]) return res.status(409).json({ error: 'Bu email band' })
  const salt = crypto.randomBytes(16).toString('hex')
  U[e] = { id: crypto.randomBytes(8).toString('hex'), email: e, salt, hash: hashPw(String(password), salt), provider: 'anthropic', model: '', keys: {}, status: e === ADMIN ? 'active' : 'pending' }
  saveUsers(U)
  if (U[e].status === 'pending') return res.json({ pending: true })
  startSession(req, res, U[e])
})

const tries = new Map()
app.post('/api/login', (req, res) => {
  const e = String(req.body?.email || '').trim().toLowerCase()
  const k = req.ip + e
  const t = tries.get(k) || { n: 0, at: Date.now() }
  if (Date.now() - t.at > 6e5) { t.n = 0; t.at = Date.now() }
  if (t.n >= 8) return res.status(429).json({ error: "Juda ko'p urinish. 10 daqiqadan keyin qayta urining" })
  const u = users()[e]
  if (!u || !safeEq(hashPw(String(req.body?.password || ''), u.salt), u.hash)) {
    t.n++; tries.set(k, t)
    return res.status(401).json({ error: "Email yoki parol noto'g'ri" })
  }
  tries.delete(k)
  const st = u.status || 'active'
  if (st === 'pending') return res.status(403).json({ error: 'Akkauntingiz hali tasdiqlanmagan. Admin tasdiqlashini kuting' })
  if (st !== 'active') return res.status(403).json({ error: 'Akkaunt bloklangan' })
  startSession(req, res, u)
})
app.post('/api/logout', (_, res) => { res.setHeader('Set-Cookie', 'ustoz=; HttpOnly; Path=/; Max-Age=0'); res.json({ ok: true }) })
app.get('/api/me', auth, (req, res) => res.json(publicUser(req.user)))

const adminOnly = (req, res, next) => (req.user.email === ADMIN ? next() : res.status(403).json({ error: 'Ruxsat yo\'q' }))
app.get('/api/admin/users', auth, adminOnly, (_, res) =>
  res.json(Object.values(users()).map((u) => ({ email: u.email, status: u.status || 'active' }))))
app.post('/api/admin/users', auth, adminOnly, (req, res) => {
  const { email, action } = req.body || {}
  const U = users(), u = U[String(email || '').toLowerCase()]
  if (!u || u.email === ADMIN) return res.status(400).json({ error: "Foydalanuvchi topilmadi yoki admin" })
  if (action === 'approve') u.status = 'active'
  else if (action === 'block') u.status = 'blocked'
  else if (action === 'delete') { delete U[u.email]; fs.rmSync(stFile(u.id), { force: true }) }
  else return res.status(400).json({ error: "Noma'lum amal" })
  saveUsers(U)
  res.json({ ok: true })
})

app.put('/api/settings', auth, (req, res) => {
  const { provider, model, key } = req.body || {}
  if (!PROVIDERS[provider]) return res.status(400).json({ error: "Noma'lum provayder" })
  const U = users(), u = U[req.user.email]
  u.provider = provider
  u.model = String(model || '').trim().slice(0, 80)
  if (key && String(key).trim()) u.keys[provider] = enc(String(key).trim())
  saveUsers(U)
  res.json(publicUser(u))
})

/* ---------- AI chaqirish (foydalanuvchining o'z provayderi va kaliti) ---------- */
function ask(u, system, messages, max) {
  let key = u.keys[u.provider] && dec(u.keys[u.provider])
  if (!key && u.provider === 'anthropic' && process.env.ALLOW_SHARED === 'true') key = process.env.ANTHROPIC_API_KEY
  if (!key) throw new Error('Avval ⚙️ Sozlamalarda API kalitingizni kiriting')
  return complete(u.provider, key, u.model, system, messages, max)
}

async function updateMemory(u, mode) {
  const st = readSt(u.id)
  const last = st.hist[mode].slice(-4).map((x) => `${x.role}: ${x.content.slice(0, 1500)}`).join('\n')
  const mem = await ask(u,
    "Sen o'qituvchi profilini yuritasan. Faqat yangilangan profil matnini qaytar (o'zbekcha, qisqa bandlar, 1500 belgigacha): daraja, o'zlashtirgan mavzular, bilim bo'shliqlari, maqsadlar, SMM holati, ish qidirish holati, o'rganilayotgan yangi sohalar, o'rganish uslubi, keyingi qadamlar.",
    [{ role: 'user', content: `PROFIL:\n${st.mem || "(bo'sh)"}\n\nYANGI SUHBAT:\n${last}` }], 900)
  const fresh = readSt(u.id)
  fresh.mem = mem.trim().slice(0, 3000)
  wr(stFile(u.id), fresh)
}

app.get('/api/state', auth, (req, res) => { const { mem, hist } = readSt(req.user.id); res.json({ mem, hist }) })
app.delete('/api/state', auth, (req, res) => { wr(stFile(req.user.id), { mem: '', hist: {}, turns: {} }); res.json({ ok: true }) })

app.post('/api/chat', auth, async (req, res) => {
  try {
    const { mode, text } = req.body || {}
    if (!SYS[mode] || !String(text || '').trim()) return res.status(400).json({ error: "So'rov noto'g'ri" })
    const u = req.user, st = readSt(u.id)
    const h = (st.hist[mode] ??= [])
    h.push({ role: 'user', content: String(text).slice(0, 8000) })
    let win = h.slice(-14)
    if (win[0].role !== 'user') win = win.slice(1)
    const system = `${GLOBAL}\n\n${SYS[mode]}\n\n[XOTIRA]\n${st.mem || "(bo'sh)"}`
    const reply = await ask(u, system, win)
    h.push({ role: 'assistant', content: reply })
    st.hist[mode] = h.slice(-40)
    st.turns[mode] = (st.turns[mode] || 0) + 1
    wr(stFile(u.id), st)
    res.json({ reply })
    if (st.turns[mode] % 2 === 1) updateMemory(u, mode).catch(() => {})
  } catch (e) { res.status(500).json({ error: e.message }) }
})

app.use('/api', (_, res) => res.status(404).json({ error: 'API topilmadi' }))
app.get('*', (_, res) => res.sendFile(path.resolve('dist/index.html')))

const PORT = process.env.PORT || 3001
app.listen(PORT, () => console.log(`Ustoz AI: http://localhost:${PORT}`))
