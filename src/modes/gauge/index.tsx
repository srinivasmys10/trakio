import '../modes.css'
import './gauge.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { GaugeShell } from './GaugeShell'
import { GaugeLibraryPage, GaugeRunningPage, GaugeTodayPage, GaugeWeekPage } from './GaugePages'

export default function GaugeMode() {
  return (
    <Routes>
      <Route element={<GaugeShell />}>
        <Route index element={<GaugeTodayPage />} />
        <Route path="load" element={<GaugeWeekPage />} />
        <Route path="recovery" element={<GaugeLibraryPage />} />
        <Route path="stress" element={<GaugeRunningPage />} />
        <Route path="*" element={<Navigate to="/gauge" replace />} />
      </Route>
    </Routes>
  )
}
