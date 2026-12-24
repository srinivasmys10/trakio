import '../modes.css'
import './fieldlab.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { FieldLabShell } from './FieldLabShell'
import { FieldLabTodayPage } from './FieldLabTodayPage'
import { FieldLabProtocolPage } from './FieldLabProtocolPage'
import { FieldLabArmoryPage } from './FieldLabArmoryPage'
import { FieldLabTrialsPage } from './FieldLabTrialsPage'

export default function FieldLabMode() {
  return (
    <Routes>
      <Route element={<FieldLabShell />}>
        <Route index element={<FieldLabTodayPage />} />
        <Route path="protocol" element={<FieldLabProtocolPage />} />
        <Route path="armory" element={<FieldLabArmoryPage />} />
        <Route path="trials" element={<FieldLabTrialsPage />} />
        <Route path="*" element={<Navigate to="/fieldlab" replace />} />
      </Route>
    </Routes>
  )
}
