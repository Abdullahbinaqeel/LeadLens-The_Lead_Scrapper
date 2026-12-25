import "@fontsource-variable/geologica";
import "@fontsource-variable/instrument-sans";
import "./styles.css";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router-dom";
import { ApiError } from "./api";
import Landing from "./pages/Landing";
import SignIn from "./pages/SignIn";
import Shell from "./Shell";

const Overview = lazy(() => import("./pages/Overview"));
const NewSearch = lazy(() => import("./pages/NewSearch"));
const Search = lazy(() => import("./pages/Search"));
const LeadPage = lazy(() => import("./pages/LeadPage"));
const Outreach = lazy(() => import("./pages/Outreach"));
const Users = lazy(() => import("./pages/Users"));
const Guide = lazy(() => import("./pages/Guide"));

const client: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (e, q) => {
      if (e instanceof ApiError && e.status === 401 && q.queryKey[0] !== "auth") client.invalidateQueries({ queryKey: ["auth"] });
    },
  }),
  defaultOptions: {
    queries: { staleTime: 5000, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500) },
  },
});

const router = createBrowserRouter([
  { path: "/", element: <Landing /> },
  { path: "/login", element: <SignIn /> },
  {
    path: "/app", element: <Shell />, children: [
      { index: true, element: <Overview /> },
      { path: "new", element: <NewSearch /> },
      { path: "searches/:id", element: <Search /> },
      { path: "leads/:id", element: <LeadPage /> },
      { path: "leads/:id/outreach", element: <Outreach /> },
      { path: "users", element: <Users /> },
      { path: "guide", element: <Guide /> },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <Suspense fallback={null}><RouterProvider router={router} /></Suspense>
    </QueryClientProvider>
  </StrictMode>,
);
