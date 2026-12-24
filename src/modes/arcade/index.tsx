import '../modes.css'
import './arcade.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { ArcadeShell } from './ArcadeShell'
import { ArcadeCampaignPage, ArcadeCodexPage, ArcadeRunsPage, ArcadeTodayPage } from './ArcadePages'

export default function ArcadeMode() {
  return (
    <Routes>
      <Route element={<ArcadeShell />}>
        <Route index element={<ArcadeTodayPage />} />
        <Route path="campaign" element={<ArcadeCampaignPage />} />
        <Route path="codex" element={<ArcadeCodexPage />} />
        <Route path="runs" element={<ArcadeRunsPage />} />
        <Route path="*" element={<Navigate to="/arcade" replace />} />
      </Route>
    </Routes>
  )
}
