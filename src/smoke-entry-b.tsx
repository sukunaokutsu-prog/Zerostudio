// @ts-nocheck
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createRouter } from '@tanstack/react-router';
import { routeTree } from './routeTree.gen';
import { signUp, logIn } from './store/zeroStore';

class Boundary {
  constructor(props) { this.props = props; this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) {
    (window).__ZERO_ERROR__ = error.stack || error.message;
  }
  render() {
    const C = this.props.__ctor_dummy__; // unused
    void C;
    if (this.state.error) {
      return <pre style={{ padding: 20, whiteSpace: 'pre-wrap', color: '#fff' }}>{String(this.state.error.stack)}</pre>;
    }
    return this.props.children;
  }
}

const router = createRouter({
  routeTree,
  defaultPreload: false,
  scrollRestoration: false,
  defaultErrorComponent: ({ error }) => {
    (window).__ZERO_ERROR__ = String(error?.stack || error);
    return <pre style={{ padding: 20, whiteSpace: 'pre-wrap', color: '#fff' }}>{String(error?.stack || error)}</pre>;
  },
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

const root = createRoot(document.getElementById('root')!);
root.render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);

const w = window as unknown as {
  __ZERO_FLOW__: (steps: string[]) => Promise<unknown>;
  __ZERO_ERROR__?: string;
};

w.__ZERO_FLOW__ = async (steps: string[]) => {
  try {
    await signUp({ username: 'zerotest', displayName: 'ZERO Test', password: 'testpass123' });
  } catch {
    try {
      await logIn('zerotest', 'testpass123');
    } catch (e) {
      w.__ZERO_ERROR__ = 'auth failed: ' + String((e as Error)?.stack || e);
    }
  }
  await new Promise((r) => setTimeout(r, 800));
  const results: string[] = [];
  for (const step of steps) {
    w.__ZERO_ERROR__ = undefined;
    try {
      await router.navigate({ to: step as never });
      await new Promise((r) => setTimeout(r, 700));
      const body = document.body.innerHTML;
      const ok = !w.__ZERO_ERROR__;
      results.push(`${step} => ${ok ? 'OK' : 'ERROR'} len=${body.length}`);
      if (!ok) results.push('   ' + String(w.__ZERO_ERROR__).slice(0, 600));
    } catch (e) {
      results.push(`${step} => NAV-THROW ${String((e as Error)?.stack || e).slice(0, 600)}`);
    }
  }
  return results;
};
