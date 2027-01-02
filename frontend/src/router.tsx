import {
  Navigate,
  Outlet,
  createRootRoute,
  createRoute,
  createRouter,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";
import { AuthPage, sanitizeRedirectPath } from "./routes/auth";
import { EventsPage } from "./routes/events";
import { EventsAllPage } from "./routes/eventsAll";
import { CoverageMapPage } from "./routes/index";
import { PoliciesPage } from "./routes/policies";
import {
  V2WorkspaceProvider,
  useV2Workspace,
} from "./state/v2WorkspaceState";

function readInitialDevDemoFlag(): boolean {
  if (!import.meta.env.DEV || typeof window === "undefined") {
    return false;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get("dev_demo") === "1";
  } catch {
    return false;
  }
}

export function RequireAuthOrTour({
  children,
}: {
  readonly children: ReactNode;
}) {
  const { authToken, isTourActive, isDemoMode, isAuthChecking } = useV2Workspace();
  const navigate = useNavigate();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const searchStr = useRouterState({
    select: (state) => state.location.searchStr ?? "",
  });
  const isAllowed = Boolean(authToken || isTourActive || isDemoMode);
  const redirectedFromRef = useRef<string | null>(null);

  useEffect(() => {
    if (isAllowed || isAuthChecking) {
      redirectedFromRef.current = null;
      return;
    }
    if (pathname === "/auth") {
      return;
    }
    const targetPath = sanitizeRedirectPath(`${pathname}${searchStr}`);
    if (redirectedFromRef.current === targetPath) {
      return;
    }
    redirectedFromRef.current = targetPath;
    void navigate({
      to: "/auth",
      search: targetPath !== "/" ? { redirectTo: targetPath } : {},
      replace: true,
    });
  }, [isAllowed, isAuthChecking, pathname, searchStr, navigate]);

  if (isAuthChecking) return <p role="status">正在確認登入狀態…</p>;
  if (!isAllowed) {
    return null;
  }

  return <>{children}</>;
}

const rootRoute = createRootRoute({
  component: function RootLayout() {
    return (
      <V2WorkspaceProvider initialDemoMode={readInitialDevDemoFlag() || undefined}>
        <Outlet />
      </V2WorkspaceProvider>
    );
  },
});

const authRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/auth",
  validateSearch: (
    search: Record<string, unknown>,
  ): { readonly redirectTo?: string; readonly error?: string } => ({
    ...(typeof search.redirectTo === "string"
      ? { redirectTo: sanitizeRedirectPath(search.redirectTo) } : {}),
    ...(typeof search.error === "string" ? { error: search.error } : {}),
  }),
  component: AuthPage,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: function HomeRoute() {
    return (
      <RequireAuthOrTour>
        <CoverageMapPage showAppNav />
      </RequireAuthOrTour>
    );
  },
});

const eventsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/events",
  component: function EventsRoute() {
    return (
      <RequireAuthOrTour>
        <EventsPage />
      </RequireAuthOrTour>
    );
  },
});

const eventsAllRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/events/all",
  component: function EventsAllRoute() {
    return (
      <RequireAuthOrTour>
        <EventsAllPage />
      </RequireAuthOrTour>
    );
  },
});

const policiesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/policies",
  component: function PoliciesRoute() {
    return (
      <RequireAuthOrTour>
        <PoliciesPage />
      </RequireAuthOrTour>
    );
  },
});

const legacyClausesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/clauses",
  component: function LegacyClausesRedirect() {
    return <Navigate to="/policies" replace />;
  },
});

const routeTree = rootRoute.addChildren([
  authRoute,
  indexRoute,
  eventsRoute,
  eventsAllRoute,
  policiesRoute,
  legacyClausesRoute,
]);

export const router = createRouter({
  routeTree,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
