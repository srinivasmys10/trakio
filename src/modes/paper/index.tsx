import '../modes.css'
import './paper.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { PaperShell } from './PaperShell'
import { PaperIndexPage, PaperRoadPage, PaperTodayPage, PaperWeekPage } from './PaperPages'

export default function PaperMode() {
  return (
    <Routes>
      <Route element={<PaperShell />}>
        <Route index element={<PaperTodayPage />} />
        <Route path="week" element={<PaperWeekPage />} />
        <Route path="index" element={<PaperIndexPage />} />
        <Route path="road" element={<PaperRoadPage />} />
        <Route path="*" element={<Navigate to="/paper" replace />} />
      </Route>
    </Routes>
  )
}
