import { useCallback, useEffect, useState } from 'react';
import type { AppRoute } from '@/types/navigation';

function resolveRouteFromLocation(): AppRoute {
  const path = window.location.pathname.toLowerCase();
  if (path === '/studio' || path.endsWith('/studio')) {
    return '/studio';
  }
  return '/';
}

export function useRoute() {
  const [route, setRoute] = useState<AppRoute>(() => resolveRouteFromLocation());

  useEffect(() => {
    const handlePopState = () => {
      setRoute(resolveRouteFromLocation());
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((nextRoute: AppRoute) => {
    if (window.location.pathname !== nextRoute) {
      window.history.pushState({ route: nextRoute }, '', nextRoute);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  return { route, navigate };
}
