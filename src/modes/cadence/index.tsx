import '../modes.css'
import './cadence.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { CadenceShell } from './CadenceShell'
import { CadenceLibraryPage, CadenceRunningPage, CadenceTodayPage, CadenceWeekPage } from './CadencePages'

export default function CadenceMode() {
  return (
    <Routes>
      <Route element={<CadenceShell />}>
        <Route index element={<CadenceTodayPage />} />
        <Route path="score" element={<CadenceWeekPage />} />
        <Route path="motifs" element={<CadenceLibraryPage />} />
        <Route path="movement" element={<CadenceRunningPage />} />
        <Route path="*" element={<Navigate to="/cadence" replace />} />
      </Route>
    </Routes>
  )
}
