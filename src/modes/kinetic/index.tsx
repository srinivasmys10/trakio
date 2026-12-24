import '../modes.css'
import './kinetic.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { KineticShell } from './KineticShell'
import { KineticLibraryPage, KineticRunningPage, KineticTodayPage, KineticWeekPage } from './KineticPages'

export default function KineticMode() {
  return (
    <Routes>
      <Route element={<KineticShell />}>
        <Route index element={<KineticTodayPage />} />
        <Route path="week" element={<KineticWeekPage />} />
        <Route path="library" element={<KineticLibraryPage />} />
        <Route path="running" element={<KineticRunningPage />} />
        <Route path="*" element={<Navigate to="/kinetic" replace />} />
      </Route>
    </Routes>
  )
}
