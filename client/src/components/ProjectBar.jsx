import { useState } from "react";
import {
  Check,
  Copy,
  FolderPlus,
  KeyRound,
  Loader2,
  Pause,
  Play,
  Radio,
  UserPlus,
} from "lucide-react";

const API_BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
const WEBHOOK_URL = `${API_BASE_URL}/errors`;

/**
 * Multi-tenant Project bar for switching projects, toggling Live Monitor,
 * creating new projects (Lead), adding developers by email (Lead), and
 * copying the project's x-pulseguard-key webhook header.
 *
 * @param {object} props
 * @param {Array<object>} props.projects
 * @param {object | null} props.selectedProject
 * @param {(projectId: string) => void} props.onSelectProject
 * @param {boolean} props.isLead
 * @param {(payload: { name: string, serviceUrl: string }) => Promise<void>} props.onCreateProject
 * @param {boolean} props.isCreatingProject
 * @param {(payload: { projectId: string, email: string }) => Promise<void>} props.onAddMember
 * @param {boolean} props.isAddingMember
 * @param {(payload: { projectId: string, userId: string }) => Promise<void>} props.onRemoveMember
 * @param {boolean} props.isRemovingMember
 * @param {(projectId: string) => void} props.onToggleMonitoring
 * @param {boolean} props.isTogglingMonitoring
 * @param {boolean} props.isStreamConnected
 * @param {string} props.actionError
 * @returns {JSX.Element}
 */
