import '../modes.css'
import './atlas.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AtlasShell } from './AtlasShell'
import { AtlasCardioPage, AtlasMovementsPage, AtlasTodayPage, AtlasWeekPage } from './AtlasPages'

export default function AtlasMode() {
  return (
    <Routes>
      <Route element={<AtlasShell />}>
        <Route index element={<AtlasTodayPage />} />
        <Route path="week" element={<AtlasWeekPage />} />
        <Route path="movements" element={<AtlasMovementsPage />} />
        <Route path="cardio" element={<AtlasCardioPage />} />
        <Route path="*" element={<Navigate to="/atlas" replace />} />
      </Route>
    </Routes>
  )
}
