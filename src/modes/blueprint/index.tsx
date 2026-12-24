import '../modes.css'
import './blueprint.css'
import { Navigate, Route, Routes } from 'react-router-dom'
import { BlueprintShell } from './BlueprintShell'
import { BlueprintArrangementPage, BlueprintAssemblyPage, BlueprintPartsPage, BlueprintRoutePage } from './BlueprintPages'

export default function BlueprintMode() {
  return (
    <Routes>
      <Route element={<BlueprintShell />}>
        <Route index element={<BlueprintAssemblyPage />} />
        <Route path="arrangement" element={<BlueprintArrangementPage />} />
        <Route path="parts" element={<BlueprintPartsPage />} />
        <Route path="route" element={<BlueprintRoutePage />} />
        <Route path="*" element={<Navigate to="/blueprint" replace />} />
      </Route>
    </Routes>
  )
}