export default function ProjectBar({
  projects,
  selectedProject,
  onSelectProject,
  isLead,
  onCreateProject,
  isCreatingProject,
  onAddMember,
  isAddingMember,
  onRemoveMember,
  isRemovingMember,
  onToggleMonitoring,
  isTogglingMonitoring,
  isStreamConnected,
  actionError,
}) {
  const [showNewProject, setShowNewProject] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [serviceUrl, setServiceUrl] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [copiedField, setCopiedField] = useState(null);

  async function handleCopy(field, value) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      // Clipboard unavailable; ignore.
    }
  }

  async function handleCreateSubmit(event) {
    event.preventDefault();
    await onCreateProject({
      name: projectName.trim(),
      serviceUrl: serviceUrl.trim(),
    });
    setProjectName("");
    setServiceUrl("");
    setShowNewProject(false);
  }

  async function handleAddMemberSubmit(event) {
    event.preventDefault();
    if (!selectedProject || !memberEmail.trim()) {
      return;
    }
    await onAddMember({
      projectId: selectedProject._id,
      email: memberEmail.trim(),
    });
    setMemberEmail("");
  }

  async function handleRemoveMember(userId) {
    if (!selectedProject) {
      return;
    }
    await onRemoveMember({
      projectId: selectedProject._id,
      userId,
    });
  }

  return (
    <div className="bg-white border border-[#EAEAEA] rounded-lg divide-y divide-[#EAEAEA]">
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-medium text-[#171717]">Project</span>
          <select
            value={selectedProject?._id || ""}
            onChange={(event) => onSelectProject(event.target.value)}
            disabled={projects.length === 0}
            className="px-2.5 py-1.5 text-xs font-medium bg-[#FAFAFA] border border-[#EAEAEA] rounded-md focus:outline-none focus:border-black min-w-[180px]"
          >
            {projects.length === 0 && <option value="">No projects yet</option>}
            {projects.map((project) => (
              <option key={project._id} value={project._id}>
                {project.name}
              </option>
            ))}
          </select>

          {selectedProject && (
            <span className="font-mono text-[11px] text-[#666666] bg-[#FAFAFA] border border-[#EAEAEA] px-2 py-1 rounded">
              {selectedProject.serviceUrl}
            </span>
          )}

          {isLead && (
            <button
              type="button"
              onClick={() => setShowNewProject((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-md border border-[#EAEAEA] bg-white hover:bg-[#F5F5F5] text-[#171717] transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              New Project
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {selectedProject && isLead && (
            <button
              type="button"
              disabled={isTogglingMonitoring}
              onClick={() => onToggleMonitoring(selectedProject._id)}
              className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border transition-colors disabled:opacity-50 ${
                selectedProject.isMonitoring
                  ? "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
                  : "bg-black text-white border-black hover:bg-[#333333]"
              }`}
            >
              {isTogglingMonitoring && <Loader2 className="w-3 h-3 animate-spin" />}
              {!isTogglingMonitoring && selectedProject.isMonitoring && (
                <Pause className="w-3 h-3" />
              )}
              {!isTogglingMonitoring && !selectedProject.isMonitoring && (
                <Play className="w-3 h-3" />
              )}
              {selectedProject.isMonitoring ? "Pause Monitor" : "Live Monitor"}
            </button>
          )}

          {selectedProject && !isLead && (
            <span
              className={`text-[11px] font-medium px-2.5 py-1 rounded-md border ${
                selectedProject.isMonitoring
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-[#FAFAFA] text-[#666666] border-[#EAEAEA]"
              }`}
            >
              {selectedProject.isMonitoring ? "Monitoring Active" : "Monitoring Paused"}
            </span>
          )}

          {selectedProject && (
            <div className="inline-flex items-center gap-1.5 text-xs text-[#666666] border border-[#EAEAEA] bg-[#FAFAFA] px-2.5 py-1 rounded-md">
              <Radio
                className={`w-3.5 h-3.5 ${
                  isStreamConnected ? "text-emerald-600" : "text-[#888888]"
                }`}
              />
              <span>{isStreamConnected ? "Live" : "Connecting"}</span>
            </div>
          )}
        </div>
      </div>

      {isLead && showNewProject && (
        <form
          onSubmit={handleCreateSubmit}
          className="px-4 py-3 bg-[#FAFAFA] flex flex-wrap items-center gap-2.5"
        >
          <input
            type="text"
            required
            value={projectName}
            onChange={(event) => setProjectName(event.target.value)}
            placeholder="Project name (e.g. Orders API)"
            className="px-2.5 py-1.5 text-xs bg-white border border-[#EAEAEA] rounded-md w-48 focus:outline-none focus:border-black"
          />
          <input
            type="url"
            required
            value={serviceUrl}
            onChange={(event) => setServiceUrl(event.target.value)}
            placeholder="Backend URL (e.g. http://localhost:4000)"
            className="flex-1 min-w-[220px] px-2.5 py-1.5 text-xs font-mono bg-white border border-[#EAEAEA] rounded-md focus:outline-none focus:border-black"
          />
          <button
            type="submit"
            disabled={isCreatingProject}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md bg-black text-white hover:bg-[#333333] disabled:opacity-50"
          >
            {isCreatingProject && <Loader2 className="w-3 h-3 animate-spin" />}
            Create Project
          </button>
        </form>
      )}

      {selectedProject && (
        <div className="px-4 py-2.5 bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[#666666]">Webhook:</span>
            <code className="font-mono text-[11px] bg-white border border-[#EAEAEA] px-2 py-0.5 rounded text-[#171717]">
              POST {WEBHOOK_URL}
            </code>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] bg-white border border-[#EAEAEA] px-2 py-0.5 rounded text-[#444444]">
              <KeyRound className="w-3 h-3 text-[#666666]" />
              {selectedProject.projectKey}
            </span>
            <button
              type="button"
              onClick={() => handleCopy("key", selectedProject.projectKey)}
              className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border border-[#EAEAEA] bg-white hover:bg-[#F5F5F5] text-[#171717]"
            >
              {copiedField === "key" ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              {copiedField === "key" ? "Copied" : "Copy Key"}
            </button>
          </div>

          {isLead && (
            <form
              onSubmit={handleAddMemberSubmit}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="email"
                required
                value={memberEmail}
                onChange={(event) => setMemberEmail(event.target.value)}
                placeholder="Add dev by email (dev1@pulseguard.dev)"
                className="px-2.5 py-1 text-xs bg-white border border-[#EAEAEA] rounded-md w-60 focus:outline-none focus:border-black"
              />
              <button
                type="submit"
                disabled={isAddingMember}
                className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md border border-[#EAEAEA] bg-white hover:bg-[#F5F5F5] text-[#171717] disabled:opacity-50"
              >
                {isAddingMember ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <UserPlus className="w-3 h-3" />
                )}
                Add Dev
              </button>
              <div className="flex flex-wrap items-center gap-1">
                {selectedProject.members?.map((member) => (
                  <span
                    key={member._id}
                    className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border border-[#EAEAEA] bg-white text-[#444444]"
                  >
                    {member.name || member.email}
                    <button
                      type="button"
                      disabled={isRemovingMember}
                      onClick={() => handleRemoveMember(member._id)}
                      title={`Remove ${member.name || member.email}`}
                      className="w-3.5 h-3.5 inline-flex items-center justify-center leading-none text-[#888888] hover:text-red-600 disabled:opacity-50"
                    >
                      {isRemovingMember ? "…" : "×"}
                    </button>
                  </span>
                ))}
              </div>
            </form>
          )}
        </div>
      )}

      {actionError && (
        <div className="px-4 py-2 bg-red-50 text-xs text-red-700">
          {actionError}
        </div>
      )}
    </div>
  );
}
