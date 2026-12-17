import { useEffect } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { RotateOverlay } from '../components/RotateOverlay.tsx';
import { UpdateToast } from '../components/UpdateToast.tsx';
import { HomeScreen } from '../screens/home/HomeScreen.tsx';
import { MarkersScreen } from '../screens/markers/MarkersScreen.tsx';
import { PlayersScreen } from '../screens/players/PlayersScreen.tsx';
import { SimScreen } from '../screens/sim/SimScreen.tsx';
import { SettingsScreen } from '../screens/settings/SettingsScreen.tsx';
import { usePlayers } from './stores/players.ts';
import { useSettings } from './stores/settings.ts';

const router = createBrowserRouter([
  { path: '/', element: <HomeScreen /> },
  { path: '/sim', element: <SimScreen /> },
  { path: '/players', element: <PlayersScreen /> },
  { path: '/settings', element: <SettingsScreen /> },
  { path: '/markers', element: <MarkersScreen /> },
  { path: '*', element: <Navigate to="/" replace /> },
]);

export function App() {
  const loadSettings = useSettings((s) => s.load);
  const loadPlayers = usePlayers((s) => s.load);
  useEffect(() => {
    void loadSettings();
    void loadPlayers();
  }, [loadSettings, loadPlayers]);
  return (
    <>
      <RouterProvider router={router} />
      <UpdateToast />
      <RotateOverlay />
    </>
  );
}
