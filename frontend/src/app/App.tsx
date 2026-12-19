// App root: boot error boundary -> services (composition root, profile, language, i18n) -> tooltip provider ->
// the tab's friend-room session (outlives route changes, room/TableSessionProvider) -> router + toasts, and the
// listener that brings this tab back to /app when any tab deletes everything (shell/WipeListener, R3-L8).
import { RouterProvider } from 'react-router';
import { getAppServices } from './composition';
import { router } from './routes';
import { BootErrorBoundary } from './shell/BootErrorScreen';
import { TableSessionProvider } from './room/TableSessionProvider';
import { ServicesProvider } from './shell/ServicesProvider';
import { WipeListener } from './shell/WipeListener';
import { Toaster } from './ui/Toast';
import { TooltipProvider } from './ui/Tooltip';

export default function App() {
  return (
    <BootErrorBoundary>
      <ServicesProvider services={getAppServices()}>
        <TooltipProvider>
          <TableSessionProvider>
            <RouterProvider router={router} />
          </TableSessionProvider>
          <Toaster />
        </TooltipProvider>
        <WipeListener />
      </ServicesProvider>
    </BootErrorBoundary>
  );
}
