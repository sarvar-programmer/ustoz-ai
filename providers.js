// Yangi AI qo'shish: PROVIDERS ga bitta qator qo'shing (OpenAI bilan mos bo'lsa base yozing).
// Model nomlari tez eskiradi: ularni provayder hujjatidan tekshirib, kerak bo'lsa sozlamalarda o'zgartiring.
export const PROVIDERS = {
  anthropic: { label: 'Claude (Anthropic)', model: 'claude-sonnet-5-5' },
  openai: { label: 'OpenAI (ChatGPT)', base: 'https://api.openai.com/v1', model: 'gpt-4o' },
  gemini: { label: 'Google Gemini', model: 'gemini-2.0-flash' },
  deepseek: { label: 'DeepSeek', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  groq: { label: 'Groq', base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  openrouter: { label: 'OpenRouter', base: 'https://openrouter.ai/api/v1', model: '' },
}

export async function complete(provider, key, model, system, messages, max = 2500) {
  const P = PROVIDERS[provider]
  model = model || P.model
  if (!model) throw new Error('Sozlamalarda model nomini kiriting')
  const headers = { 'content-type': 'application/json' }
  let url, body, pick
  if (provider === 'anthropic') {
    url = 'https://api.anthropic.com/v1/messages'
    headers['x-api-key'] = key
    headers['anthropic-version'] = '2023-06-01'
    body = { model, max_tokens: max, system, messages }
    pick = (j) => j.content.filter((b) => b.type === 'text').map((b) => b.text).join('')
  } else if (provider === 'gemini') {
    url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
    headers['x-goog-api-key'] = key
    body = {
      system_instruction: { parts: [{ text: system }] },
      contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: { maxOutputTokens: max },
    }
    pick = (j) => j.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || ''
  } else {
    url = P.base + '/chat/completions'
    headers.authorization = 'Bearer ' + key
    body = { model, max_tokens: max, messages: [{ role: 'system', content: system }, ...messages] }
    pick = (j) => j.choices?.[0]?.message?.content || ''
  }
  const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(String(j.error?.message || j.error || r.statusText))
  return pick(j)
}
