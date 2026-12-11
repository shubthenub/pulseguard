import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import apiClient from "./api/client.js";
import DetailModal from "./components/DetailModal.jsx";
import IncidentTable from "./components/IncidentTable.jsx";
import KpiCards from "./components/KpiCards.jsx";
import LoginBanner from "./components/LoginBanner.jsx";
import Navbar from "./components/Navbar.jsx";
import ResolveModal from "./components/ResolveModal.jsx";
import SimulatorBar from "./components/SimulatorBar.jsx";

const API_BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

/**
 * Reads persisted user profile from localStorage on initial load.
 *
 * @returns {object | null}
 */
function getStoredUser() {
  const raw = localStorage.getItem("pulseguard_user");
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Root PulseGuard dashboard application using TanStack Query for client-side caching
 * and Server-Sent Events (backed by Redis Pub/Sub) for real-time updates.
 *
 * @returns {JSX.Element}
 */
export default function App() {
  const queryClient = useQueryClient();

  const [user, setUser] = useState(getStoredUser);
  const [authError, setAuthError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [filters, setFilters] = useState({ status: "", category: "", search: "" });
  const [page, setPage] = useState(1);

  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolveError, setResolveError] = useState("");
  const [detailTarget, setDetailTarget] = useState(null);
  const [assigningId, setAssigningId] = useState(null);
  const [lastProbeResult, setLastProbeResult] = useState(null);
  const [isStreamConnected, setIsStreamConnected] = useState(false);

  const token = localStorage.getItem("pulseguard_token");
  const isAuthenticated = Boolean(user && token);

  function invalidateDashboard() {
    queryClient.invalidateQueries({ queryKey: ["stats"] });
    queryClient.invalidateQueries({ queryKey: ["errors"] });
    queryClient.invalidateQueries({ queryKey: ["developers"] });
  }

  // Subscribe to Redis Pub/Sub events via SSE so Postman/external faults appear immediately.
  useEffect(() => {
    if (!isAuthenticated || !token) {
      setIsStreamConnected(false);
      return undefined;
    }

    const streamUrl = `${API_BASE_URL}/errors/stream?token=${encodeURIComponent(token)}`;
    const eventSource = new EventSource(streamUrl);

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === "connected") {
          setIsStreamConnected(true);
          return;
        }
        invalidateDashboard();
      } catch {
        // Ignore malformed SSE frames.
      }
    };

    eventSource.onerror = () => {
      setIsStreamConnected(false);
    };

    return () => {
      setIsStreamConnected(false);
      eventSource.close();
    };
  }, [isAuthenticated, token]);

  const statsQuery = useQuery({
    queryKey: ["stats"],
    queryFn: async () => {
      const response = await apiClient.get("/errors/stats");
      return response.data;
    },
    enabled: isAuthenticated,
  });

  const errorsQuery = useQuery({
    queryKey: ["errors", filters, page],
    queryFn: async () => {
      const response = await apiClient.get("/errors", {
        params: {
          status: filters.status || undefined,
          category: filters.category || undefined,
          search: filters.search || undefined,
          page,
          limit: 10,
        },
      });
      return response.data;
    },
    enabled: isAuthenticated,
  });

  const developersQuery = useQuery({
    queryKey: ["developers"],
    queryFn: async () => {
      const response = await apiClient.get("/auth/developers");
      return response.data.items;
    },
    enabled: isAuthenticated && user?.role === "lead",
    staleTime: 5 * 60_000,
  });

  const probeMutation = useMutation({
    mutationFn: async (url) => {
      const response = await apiClient.post("/errors/probe", { url });
      return response.data;
    },
    onSuccess: (data) => {
      setLastProbeResult(data);
      if (data.errorLog) {
        invalidateDashboard();
      }
    },
  });

  const assignMutation = useMutation({
    mutationFn: async ({ incidentId, developerId }) => {
      setAssigningId(incidentId);
      await apiClient.patch(`/errors/${incidentId}/assign`, {
        assignedTo: developerId,
      });
    },
    onSuccess: () => {
      invalidateDashboard();
    },
    onSettled: () => {
      setAssigningId(null);
    },
  });

  const resolveMutation = useMutation({
    mutationFn: async ({ id, testCaseRef, resolutionNote }) => {
      await apiClient.patch(`/errors/${id}/resolve`, {
        testCaseRef,
        resolutionNote,
      });
    },
    onSuccess: () => {
      setResolveTarget(null);
      setResolveError("");
      invalidateDashboard();
    },
    onError: (error) => {
      setResolveError(
        error.response?.data?.error || "Failed to resolve incident"
      );
    },
  });

  async function handleLogin(credentials) {
    setAuthError("");
    setIsLoggingIn(true);
    try {
      const response = await apiClient.post("/auth/login", credentials);
      localStorage.setItem("pulseguard_token", response.data.token);
      localStorage.setItem("pulseguard_user", JSON.stringify(response.data.user));
      setUser(response.data.user);
      queryClient.clear();
    } catch (error) {
      setAuthError(error.response?.data?.error || "Login failed");
    } finally {
      setIsLoggingIn(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem("pulseguard_token");
    localStorage.removeItem("pulseguard_user");
    setUser(null);
    queryClient.clear();
  }

  function handleFilterChange(patch) {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(1);
  }

  if (!isAuthenticated) {
    return (
      <LoginBanner
        onLogin={handleLogin}
        isLoading={isLoggingIn}
        errorMessage={authError}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#171717]">
      <Navbar user={user} onLogout={handleLogout} />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        <KpiCards stats={statsQuery.data} isLoading={statsQuery.isLoading} />

        <SimulatorBar
          onProbe={(url) => probeMutation.mutate(url)}
          isProbing={probeMutation.isPending}
          lastProbeResult={lastProbeResult}
          isStreamConnected={isStreamConnected}
        />

        <IncidentTable
          items={errorsQuery.data?.items || []}
          total={errorsQuery.data?.total || 0}
          page={errorsQuery.data?.page || page}
          totalPages={errorsQuery.data?.totalPages || 1}
          isLoading={errorsQuery.isLoading}
          filters={filters}
          onFilterChange={handleFilterChange}
          onPageChange={setPage}
          currentUser={user}
          developers={developersQuery.data || []}
          onAssign={(incidentId, developerId) =>
            assignMutation.mutate({ incidentId, developerId })
          }
          assigningId={assigningId}
          onOpenResolve={(incident) => {
            setResolveError("");
            setResolveTarget(incident);
          }}
          onOpenDetail={(incident) => setDetailTarget(incident)}
        />
      </main>

      {resolveTarget && (
        <ResolveModal
          key={resolveTarget._id}
          incident={resolveTarget}
          onClose={() => setResolveTarget(null)}
          onResolve={(payload) => resolveMutation.mutate(payload)}
          isSubmitting={resolveMutation.isPending}
          errorMessage={resolveError}
        />
      )}

      <DetailModal
        incident={detailTarget}
        onClose={() => setDetailTarget(null)}
      />
    </div>
  );
}
