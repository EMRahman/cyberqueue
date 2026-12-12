import { DurableObject } from 'cloudflare:workers'

const day = () => new Date().toISOString().slice(0, 10)
const uuid = /^[a-f0-9-]{36}$/
const fail = (error, status = 400) => Response.json({error}, {status})

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    if (req.headers.get('Origin') !== url.origin) return fail('Invalid origin', 403)
    const line = name => env.LINES.get(env.LINES.idFromName(name))
    if (url.pathname === '/api/create' && req.method === 'POST') {
      const body = await req.json().catch(() => null)
      const name = typeof body?.name === 'string' && body.name.trim()
      if (!name || name.length > 60) return fail('Enter a name up to 60 characters.')
      if (!await line('budget').reserve()) return fail('All 30 free queues have been claimed today. Try again after midnight UTC.', 429)
      const id = crypto.randomUUID()
      const key = crypto.randomUUID()
      await line(id).start(name, key)
      return Response.json({id, key}, {headers:{'Cache-Control':'no-store'}})
    }
    const id = url.pathname.slice(5)
    if (url.pathname.startsWith('/api/') && uuid.test(id) && req.headers.get('Upgrade') === 'websocket') {
      return line(id).fetch(req)
    }
    return fail('Queue unavailable', 404)
  }
}

export class Line extends DurableObject {
  reserve() {
    const kv = this.ctx.storage.kv
    const budget = kv.get('budget')
    const date = day()
    const count = budget?.date === date ? budget.count : 0
    if (count >= 30) return false
    kv.put('budget', {date, count: count + 1})
    return true
  }
  async start(name, key) {
    const expires = Date.now() + 86400000
    this.ctx.storage.kv.put('line', {name, key, expires, tickets:[], called:0, paused:false, ended:false})
    await this.ctx.storage.setAlarm(expires)
  }
  fetch() {
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    if (!this.ctx.storage.kv.get('line')) server.close(4004, 'Queue expired')
    return new Response(null, {status:101, webSocket:client})
  }
  webSocketMessage(ws, message) {
    const q = this.ctx.storage.kv.get('line')
    if (!q || Date.now() >= q.expires) return ws.close(4004, 'Queue expired')
    if (typeof message !== 'string' || message.length > 256) return ws.close(1008, 'Invalid message')
    let data
    try { data = JSON.parse(message) } catch { return ws.close(1008, 'Invalid JSON') }
    const token = ws.deserializeAttachment()
    if (!token) {
      if (typeof data?.token !== 'string' || !uuid.test(data.token)) return ws.close(1008, 'Missing token')
      ws.serializeAttachment(data.token)
      return this.send(ws, q)
    }
    if (q.ended) return this.send(ws, q)
    const action = data?.action
    if (token === q.key) {
      if (action === 'next' && data.called === q.called && q.called < q.tickets.length) q.called++
      else if (action === 'pause') q.paused = true
      else if (action === 'resume') q.paused = false
      else if (action === 'end') q.ended = true
      else return this.send(ws, q)
    } else if (action === 'join' && !q.paused && q.tickets.length < 100 && !q.tickets.includes(token)) {
      q.tickets.push(token)
    } else return this.send(ws, q)
    this.ctx.storage.kv.put('line', q)
    for (const socket of this.ctx.getWebSockets()) this.send(socket, q)
  }
  send(ws, q) {
    const token = ws.deserializeAttachment()
    if (!token) return
    const {name, expires, called, paused, ended} = q
    try {
      ws.send(JSON.stringify({name, expires, called, paused, ended,
        total:q.tickets.length, host: token === q.key, ticket:q.tickets.indexOf(token) + 1}))
    } catch { ws.close(1011, 'Reconnect') }
  }
  async alarm() {
    for (const ws of this.ctx.getWebSockets()) ws.close(4004, 'Queue expired')
    await this.ctx.storage.deleteAll()
  }
}
