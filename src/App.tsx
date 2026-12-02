import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { TeamProvider } from "@/contexts/TeamContext";
import { AppGuard } from "@/components/guards/AppGuard";
import Index from "./pages/Index";
import Team from "./pages/Team";
import PlayerDetail from "./pages/PlayerDetail";
import TeamLines from "./pages/TeamLines";
import Games from "./pages/Games";
import GameDetail from "./pages/GameDetail";
import Stats from "./pages/Stats";
import Training from "./pages/Training";
import DrillDetail from "./pages/DrillDetail";
import TrainingSessionForm from "./pages/TrainingSessionForm";
import Playbook from "./pages/Playbook";
import PlayDetail from "./pages/PlayDetail";
import Development from "./pages/Development";
import TacticsBoard from "./pages/TacticsBoard";
import TeamSettings from "./pages/TeamSettings";
import TeamSetup from "./pages/TeamSetup";
import PlayerPortal from "./pages/PlayerPortal";
import NotFound from "./pages/NotFound";
import RPETrends from "./pages/RPETrends";
import ResetPassword from "./pages/ResetPassword";
import Landing from "./pages/Landing";
import Pricing from "./pages/Pricing";
import Billing from "./pages/Billing";
import BillingSuccess from "./pages/BillingSuccess";
import BillingCancel from "./pages/BillingCancel";
import VideoAnalysis from "./pages/VideoAnalysis";
import VideoSettings from "./pages/VideoSettings";
import GameVideo from "./pages/GameVideo";
import VideoTagging from "./pages/VideoTagging";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/" element={<Landing />} />
            <Route path="*" element={
              <TeamProvider>
                <AppGuard>
                  <Routes>
                    <Route path="/login" element={<Index />} />
                    <Route path="/team" element={<Team />} />
                    <Route path="/team/lines" element={<TeamLines />} />
                    <Route path="/team/:playerId" element={<PlayerDetail />} />
                    <Route path="/games" element={<Games />} />
                    <Route path="/games/:gameId" element={<GameDetail />} />
                    <Route path="/games/:gameId/video" element={<GameVideo />} />
                    <Route path="/games/:gameId/video/:videoId" element={<VideoTagging />} />
                    <Route path="/video" element={<VideoAnalysis />} />
                    <Route path="/video/settings" element={<VideoSettings />} />
                    <Route path="/stats" element={<Stats />} />
                    <Route path="/training" element={<Training />} />
                    <Route path="/training/session/:sessionId" element={<TrainingSessionForm />} />
                    <Route path="/training/drill/:drillId" element={<DrillDetail />} />
                    <Route path="/playbook" element={<Playbook />} />
                    <Route path="/playbook/:playId" element={<PlayDetail />} />
                    <Route path="/development" element={<Development />} />
                    <Route path="/tactics" element={<TacticsBoard />} />
                    <Route path="/settings" element={<TeamSettings />} />
                    <Route path="/pricing" element={<Pricing />} />
                    <Route path="/billing" element={<Billing />} />
                    <Route path="/billing/success" element={<BillingSuccess />} />
                    <Route path="/billing/cancel" element={<BillingCancel />} />
                    <Route path="/rpe" element={<RPETrends />} />
                    <Route path="/player-portal" element={<PlayerPortal />} />
                    <Route path="/team-setup" element={<TeamSetup />} />
                    <Route path="*" element={<NotFound />} />
                  </Routes>
                </AppGuard>
              </TeamProvider>
            } />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
