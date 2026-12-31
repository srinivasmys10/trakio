import { Route, Routes } from 'react-router-dom'
import StrengthHome from './StrengthHome'
import StrengthSessionEditor from './StrengthSessionEditor'
import StrengthSessionDetail from './StrengthSessionDetail'
import StrengthTemplatesPage from './StrengthTemplatesPage'
import StrengthProgressPage from './StrengthProgressPage'
import ImportPage from './ImportPage'

export default function StrengthApp() {
  return (
    <Routes>
      <Route index element={<StrengthHome />} />
      <Route path="start" element={<StrengthSessionEditor />} />
      <Route path="session/:id" element={<StrengthSessionDetail />} />
      <Route path="edit/:id" element={<StrengthSessionEditor />} />
      <Route path="templates" element={<StrengthTemplatesPage />} />
      <Route path="progress" element={<StrengthProgressPage />} />
      <Route path="import" element={<ImportPage />} />
      <Route path="*" element={<StrengthHome />} />
    </Routes>
  )
}
