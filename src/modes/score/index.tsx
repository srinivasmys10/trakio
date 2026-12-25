import '../modes.css'
import './score.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { ScoreShell } from './ScoreShell'
import { ScoreFencePage, ScoreGetawayPage, ScoreTodayPage, ScoreWeekPage } from './ScorePages'

export default function ScoreMode() {
  return (
    <Routes>
      <Route element={<ScoreShell />}>
        <Route index element={<ScoreTodayPage />} />
        <Route path="wall" element={<ScoreWeekPage />} />
        <Route path="fence" element={<ScoreFencePage />} />
        <Route path="getaway" element={<ScoreGetawayPage />} />
        <Route path="*" element={<Navigate to="/score" replace />} />
      </Route>
    </Routes>
  )
}
