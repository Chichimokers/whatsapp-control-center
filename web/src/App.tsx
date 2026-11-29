import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ToastProvider } from './components/Toasts'
import { Layout } from './components/Layout'
import { Dashboard } from './pages/Dashboard'
import { WhatsAppPage } from './pages/WhatsAppPage'
import { GroupsPage } from './pages/GroupsPage'
import { PostsPage } from './pages/PostsPage'
import { StatusPage } from './pages/StatusPage'
import { CampaignsPage } from './pages/CampaignsPage'
import { CalendarPage } from './pages/CalendarPage'
import { MediaPage } from './pages/MediaPage'
import { HistoryPage } from './pages/HistoryPage'
import { SettingsPage } from './pages/SettingsPage'
import { AiDashboardPage } from './pages/ai/AiDashboardPage'
import { AiProductsPage } from './pages/ai/AiProductsPage'
import { AiConversationsPage } from './pages/ai/AiConversationsPage'
import { AiSettingsPage } from './pages/ai/AiSettingsPage'

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
      <Layout>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/whatsapp" element={<WhatsAppPage />} />
          <Route path="/grupos" element={<GroupsPage />} />
          <Route path="/publicaciones" element={<PostsPage />} />
          <Route path="/estados" element={<StatusPage />} />
          <Route path="/campanas" element={<CampaignsPage />} />
          <Route path="/calendario" element={<CalendarPage />} />
          <Route path="/biblioteca" element={<MediaPage />} />
          <Route path="/historial" element={<HistoryPage />} />
          <Route path="/configuracion" element={<SettingsPage />} />
          <Route path="/ai" element={<AiDashboardPage />} />
          <Route path="/ai/productos" element={<AiProductsPage />} />
          <Route path="/ai/conversaciones" element={<AiConversationsPage />} />
          <Route path="/ai/configuracion" element={<AiSettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
      </ToastProvider>
    </BrowserRouter>
  )
}
