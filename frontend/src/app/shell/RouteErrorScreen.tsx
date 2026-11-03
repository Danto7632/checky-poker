// The routes' errorElement: a gated screen whose chunk did not load gets X-01 "This screen didn't load" (O-6,
// lazy-screens.tsx ScreenLoadError); anything else keeps the boot failure screen (BootErrorScreen).
// Try again re-imports that screen and, once it is there, navigates to the same location: the router's error boundary
// resets on a location change and renders the route again with a fresh lazy component.
import { useLocation, useNavigate, useRouteError } from 'react-router';
import { isScreenLoadError, retryScreen } from '../lazy-screens';
import { BootErrorScreen } from './BootErrorScreen';
import { LoadFailScreen } from './LoadFailScreen';

export function RouteErrorScreen() {
  const error = useRouteError();
  const navigate = useNavigate();
  const location = useLocation();
  if (!isScreenLoadError(error)) return <BootErrorScreen />;
  const retry = async () => {
    await retryScreen(error.screen);
    await navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: location.state as unknown });
  };
  return <LoadFailScreen onRetry={retry} onHome={() => void navigate('/app')} />;
}
