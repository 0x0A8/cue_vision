import { useEffect } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { RotateOverlay } from '../components/RotateOverlay.tsx';
import { UpdateToast } from '../components/UpdateToast.tsx';
import { HomeScreen } from '../screens/home/HomeScreen.tsx';
import { MarkersScreen } from '../screens/markers/MarkersScreen.tsx';
import { CalibrateScreen } from '../screens/calibrate/CalibrateScreen.tsx';
import { PlayersScreen } from '../screens/players/PlayersScreen.tsx';
import { NewSessionScreen } from '../screens/session/NewSessionScreen.tsx';
import { PlayScreen } from '../screens/play/PlayScreen.tsx';
import { SimScreen } from '../screens/sim/SimScreen.tsx';
import { ReviewScreen } from '../screens/review/ReviewScreen.tsx';
import { StatsScreen } from '../screens/stats/StatsScreen.tsx';
import { SettingsScreen } from '../screens/settings/SettingsScreen.tsx';
import { usePlayers } from './stores/players.ts';
import { useSession } from './stores/session.ts';
import { useSettings } from './stores/settings.ts';

const router = createBrowserRouter([
  { path: '/', element: <HomeScreen /> },
  { path: '/sim', element: <SimScreen /> },
  { path: '/new', element: <NewSessionScreen /> },
  { path: '/play', element: <PlayScreen /> },
  { path: '/stats', element: <StatsScreen /> },
  { path: '/review', element: <ReviewScreen /> },
  { path: '/players', element: <PlayersScreen /> },
  { path: '/settings', element: <SettingsScreen /> },
  { path: '/markers', element: <MarkersScreen /> },
  { path: '/calibrate', element: <CalibrateScreen /> },
  { path: '*', element: <Navigate to="/" replace /> },
]);

export function App() {
  const loadSettings = useSettings((s) => s.load);
  const loadPlayers = usePlayers((s) => s.load);
  const resume = useSession((s) => s.resume);
  useEffect(() => {
    void loadSettings();
    void loadPlayers();
    void resume();
  }, [loadSettings, loadPlayers, resume]);
  return (
    <>
      <RouterProvider router={router} />
      <UpdateToast />
      <RotateOverlay />
    </>
  );
}
