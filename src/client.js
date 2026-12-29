import QRCode from 'qrcode-terminal/vendor/QRCode/index.js'
import {NEARLY, PASSED, TURN, alertsOn, isNews, sound, stageOf, turnOff, turnOn} from './alert.js'

const $ = selector => document.querySelector(selector)
$('#help').onclick = () => $('dialog').showModal()
const form = $('.intro form')
form.onsubmit = async event => {
  event.preventDefault()
  const button = form.querySelector('button')
  button.disabled = true
  $('#error').textContent = ''
  try {
    const res = await fetch('/api/create', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name:$('#name').value.trim()})
    })
    const result = await res.json()
    if (!res.ok) { $('#error').textContent = result.error; return }
    location.hash = result.id + '/' + result.key
  } catch {
    $('#error').textContent = 'Could not create your queue. Check your connection and try again.'
  } finally { button.disabled = false }
}
window.onhashchange = () => location.reload()

const [id, key] = location.hash.slice(1).split('/')
const guestLink = location.origin + '/#' + id
const number = n => n ? String(n).padStart(3, '0') : '—'
const panel = $('#panel')
let socket, retry = 1000, state, token, stage = null

function connect() {
  $('#live').textContent = 'Connecting…'
  socket = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/' + id)
  socket.onopen = () => socket.send(JSON.stringify({token}))
  socket.onmessage = event => {
    retry = 1000
    state = JSON.parse(event.data)
    $('#live').textContent = state.ended ? 'Queue closed' : state.paused ? 'New tickets paused' : '● Live'
    $('#title').textContent = state.name
    render(state)
  }
  socket.onclose = event => {
    panel.inert = true
    if (event.code === 4004 || event.code === 1008) {
      panel.replaceChildren()
      $('#live').textContent = 'This queue has expired or the link is invalid.'
    } else {
      $('#live').textContent = 'Offline · reconnecting…'
      setTimeout(connect, retry)
      retry = Math.min(30000, retry * 2)
    }
  }
}

function render({name, host, ticket, called, total, paused, ended, expires}) {
  panel.inert = false
  const waiting = total - called
  const status = waiting + ' waiting · ' + total + ' of 100 tickets issued'
  const expiry = new Date(expires).toLocaleString([], {dateStyle:'short',timeStyle:'short'})
  if (ended) {
    turnOff()
    document.title = 'Queue ended · ' + name
    panel.textContent = 'This queue has ended. Thanks for coming!'
    return
  }
  if (host) {
    if (!$('#next')) {
      panel.innerHTML = `<div class="stats">Now serving<strong></strong><span></span></div>
      <button id="next" data-action="next">Call next →</button>
      <div class="row"><button class="alt" id="pause"></button><button class="alt" data-action="end">End queue</button></div>
      <canvas aria-label="Scan to join"></canvas>
      <div class="row qr-tools">
        <a id="print" target="_blank" rel="noopener noreferrer">Print QR</a>
        <a id="fullscreen" target="_blank" rel="noopener noreferrer">Fullscreen</a>
      </div>
      <small>Opens QR Slip in a new tab with the guest link and queue name.</small>
      <button data-copy="guest">Copy guest link</button>
      <small>Show guests the QR code. Keep the host link private. Anyone with it can manage this queue.</small>
      <button class="plain" data-copy="host">Copy private host link</button>
      <small>Expires ${expiry}</small>`
      const params = new URLSearchParams({url:guestLink, title:name, subtitle:'Scan to join the queue'})
      const slip = 'https://emrahman.github.io/qr-slip/#' + params
      $('#print').href = slip + '&layout=poster&print=1'
      $('#fullscreen').href = slip + '&fullscreen=1'
      const code = new QRCode(-1, 0)
      code.addData(guestLink)
      code.make()
      const canvas = $('canvas')
      canvas.width = canvas.height = (code.getModuleCount() + 8) * 8
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.fillStyle = '#142f2b'
      code.modules.forEach((row,y) => row.forEach((dark,x) => {
        if (dark) ctx.fillRect((x+4)*8,(y+4)*8,8,8)
      }))
    }
    $('strong').textContent = number(called)
    $('.stats span').textContent = status
    $('#next').disabled = !waiting
    $('#pause').textContent = paused ? 'Resume joins' : 'Pause joins'
    $('#pause').dataset.action = paused ? 'resume' : 'pause'
  } else if (ticket) {
    const ahead = ticket - called - 1
    const message = ticket === called ? 'Your turn! Head over now.' :
      ticket < called ? 'Your number has been called.' :
      ahead === 0 ? 'You’re next!' : ahead + (ahead === 1 ? ' person ahead' : ' people ahead')
    const now = stageOf(ticket, called)
    const headline = now === NEARLY ? 'You’re nearly up. ' + message : message
    if (isNews(stage, now)) {
      sound(now)
      $('#alert').textContent = headline
    }
    if (stage !== now && now >= TURN) turnOff()
    stage = now
    document.title = (now === TURN ? '🔔 Your turn! · ' : now === NEARLY ? '🔔 Nearly up · ' : now === PASSED ? 'Called · ' : ahead + ' ahead · ') + name
    const waits = now < TURN
    const awake = 'wakeLock' in navigator ? ' Your screen will stay awake.' : ''
    panel.innerHTML = `<div class="stats ${now === NEARLY ? 'nearly' : now === TURN ? 'turn' : ''}">Your ticket<strong>${number(ticket)}</strong>${now === NEARLY ? 'You’re nearly up<br>' : ''}${message}</div>
      <div>Now serving · ${number(called)}</div>${waits ? `
      <button class="alt" data-alerts>${alertsOn() ? '🔔 Alerts on · turn off' : '🔕 Turn on alerts'}</button>
      <small>${alertsOn() ? 'We’ll chime when you’re nearly up. Keep this page open with your sound on.' + awake : 'Turn on alerts for a chime when you’re nearly up. Keep this page open.'}</small>` : ''}`
  } else {
    const blocked = total >= 100 || paused
    panel.innerHTML = `<div class="stats">Now serving<strong>${number(called)}</strong>${status}</div>
    <button data-action="join" ${blocked ? 'disabled' : ''}>${total >= 100 ? 'All tickets issued' : paused ? 'Joining paused' : 'Take a ticket →'}</button>`
  }
}

panel.onclick = async event => {
  const button = event.target.closest('button')
  if (!button) return
  const {copy, action} = button.dataset
  if ('alerts' in button.dataset) {
    alertsOn() ? turnOff() : turnOn()
    render(state)
    return
  }
  if (action === 'join') turnOn()
  if (copy) {
    const link = copy === 'host' ? location.href : guestLink
    try {
      await navigator.clipboard.writeText(link)
      button.textContent = 'Copied!'
      setTimeout(() => button.textContent = copy === 'host' ? 'Copy private host link' : 'Copy guest link', 1500)
    } catch { prompt('Copy this link', link) }
  } else if (socket.readyState === 1 && (action !== 'end' || confirm('End this queue for everyone? This cannot be undone.'))) {
    button.disabled = true
    socket.send(JSON.stringify({action, called: state.called}))
    if (button.id === 'pause') button.disabled = false
  }
}

if (id) {
  $('#home').hidden = true
  $('#room').hidden = false
  if (!/^[a-f0-9-]{36}$/.test(id)) $('#live').textContent = 'Invalid queue link'
  else {
    token = key || crypto.randomUUID()
    if (!key) {
      try {
        token = localStorage.getItem(id) || token
        localStorage.setItem(id, token)
      } catch { $('#error').textContent = 'Storage unavailable. Refreshing will lose your ticket.' }
    }
    connect()
  }
}
