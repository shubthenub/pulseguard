import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  FlaskConical,
  Loader2,
  RotateCcw,
  Search,
  UserPlus,
  UserMinus,
  CheckCircle2,
  Download,
  Trash2,
} from "lucide-react";
import { buildIncidentsCsv } from "../utils/exportIncidentsCsv.js";

/**
 * Formats an ISO timestamp into a concise local time string.
 *
 * @param {string} isoDate
 * @returns {string}
 */
function formatTimestamp(isoDate) {
  if (!isoDate) {
    return "—";
  }
  return new Date(isoDate).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Returns Tailwind classes for an incident status pill.
 *
 * @param {string} status
 * @returns {string}
 */
function getStatusBadgeClass(status) {
  if (status === "resolved") {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (status === "investigating") {
    return "bg-blue-50 text-blue-700 border-blue-200";
  }
  return "bg-red-50 text-red-700 border-red-200";
}

/**
 * Displays filter controls, paginated incident table, skeleton loading rows,
 * and role-appropriate triage actions.
 *
 * @param {object} props
 * @param {Array<object>} props.items
 * @param {number} props.total
 * @param {number} props.page
 * @param {number} props.totalPages
 * @param {boolean} props.isLoading
 * @param {{ status: string, category: string, search: string }} props.filters
 * @param {(next: object) => void} props.onFilterChange
 * @param {(nextPage: number) => void} props.onPageChange
 * @param {{ role: string }} props.currentUser
 * @param {Array<{ _id: string, name: string }>} props.developers
 * @param {(incidentId: string, developerId: string) => void} props.onAssign
 * @param {string | null} props.assigningId
 * @param {(incidentId: string) => void} props.onUnassign
 * @param {string | null} props.unassigningId
 * @param {(incident: object) => void} props.onOpenResolve
 * @param {(incident: object) => void} props.onOpenDetail
 * @param {(incidentId: string) => void} props.onDelete
 * @param {string | null} props.isDeletingId
 * @returns {JSX.Element}
 */
export default function IncidentTable({
  items,
  total,
  page,
  totalPages,
  isLoading,
  filters,
  onFilterChange,
  onPageChange,
  currentUser,
  developers,
  onAssign,
  assigningId,
  onUnassign,
  unassigningId,
  onOpenResolve,
  onOpenDetail,
  onDelete,
  isDeletingId,
}) {
  const [selectedDevByIncident, setSelectedDevByIncident] = useState({});
  const isLead = currentUser.role === "lead";
  const defaultDeveloperId = developers[0]?._id || "";

  function handleExportCsv() {
    const csv = buildIncidentsCsv(items);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "pulseguard-incidents.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="bg-white border border-[#EAEAEA] rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-[#EAEAEA] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#888888] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filters.search}
              onChange={(event) => onFilterChange({ search: event.target.value })}
              placeholder="Search endpoint or message..."
              className="pl-8 pr-3 py-1.5 text-xs bg-[#FAFAFA] border border-[#EAEAEA] rounded-md w-56 focus:outline-none focus:border-black transition-colors"
            />
          </div>

          <select
            value={filters.status}
            onChange={(event) => onFilterChange({ status: event.target.value })}
            className="px-2.5 py-1.5 text-xs bg-[#FAFAFA] border border-[#EAEAEA] rounded-md focus:outline-none focus:border-black"
          >
            <option value="">All Statuses</option>
            <option value="open">Open</option>
            <option value="investigating">Investigating</option>
            <option value="resolved">Resolved</option>
          </select>

          <select
            value={filters.category}
            onChange={(event) => onFilterChange({ category: event.target.value })}
            className="px-2.5 py-1.5 text-xs bg-[#FAFAFA] border border-[#EAEAEA] rounded-md focus:outline-none focus:border-black"
          >
            <option value="">All Codes</option>
            <option value="5xx">5xx Server</option>
            <option value="4xx">4xx Client</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={items.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#EAEAEA] bg-white hover:bg-[#F5F5F5] text-[#171717] transition-colors disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <span className="text-xs text-[#666666]">
            {total} {total === 1 ? "incident" : "incidents"}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#EAEAEA] bg-[#FAFAFA] text-[11px] font-medium uppercase tracking-wider text-[#666666]">
              <th className="py-2.5 px-4">Endpoint &amp; Signature</th>
              <th className="py-2.5 px-3">Code</th>
              <th className="py-2.5 px-3">Hits</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3">Assignee</th>
              <th className="py-2.5 px-3">Last Seen</th>
              <th className="py-2.5 px-4 text-right">Actions</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[#EAEAEA] text-xs">
            {isLoading &&
              [1, 2, 3, 4].map((row) => (
                <tr key={row} className="animate-pulse">
                  <td className="py-3.5 px-4">
                    <div className="h-3.5 w-44 bg-[#EAEAEA] rounded mb-1.5" />
                    <div className="h-3 w-64 bg-[#F5F5F5] rounded" />
                  </td>
                  <td className="py-3.5 px-3">
                    <div className="h-5 w-10 bg-[#EAEAEA] rounded" />
                  </td>
                  <td className="py-3.5 px-3">
                    <div className="h-5 w-8 bg-[#EAEAEA] rounded" />
                  </td>
                  <td className="py-3.5 px-3">
                    <div className="h-5 w-20 bg-[#EAEAEA] rounded-full" />
                  </td>
                  <td className="py-3.5 px-3">
                    <div className="h-3.5 w-16 bg-[#F0F0F0] rounded" />
                  </td>
                  <td className="py-3.5 px-3">
                    <div className="h-3.5 w-20 bg-[#F0F0F0] rounded" />
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="h-6 w-24 bg-[#EAEAEA] rounded ml-auto" />
                  </td>
                </tr>
              ))}

            {!isLoading && items.length === 0 && (
              <tr>
                <td colSpan={7} className="py-12 text-center text-xs text-[#888888]">
                  No incidents match the current filters. Probe a backend URL above or ingest errors via POST /api/errors.
                </td>
              </tr>
            )}

            {!isLoading &&
              items.map((incident) => {
                const is5xx = incident.statusCode >= 500;
                const codeClass = is5xx
                  ? "bg-red-50 text-red-700 border-red-200"
                  : "bg-amber-50 text-amber-700 border-amber-200";
                const isAssigning = assigningId === incident._id;
                const isUnassigning = unassigningId === incident._id;

                return (
                  <tr
                    key={incident._id}
                    className="hover:bg-[#FAFAFA] transition-colors"
                  >
                    <td className="py-3 px-4 max-w-sm">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="font-mono text-[11px] font-medium text-[#171717]">
                          {incident.method} {incident.endpoint}
                        </span>
                        {incident.isRegression && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                            <RotateCcw className="w-2.5 h-2.5" />
                            Regression
                          </span>
                        )}
                      </div>
                      <p className="text-[#666666] truncate">{incident.errorSignature}</p>
                      {incident.testCaseRef && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                          <FlaskConical className="w-2.5 h-2.5" />
                          {incident.testCaseRef}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`font-mono text-[11px] font-medium px-2 py-0.5 rounded border ${codeClass}`}
                      >
                        {incident.statusCode}
                      </span>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="font-mono text-[11px] font-medium px-2 py-0.5 rounded bg-[#F5F5F5] border border-[#EAEAEA] text-[#171717]">
                        {incident.occurrenceCount}x
                      </span>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full border capitalize ${getStatusBadgeClass(
                          incident.status
                        )}`}
                      >
                        {incident.status}
                      </span>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap text-[#444444]">
                      {incident.assignedTo ? incident.assignedTo.name : "Unassigned"}
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap text-[#666666]">
                      {formatTimestamp(incident.lastSeenAt)}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {isLead && incident.status === "open" && developers.length > 0 && (
                          <>
                            <select
                              value={selectedDevByIncident[incident._id] || defaultDeveloperId}
                              onChange={(event) =>
                                setSelectedDevByIncident((prev) => ({
                                  ...prev,
                                  [incident._id]: event.target.value,
                                }))
                              }
                              className="px-2 py-1 text-[11px] bg-white border border-[#EAEAEA] rounded focus:outline-none focus:border-black"
                            >
                              {developers.map((dev) => (
                                <option key={dev._id} value={dev._id}>
                                  {dev.name} ({dev.activeCount ?? 0} active)
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              disabled={isAssigning}
                              onClick={() =>
                                onAssign(
                                  incident._id,
                                  selectedDevByIncident[incident._id] || defaultDeveloperId
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-black text-white hover:bg-[#333333] transition-colors disabled:opacity-50"
                            >
                              {isAssigning ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <UserPlus className="w-3 h-3" />
                              )}
                              Assign
                            </button>
                          </>
                        )}

                        {isLead && incident.status === "investigating" && (
                          <button
                            type="button"
                            disabled={isUnassigning}
                            onClick={() => onUnassign(incident._id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-[#EAEAEA] bg-white hover:bg-[#F5F5F5] text-[#444444] transition-colors disabled:opacity-50"
                          >
                            {isUnassigning ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <UserMinus className="w-3 h-3" />
                            )}
                            Unassign
                          </button>
                        )}

                        {incident.status === "investigating" &&
                          incident.assignedTo?._id === currentUser.id && (
                            <button
                              type="button"
                              onClick={() => onOpenResolve(incident)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-[#EAEAEA] bg-white hover:bg-[#F5F5F5] text-[#171717] transition-colors"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Resolve
                            </button>
                          )}

                        {isLead && incident.status === "resolved" && (
                          <button
                            type="button"
                            disabled={isDeletingId === incident._id}
                            onClick={() => onDelete(incident._id)}
                            title="Delete resolved incident"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-red-200 bg-white hover:bg-red-50 text-red-700 transition-colors disabled:opacity-50"
                          >
                            {isDeletingId === incident._id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                            Delete
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onOpenDetail(incident)}
                          title="Inspect incident"
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[#EAEAEA] bg-white hover:bg-[#F5F5F5] text-[#666666] hover:text-[#171717] transition-colors"
                        >
                          <Eye className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="px-4 py-2.5 border-t border-[#EAEAEA] bg-[#FAFAFA] flex items-center justify-between text-xs text-[#666666]">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              className="p-1 rounded border border-[#EAEAEA] bg-white hover:bg-[#F5F5F5] disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
              className="p-1 rounded border border-[#EAEAEA] bg-white hover:bg-[#F5F5F5] disabled:opacity-40"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

