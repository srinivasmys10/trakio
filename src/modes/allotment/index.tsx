import '../modes.css'
import './allotment.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AllotmentShell } from './AllotmentShell'
import { AllotmentLibraryPage, AllotmentRunningPage, AllotmentTodayPage, AllotmentWeekPage } from './AllotmentPages'

export default function AllotmentMode() {
  return (
    <Routes>
      <Route element={<AllotmentShell />}>
        <Route index element={<AllotmentTodayPage />} />
        <Route path="plots" element={<AllotmentWeekPage />} />
        <Route path="seeds" element={<AllotmentLibraryPage />} />
        <Route path="watercourse" element={<AllotmentRunningPage />} />
        <Route path="*" element={<Navigate to="/allotment" replace />} />
      </Route>
    </Routes>
  )
}
