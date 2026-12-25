import '../modes.css'
import './loom.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { LoomShell } from './LoomShell'
import { LoomLibraryPage, LoomRunningPage, LoomTodayPage, LoomWeekPage } from './LoomPages'

export default function LoomMode() {
  return (
    <Routes>
      <Route element={<LoomShell />}>
        <Route index element={<LoomTodayPage />} />
        <Route path="cloth" element={<LoomWeekPage />} />
        <Route path="threads" element={<LoomLibraryPage />} />
        <Route path="runner" element={<LoomRunningPage />} />
        <Route path="*" element={<Navigate to="/loom" replace />} />
      </Route>
    </Routes>
  )
}
