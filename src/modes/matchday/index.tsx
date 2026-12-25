import '../modes.css'
import './matchday.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { MatchdayShell } from './MatchdayShell'
import {
  MatchdayCommentaryPage, MatchdayFixturesPage, MatchdayTodayPage, MatchdayTransfersPage,
} from './MatchdayPages'

export default function MatchdayMode() {
  return (
    <Routes>
      <Route element={<MatchdayShell />}>
        <Route index element={<MatchdayTodayPage />} />
        <Route path="fixtures" element={<MatchdayFixturesPage />} />
        <Route path="transfers" element={<MatchdayTransfersPage />} />
        <Route path="commentary" element={<MatchdayCommentaryPage />} />
        <Route path="*" element={<Navigate to="/matchday" replace />} />
      </Route>
    </Routes>
  )
}
