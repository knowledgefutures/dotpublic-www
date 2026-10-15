import "./admin.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { Shell } from "./shell.tsx";
import { Dashboard } from "./routes/dashboard.tsx";
import { Pages } from "./routes/pages.tsx";
import { RecordList } from "./routes/records.tsx";
import { RecordEditor } from "./routes/editor.tsx";
import { Publish } from "./routes/publish.tsx";
import { Underlay } from "./routes/underlay.tsx";
import { History } from "./routes/history.tsx";
import { Users } from "./routes/users.tsx";

const queries = new QueryClient({
  defaultOptions: { queries: { staleTime: 10_000, retry: 1, refetchOnWindowFocus: false } },
});

const router = createBrowserRouter(
  [
    {
      element: <Shell />,
      children: [
        { index: true, element: <Dashboard /> },
        { path: "pages", element: <Pages /> },
        { path: "records/:type", element: <RecordList /> },
        { path: "records/:type/:id", element: <RecordEditor /> },
        { path: "publish", element: <Publish /> },
        { path: "underlay", element: <Underlay /> },
        { path: "history", element: <History /> },
        { path: "users", element: <Users /> },
      ],
    },
  ],
  { basename: "/admin" },
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
