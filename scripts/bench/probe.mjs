// Runs in the page before any of its scripts (Page.addScriptToEvaluateOnNewDocument).
//
// ready:        the planner's day cards exist in the DOM and two animation
//               frames have passed (same definition as PERFORMANCE.md).
// interactive:  the first time a click on a day card's expand button actually
//               changes that same button. Before React has mounted (for
//               example while a saved snapshot is showing) clicks do nothing,
//               so this measures when a real tap would first work.
// snapshot:     whether the saved last-screen snapshot was painted.
export const PROBE_SOURCE = `(() => {
  const SECTION = 'section.day-section'
  const out = { ready: null, interactive: null, snapshot: false }
  let finish
  window.__benchDone = new Promise(resolve => { finish = resolve })
  const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  const button = () => {
    const section = document.querySelector(SECTION)
    return section ? section.querySelector('button[aria-expanded]') : null
  }
  const startProbe = () => {
    const deadline = performance.now() + 15000
    let pending = null
    const tick = () => {
      if (pending) {
        if (pending.el.isConnected && pending.el.getAttribute('aria-expanded') !== pending.before) {
          out.interactive = pending.at
          pending.el.click() // put the day back as it was
          finish(out)
          return
        }
        pending = null
      }
      const el = button()
      if (el) {
        const before = el.getAttribute('aria-expanded')
        const at = performance.now()
        el.click()
        pending = { el, before, at }
      }
      if (performance.now() > deadline) { finish(out); return }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
  const onReady = async () => {
    await frames()
    out.ready = performance.now()
    out.snapshot = Boolean(document.querySelector('#root > [data-snapshot]'))
    startProbe()
  }
  if (document.querySelector(SECTION)) { onReady(); return }
  const observer = new MutationObserver(() => {
    if (document.querySelector(SECTION)) { observer.disconnect(); onReady() }
  })
  observer.observe(document, { childList: true, subtree: true })
  setTimeout(() => finish(out), 20000)
})()`
