import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Shell } from './app/Shell'
import { OverviewPage } from './pages/OverviewPage'
import { OutagesPage } from './pages/OutagesPage'
import { PlanningPage } from './pages/PlanningPage'
import { BriefsPage } from './pages/BriefsPage'
import { ArchitecturePage } from './pages/ArchitecturePage'
import { CommandWall } from './pages/CommandWall'
import { ExecutivePack } from './pages/ExecutivePack'
import { ExpertsHome } from './pages/ExpertsHome'
import { ExpertIntro } from './pages/ExpertIntro'
import { ExpertWorkspace } from './pages/ExpertWorkspace'

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<ExpertsHome />} />
          <Route path="overview" element={<OverviewPage />} />
          <Route path="experts/:expertId" element={<ExpertIntro />} />
          <Route path="experts/:expertId/chat" element={<ExpertWorkspace />} />
          <Route path="outages" element={<OutagesPage />} />
          <Route path="planning" element={<PlanningPage />} />
          <Route path="briefs" element={<BriefsPage />} />
          <Route path="architecture" element={<ArchitecturePage />} />
          <Route path="wall" element={<CommandWall />} />
          <Route path="pack" element={<ExecutivePack />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  )
}
