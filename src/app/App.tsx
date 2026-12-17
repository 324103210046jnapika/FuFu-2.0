import { lazy, Suspense } from 'react';
import { LandingPage } from '@/features/landing/LandingPage';
import { useRoute } from '@/hooks/useRoute';

const StudioPage = lazy(() =>
  import('@/features/studio/StudioPage').then((mod) => ({
    default: mod.StudioPage,
  })),
);

function StudioLoadingShell() {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        background: 'var(--color-bg-void)',
        color: 'var(--color-text-secondary)',
        fontFamily: 'var(--font-sans)',
        fontSize: '0.875rem',
        letterSpacing: '0.02em',
      }}
    >
      Preparing glass studio…
    </div>
  );
}

export function App() {
  const { route, navigate } = useRoute();

  return (
    <>
      <div className="ambient-backdrop" aria-hidden="true" />
      {route === '/studio' ? (
        <Suspense fallback={<StudioLoadingShell />}>
          <StudioPage onExitStudio={() => navigate('/')} />
        </Suspense>
      ) : (
        <LandingPage onEnterStudio={() => navigate('/studio')} />
      )}
    </>
  );
}

export default App;
