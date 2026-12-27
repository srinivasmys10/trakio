import { useNavigate } from 'react-router-dom'
import Icon from '../../components/Icon'
import '../running/detail/runDetail.css'

// ─── /help/recording — "Recording runs" (M11) ─────────────────────────────────
// What users need to know to get accurate, complete runs on each platform.

const SECTIONS: { title: string; items: string[] }[] = [
  {
    title: 'Phone app or browser?',
    items: [
      'Android and iPhone apps keep recording with the screen locked and the phone in your pocket. Android shows a notification; iPhone shows the location indicator.',
      'In a phone browser, keep Trakio open and the screen on: browsers stop GPS when the screen locks. Time with the screen off is shown as a gap and never guessed.',
      'Computers find their location from Wi-Fi, which is too rough for a run, so recording is blocked there. Everything else works.',
    ],
  },
  {
    title: 'Precise location',
    items: [
      'Trakio needs precise location while you record. Approximate location can be kilometres out, so recording won’t start with it.',
      'Choose “While using the app”. Trakio never asks for “Allow all the time” and never uses location when you’re not recording.',
      'Wait for “GPS ready” before you start, ideally outdoors with a clear view of the sky.',
    ],
  },
  {
    title: 'Battery settings (Android)',
    items: [
      'Some phones (Samsung, Xiaomi, OnePlus, Huawei, vivo and others) close apps in the background to save battery, even while recording. The record screen shows the setting to change for your phone.',
      'If a run stops early, Trakio offers to recover it the next time you open the app; the time it was closed isn’t counted.',
    ],
  },
  {
    title: 'Accuracy',
    items: [
      'Distance is measured from GPS with jitter filtering, so standing still doesn’t add distance and pauses aren’t counted.',
      'Tall buildings and dense trees reduce accuracy. Lost signal is shown as a gap in the route, never a straight line.',
      'Elevation uses the barometer when your phone has one.',
    ],
  },
  {
    title: 'Your data',
    items: [
      'Routes are saved to your account so they appear on your other devices. Exports and images are made on your phone and never uploaded.',
      'Routes can show where you live or work: leave the map out of images, and start and finish away from home if you share them.',
      'Google Health (Android) is optional: you choose whether Trakio saves runs there and whether it reads runs from other apps.',
    ],
  },
]

export default function RecordingHelpPage() {
  const navigate = useNavigate()
  return (
    <div className="rd-page">
      <header className="rd-header">
        <button type="button" className="rd-back" onClick={() => navigate(-1)} aria-label="Back"><Icon name="arrow-left" size={20} /></button>
        <div className="rd-header__text"><h1 className="rd-title">Recording runs</h1></div>
      </header>
      <main id="main-content" tabIndex={-1} className="rd-main">
        {SECTIONS.map(section => (
          <section key={section.title} className="rd-card" aria-label={section.title}>
            <h2 className="rd-h2">{section.title}</h2>
            <ul className="rd-import-list">{section.items.map(item => <li key={item}>{item}</li>)}</ul>
          </section>
        ))}
      </main>
    </div>
  )
}
