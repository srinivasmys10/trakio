import '../modes.css'
import './microclimate.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { MicroclimateShell } from './MicroclimateShell'
import {
  MicroclimateLibraryPage, MicroclimateRunningPage, MicroclimateTodayPage, MicroclimateWeekPage,
} from './MicroclimatePages'

export default function MicroclimateMode() {
  return (
    <Routes>
      <Route element={<MicroclimateShell />}>
        <Route index element={<MicroclimateTodayPage />} />
        <Route path="forecast" element={<MicroclimateWeekPage />} />
        <Route path="guide" element={<MicroclimateLibraryPage />} />
        <Route path="track" element={<MicroclimateRunningPage />} />
        <Route path="*" element={<Navigate to="/microclimate" replace />} />
      </Route>
    </Routes>
  )
}
