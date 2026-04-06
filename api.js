const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001'

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`API ${res.status}: ${text}`)
  }

  return res.json()
}

export async function createLead(payload) {
  return request('/leads', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function createEvent(payload) {
  return request('/events', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function upsertSession(telegramId, patch) {
  const sessions = await request(`/sessions?telegramId=${telegramId}`)
  const existing = sessions[0]

  if (existing) {
    return request(`/sessions/${existing.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        ...patch,
        updatedAt: new Date().toISOString()
      })
    })
  }

  return request('/sessions', {
    method: 'POST',
    body: JSON.stringify({
      telegramId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...patch
    })
  })
}

export async function getSession(telegramId) {
  const sessions = await request(`/sessions?telegramId=${telegramId}`)
  return sessions[0] || null
}

export async function deleteSession(sessionId) {
  return request(`/sessions/${sessionId}`, {
    method: 'DELETE'
  })
}
