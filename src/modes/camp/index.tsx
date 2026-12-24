import '../modes.css'
import './camp.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { CampShell } from './CampShell'
import { CampLibraryPage, CampRunningPage, CampTodayPage, CampWeekPage } from './CampPages'

export default function CampMode() {
  return (
    <Routes>
      <Route element={<CampShell />}>
        <Route index element={<CampTodayPage />} />
        <Route path="ascent" element={<CampWeekPage />} />
        <Route path="outfitter" element={<CampLibraryPage />} />
        <Route path="valley" element={<CampRunningPage />} />
        <Route path="*" element={<Navigate to="/camp" replace />} />
      </Route>
    </Routes>
  )
}
