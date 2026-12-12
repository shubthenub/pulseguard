import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import apiClient from "./api/client.js";
import DetailModal from "./components/DetailModal.jsx";
import IncidentTable from "./components/IncidentTable.jsx";
import KpiCards from "./components/KpiCards.jsx";
import LoginBanner from "./components/LoginBanner.jsx";
import Navbar from "./components/Navbar.jsx";
import ProjectBar from "./components/ProjectBar.jsx";
import ResolveModal from "./components/ResolveModal.jsx";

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
 * Root PulseGuard multi-tenant dashboard using TanStack Query for client-side caching
 * and per-project Redis Pub/Sub SSE for real-time updates.
 *
 * @returns {JSX.Element}
 */
export default function App() {
  const queryClient = useQueryClient();

  const [user, setUser] = useState(getStoredUser);
  const [authError, setAuthError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [projectActionError, setProjectActionError] = useState("");

  const [filters, setFilters] = useState({ status: "", category: "", search: "" });
  const [page, setPage] = useState(1);

  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolveError, setResolveError] = useState("");
  const [detailTarget, setDetailTarget] = useState(null);
  const [assigningId, setAssigningId] = useState(null);
  const [unassigningId, setUnassigningId] = useState(null);
  const [isStreamConnected, setIsStreamConnected] = useState(false);

  const token = localStorage.getItem("pulseguard_token");
  const isAuthenticated = Boolean(user && token);

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const response = await apiClient.get("/projects");
      return response.data.items;
    },
    enabled: isAuthenticated,
  });

  const projects = projectsQuery.data || [];
  const selectedProject =
    projects.find((project) => project._id === selectedProjectId) ||
    projects[0] ||
    null;
  const activeProjectId = selectedProject?._id || "";

  function invalidateProjectData() {
    queryClient.invalidateQueries({ queryKey: ["stats", activeProjectId] });
    queryClient.invalidateQueries({ queryKey: ["errors", activeProjectId] });
    queryClient.invalidateQueries({ queryKey: ["developers", activeProjectId] });
  }

  // Subscribe to per-project Redis Pub/Sub events via SSE so incoming faults update immediately.
  useEffect(() => {
    if (!isAuthenticated || !token || !activeProjectId) {
      setIsStreamConnected(false);
      return undefined;
    }

    const streamUrl = `${API_BASE_URL}/errors/stream?projectId=${encodeURIComponent(
      activeProjectId
    )}&token=${encodeURIComponent(token)}`;
    const eventSource = new EventSource(streamUrl);

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === "connected") {
          setIsStreamConnected(true);
          return;
        }
        invalidateProjectData();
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
  }, [isAuthenticated, token, activeProjectId]);

  const statsQuery = useQuery({
    queryKey: ["stats", activeProjectId],
    queryFn: async () => {
      const response = await apiClient.get("/errors/stats", {
        params: { projectId: activeProjectId },
      });
      return response.data;
    },
    enabled: isAuthenticated && Boolean(activeProjectId),
  });

  const errorsQuery = useQuery({
    queryKey: ["errors", activeProjectId, filters, page],
    queryFn: async () => {
      const response = await apiClient.get("/errors", {
        params: {
          projectId: activeProjectId,
          status: filters.status || undefined,
          category: filters.category || undefined,
          search: filters.search || undefined,
          page,
          limit: 10,
        },
      });
      return response.data;
    },
    enabled: isAuthenticated && Boolean(activeProjectId),
  });

  const developersQuery = useQuery({
    queryKey: ["developers", activeProjectId],
    queryFn: async () => {
      const response = await apiClient.get("/auth/developers", {
        params: { projectId: activeProjectId },
      });
      return response.data.items;
    },
    enabled: isAuthenticated && user?.role === "lead" && Boolean(activeProjectId),
  });

  const createProjectMutation = useMutation({
    mutationFn: async (payload) => {
      setProjectActionError("");
      const response = await apiClient.post("/projects", payload);
      return response.data.project;
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      setSelectedProjectId(created._id);
      setPage(1);
    },
    onError: (error) => {
      setProjectActionError(
        error.response?.data?.error || "Failed to create project"
      );
    },
  });

  const addMemberMutation = useMutation({
    mutationFn: async ({ projectId, email }) => {
      setProjectActionError("");
      const response = await apiClient.post(`/projects/${projectId}/members`, {
        email,
      });
      return response.data.project;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["developers", activeProjectId] });
    },
    onError: (error) => {
      setProjectActionError(
        error.response?.data?.error || "Failed to add developer"
      );
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: async ({ projectId, userId }) => {
      setProjectActionError("");
      const response = await apiClient.delete(
        `/projects/${projectId}/members/${userId}`
      );
      return response.data.project;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["developers", activeProjectId] });
    },
    onError: (error) => {
      setProjectActionError(
        error.response?.data?.error || "Failed to remove developer"
      );
    },
  });

  const toggleMonitoringMutation = useMutation({
    mutationFn: async (projectId) => {
      setProjectActionError("");
      const response = await apiClient.patch(`/projects/${projectId}/toggle`);
      return response.data.project;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
    onError: (error) => {
      setProjectActionError(
        error.response?.data?.error || "Failed to toggle monitoring"
      );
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
      invalidateProjectData();
    },
    onSettled: () => {
      setAssigningId(null);
    },
  });

  const unassignMutation = useMutation({
    mutationFn: async (incidentId) => {
      setUnassigningId(incidentId);
      await apiClient.patch(`/errors/${incidentId}/unassign`);
    },
    onSuccess: () => {
      invalidateProjectData();
    },
    onSettled: () => {
      setUnassigningId(null);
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
      invalidateProjectData();
    },
    onError: (error) => {
      setResolveError(
        error.response?.data?.error || "Failed to resolve incident"
      );
    },
  });

  const deleteErrorMutation = useMutation({
    mutationFn: async (incidentId) => {
      await apiClient.delete(`/errors/${incidentId}`);
    },
    onSuccess: () => {
      invalidateProjectData();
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
      setSelectedProjectId("");
      setProjectActionError("");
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
    setSelectedProjectId("");
    setProjectActionError("");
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

  const isLead = user.role === "lead";

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#171717]">
      <Navbar user={user} onLogout={handleLogout} />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        <ProjectBar
          projects={projects}
          selectedProject={selectedProject}
          onSelectProject={(id) => {
            setSelectedProjectId(id);
            setProjectActionError("");
            setPage(1);
          }}
          isLead={isLead}
          onCreateProject={(payload) => createProjectMutation.mutateAsync(payload)}
          isCreatingProject={createProjectMutation.isPending}
          onAddMember={(payload) => addMemberMutation.mutateAsync(payload)}
          isAddingMember={addMemberMutation.isPending}
          onRemoveMember={(payload) =>
            removeMemberMutation.mutateAsync(payload)
          }
          isRemovingMember={removeMemberMutation.isPending}
          onToggleMonitoring={(id) => toggleMonitoringMutation.mutate(id)}
          isTogglingMonitoring={toggleMonitoringMutation.isPending}
          isStreamConnected={isStreamConnected}
          actionError={projectActionError}
        />

        {!activeProjectId && !projectsQuery.isLoading ? (
          <div className="bg-white border border-[#EAEAEA] rounded-lg p-10 text-center text-xs text-[#666666]">
            {isLead
              ? 'No projects yet. Click "New Project" above to register your backend service and start Live Monitor.'
              : "You have not been added to any project yet. Ask your Team Lead to add your email to a project."}
          </div>
        ) : (
          <>
            <KpiCards
              stats={statsQuery.data}
              isLoading={projectsQuery.isLoading || statsQuery.isLoading}
            />

            <IncidentTable
              items={errorsQuery.data?.items || []}
              total={errorsQuery.data?.total || 0}
              page={errorsQuery.data?.page || page}
              totalPages={errorsQuery.data?.totalPages || 1}
              isLoading={projectsQuery.isLoading || errorsQuery.isLoading}
              filters={filters}
              onFilterChange={handleFilterChange}
              onPageChange={setPage}
              currentUser={user}
              developers={developersQuery.data || []}
              onAssign={(incidentId, developerId) =>
                assignMutation.mutate({ incidentId, developerId })
              }
              assigningId={assigningId}
              onUnassign={(incidentId) => unassignMutation.mutate(incidentId)}
              unassigningId={unassigningId}
              onOpenResolve={(incident) => {
                setResolveError("");
                setResolveTarget(incident);
              }}
              onOpenDetail={(incident) => setDetailTarget(incident)}
              onDelete={(incidentId) =>
                deleteErrorMutation.mutate(incidentId)
              }
              isDeletingId={
                deleteErrorMutation.isPending
                  ? deleteErrorMutation.variables
                  : null
              }
            />
          </>
        )}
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
