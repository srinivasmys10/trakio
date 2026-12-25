import '../modes.css'
import './longgame.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { LongGameShell } from './LongGameShell'
import { LongGameTodayPage } from './LongGameTodayPage'
import { LongGameTimelinePage } from './LongGameTimelinePage'
import { LongGameDuePage } from './LongGameDuePage'
import { LongGameCampaignPage } from './LongGameCampaignPage'

export default function LongGameMode() {
  return (
    <Routes>
      <Route element={<LongGameShell />}>
        <Route index element={<LongGameTodayPage />} />
        <Route path="timeline" element={<LongGameTimelinePage />} />
        <Route path="due" element={<LongGameDuePage />} />
        <Route path="campaign" element={<LongGameCampaignPage />} />
        <Route path="*" element={<Navigate to="/longgame" replace />} />
      </Route>
    </Routes>
  )
}
