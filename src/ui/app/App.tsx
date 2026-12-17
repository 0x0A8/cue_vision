import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { RotateOverlay } from '../components/RotateOverlay.tsx';
import { UpdateToast } from '../components/UpdateToast.tsx';
import { HomeScreen } from '../screens/home/HomeScreen.tsx';

const router = createBrowserRouter([
  { path: '/', element: <HomeScreen /> },
  { path: '*', element: <Navigate to="/" replace /> },
]);

export function App() {
  return (
    <>
      <RouterProvider router={router} />
      <UpdateToast />
      <RotateOverlay />
    </>
  );
}
