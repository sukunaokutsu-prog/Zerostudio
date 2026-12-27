import { useEffect } from 'react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useSession } from '../store/zeroStore';

export const Route = createFileRoute('/')({
  component: Index,
});

function Index() {
  const session = useSession();
  const navigate = useNavigate();

  useEffect(() => {
    navigate({ to: session ? '/home' : '/auth', replace: true });
  }, [session, navigate]);

  return null;
}
