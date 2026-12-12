import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

registerHooks({
  resolve(name, context, next) {
    if (name !== 'cloudflare:workers') return next(name, context)
    return {shortCircuit:true, url:'data:text/javascript,export class DurableObject {constructor(ctx){this.ctx=ctx}}'}
  }
})
const {Line} = await import('../src/worker.js')

function setup() {
  const entries = new Map()
  const sockets = []
  const kv = {
    get:k => structuredClone(entries.get(k)),
    put:(k,v) => entries.set(k,structuredClone(v))
  }
  const storage = {kv, setAlarm:time => storage.time = time, deleteAll:() => entries.clear()}
  const line = new Line({storage, getWebSockets:() => sockets})
  function open(token = crypto.randomUUID()) {
    const socket = {
      serializeAttachment(value){this.token = value},
      deserializeAttachment(){return this.token},
      send(value){this.view = JSON.parse(value)},
      close(code){this.code = code},
      act(action, called = this.view.called){line.webSocketMessage(this, JSON.stringify({action,called}))}
    }
    sockets.push(socket)
    line.webSocketMessage(socket, JSON.stringify({token}))
    return socket
  }
  return {line, open, storage}
}

test('school fair with 100 guests, duplicate joins, overflow and stale calls', async () => {
  const {line, open} = setup()
  const key = crypto.randomUUID()
  await line.start('Face painting', key)
  const host = open(key)
  const guests = Array.from({length:100}, () => open())
  guests.forEach((g,i) => {
    g.act('join')
    g.act('join')
    assert.equal(g.view.ticket, i+1)
    assert.equal(g.view.host, false)
    assert.ok(!JSON.stringify(g.view).includes(key))
  })
  const extra = open()
  extra.act('join')
  assert.equal(extra.view.ticket,0)
  assert.equal(open(guests[41].token).view.ticket,42)
  guests[0].act('next')
  assert.equal(host.view.called,0)
  for (let i=0;i<100;i++) {
    host.act('next',i)
    host.act('next',i)
    assert.equal(guests[i].view.called,i+1)
  }
  host.act('next')
  assert.equal(host.view.called,100)
})

test('pause, resume, end and expiry', async () => {
  const {line,open,storage} = setup()
  const key = crypto.randomUUID()
  await line.start('Entry',key)
  const host = open(key), guest = open()
  assert.equal(host.view.expires,storage.time)
  host.act('pause')
  guest.act('join')
  assert.equal(guest.view.ticket,0)
  host.act('resume')
  guest.act('join')
  assert.equal(guest.view.ticket,1)
  host.act('end')
  host.act('next')
  assert.equal(guest.view.called,0)
  assert.equal(guest.view.ended,true)
  await line.alarm()
  assert.equal(guest.code,4004)
  assert.equal(storage.kv.get('line'),undefined)
})

test('daily budget resets by UTC date', () => {
  const {line,storage} = setup()
  for (let i=0;i<30;i++) assert.equal(line.reserve(),true)
  assert.equal(line.reserve(),false)
  storage.kv.put('budget',{date:'2000-01-01',count:30})
  assert.equal(line.reserve(),true)
})
