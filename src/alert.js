// Tells a waiting guest when they are nearly up, and again when it is their turn.
export const NEAR = 2 // people ahead

export const WAITING = 0, NEARLY = 1, TURN = 2, PASSED = 3

export function stageOf(ticket, called) {
  const ahead = ticket - called - 1
  return ahead > NEAR ? WAITING : ahead >= 0 ? NEARLY : ahead === -1 ? TURN : PASSED
}

// Only moving forward is news. The first look at a ticket (null) is not: the
// guest has just taken it or reopened the page, and can see where they are.
export const isNews = (before, now) => before !== null && now > before

let audio = null, lock = null, on = false
export const alertsOn = () => on

// Browsers only allow sound after a tap, so call this from a click.
export function turnOn() {
  on = true
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)()
    audio.resume()
  } catch { /* no sound here; vibration and colour still work */ }
  chime([660], .12)
  stayAwake()
}

export function turnOff() {
  on = false
  lock?.release().catch(() => {})
  lock = null
}

// Phones pause a page once the screen locks, and a paused page cannot alert.
async function stayAwake() {
  if (!on || document.hidden || (lock && !lock.released)) return
  try { lock = await navigator.wakeLock.request('screen') } catch { /* unsupported, or low battery */ }
  if (!on) turnOff()
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
  if (on && !document.hidden) { audio?.resume(); stayAwake() }
})

export function sound(stage) {
  if (!on) return
  if (stage === NEARLY) {
    chime([660, 880], .3)
    navigator.vibrate?.([200, 100, 200])
  } else {
    chime([660, 880, 1100, 0, 660, 880, 1100], .4)
    navigator.vibrate?.([400, 150, 400, 150, 400])
  }
}

function chime(notes, volume) {
  if (!audio) return
  notes.forEach((pitch, i) => {
    if (!pitch) return
    const at = audio.currentTime + i * .22
    const note = audio.createOscillator(), level = audio.createGain()
    note.frequency.value = pitch
    level.gain.setValueAtTime(volume, at)
    level.gain.exponentialRampToValueAtTime(.001, at + .4)
    note.connect(level).connect(audio.destination)
    note.start(at)
    note.stop(at + .4)
  })
}
