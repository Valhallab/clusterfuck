import "@/styles/index.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { queryClient } from "@/lib/query.ts";
import { AppRoutes } from "@/routes.tsx";
import { appearanceStore } from "@/styles/appearance.ts";

// Theme and accent: boot.js already applied them; the store takes over (system theme changes).
appearanceStore();

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
