// /help/connect (routes.v1, SS13, SS29 per-route measurement): the connection tips on their own page — the R-04 link
// target. TopBar (AppShell) + the connect section as the page heading, nothing else. Lazy behind GateRoute like the
// other routes.
import { AppShell } from '../shell/AppShell';
import { HelpTopicBlock } from './HelpSection';

export default function HelpConnectPage() {
  return (
    <AppShell>
      <HelpTopicBlock topic="connect" level={1} />
    </AppShell>
  );
}
