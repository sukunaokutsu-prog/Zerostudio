import { useEffect, useState } from 'react';
import { createRootRoute, Outlet, useLocation } from '@tanstack/react-router';
import { TopBar } from '../components/TopBar';
import { BottomNav } from '../components/BottomNav';
import { NotificationIsland } from '../components/NotificationIsland';
import { Composer } from '../components/Composer';
import { useSession, bindMeshSync, drainDeadDrops } from '../store/zeroStore';
import { initNotificationChannels } from '../fabric/fabric-push';

export const Route = createRootRoute({
  component: RootComponent,
});

function RootComponent() {
  const session = useSession();
  const location = useLocation();
  const [composeOpen, setComposeOpen] = useState(false);
  const isAuth = location.pathname.startsWith('/auth');

  useEffect(() => {
    bindMeshSync();
    void initNotificationChannels();
    const onCompose = () => setComposeOpen(true);
    window.addEventListener('zero:compose', onCompose);
    const pending = drainDeadDrops();
    if (pending > 0) {
      window.dispatchEvent(new CustomEvent('zero:toast', { detail: `${pending} offline message(s) delivered` }));
    }
    return () => window.removeEventListener('zero:compose', onCompose);
  }, []);

  return (
    <div className="min-h-dvh bg-obsidian text-white">
      <NotificationIsland />
      {!isAuth ? <TopBar /> : null}
      <main className={`mx-auto max-w-xl ${!isAuth ? 'pb-20' : ''}`}>
        <Outlet />
      </main>
      {!isAuth ? <BottomNav onCompose={() => setComposeOpen(true)} /> : null}
      <Composer open={composeOpen && !!session} onClose={() => setComposeOpen(false)} />
    </div>
  );
}
