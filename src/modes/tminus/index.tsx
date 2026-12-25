import '../modes.css'
import './tminus.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { TminusShell } from './TminusShell'
import {
  TminusFlightPlanPage, TminusSystemsPage, TminusTelemetryPage, TminusTodayPage,
} from './TminusPages'

export default function TminusMode() {
  return (
    <Routes>
      <Route element={<TminusShell />}>
        <Route index element={<TminusTodayPage />} />
        <Route path="flightplan" element={<TminusFlightPlanPage />} />
        <Route path="systems" element={<TminusSystemsPage />} />
        <Route path="telemetry" element={<TminusTelemetryPage />} />
        <Route path="*" element={<Navigate to="/tminus" replace />} />
      </Route>
    </Routes>
  )
}
