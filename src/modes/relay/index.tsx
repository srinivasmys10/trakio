import '../modes.css'
import './relay.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { RelayShell } from './RelayShell'
import { RelayTodayPage } from './RelayTodayPage'
import { RelayWeekPage } from './RelayWeekPage'
import { RelayPicksPage } from './RelayPicksPage'
import { RelayLongRunPage } from './RelayLongRunPage'

export default function RelayMode() {
  return (
    <Routes>
      <Route element={<RelayShell />}>
        <Route index element={<RelayTodayPage />} />
        <Route path="board" element={<RelayWeekPage />} />
        <Route path="picks" element={<RelayPicksPage />} />
        <Route path="longrun" element={<RelayLongRunPage />} />
        <Route path="*" element={<Navigate to="/relay" replace />} />
      </Route>
    </Routes>
  )
}
