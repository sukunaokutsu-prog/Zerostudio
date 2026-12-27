import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createRouter } from '@tanstack/react-router';
import { routeTree } from './routeTree.gen';
import { Component, type ReactNode } from 'react';

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) {
    (window as unknown as { __ZERO_ERROR__: string }).__ZERO_ERROR__ = error.stack || error.message;
  }
  render() {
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
  defaultErrorComponent: ({ error }: { error: unknown }) => {
    (window as unknown as { __ZERO_ERROR__?: string }).__ZERO_ERROR__ = String(
      (error as Error)?.stack || error
    );
    return <pre style={{ padding: 20, whiteSpace: 'pre-wrap', color: '#fff' }}>{String((error as Error)?.stack || error)}</pre>;
  },
});
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boundary>
      <RouterProvider router={router} />
    </Boundary>
  </StrictMode>
);
