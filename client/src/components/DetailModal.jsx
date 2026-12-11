import { X } from "lucide-react";

/**
 * Modal displaying full stack trace, assignment trail, and resolution test proof.
 *
 * @param {object} props
 * @param {object | null} props.incident
 * @param {() => void} props.onClose
 * @returns {JSX.Element | null}
 */
export default function DetailModal({ incident, onClose }) {
  if (!incident) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center px-4">
      <div className="w-full max-w-2xl bg-white border border-[#EAEAEA] rounded-xl p-6 max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-sm font-semibold text-[#171717]">
              Incident Details
            </h2>
            <p className="font-mono text-xs text-[#666666] mt-0.5">
              {incident.method} {incident.endpoint} · HTTP {incident.statusCode}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#666666] hover:text-[#171717]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5 text-xs">
          <div className="p-2.5 rounded-md bg-[#FAFAFA] border border-[#EAEAEA]">
            <span className="block text-[11px] text-[#888888]">Status</span>
            <span className="font-medium capitalize text-[#171717]">
              {incident.status}
            </span>
          </div>
          <div className="p-2.5 rounded-md bg-[#FAFAFA] border border-[#EAEAEA]">
            <span className="block text-[11px] text-[#888888]">Occurrences</span>
            <span className="font-mono font-medium text-[#171717]">
              {incident.occurrenceCount}x
            </span>
          </div>
          <div className="p-2.5 rounded-md bg-[#FAFAFA] border border-[#EAEAEA]">
            <span className="block text-[11px] text-[#888888]">Assigned To</span>
            <span className="font-medium text-[#171717]">
              {incident.assignedTo ? incident.assignedTo.name : "Unassigned"}
            </span>
          </div>
          <div className="p-2.5 rounded-md bg-[#FAFAFA] border border-[#EAEAEA]">
            <span className="block text-[11px] text-[#888888]">Assigned By</span>
            <span className="font-medium text-[#171717]">
              {incident.assignedBy ? incident.assignedBy.name : "—"}
            </span>
          </div>
        </div>

        <div className="mb-4">
          <h3 className="text-xs font-medium text-[#444444] mb-1.5">
            Error Message
          </h3>
          <p className="text-xs text-[#171717] bg-[#FAFAFA] border border-[#EAEAEA] rounded-md p-3">
            {incident.message}
          </p>
        </div>

        <div className="mb-4">
          <h3 className="text-xs font-medium text-[#444444] mb-1.5">
            Stack Trace
          </h3>
          <pre className="text-[11px] font-mono text-[#171717] bg-[#FAFAFA] border border-[#EAEAEA] rounded-md p-3 overflow-x-auto whitespace-pre-wrap">
            {incident.stackTrace || "No stack trace captured."}
          </pre>
        </div>

        {(incident.testCaseRef || incident.resolutionNote) && (
          <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs">
            <h3 className="font-medium text-emerald-900 mb-1">
              Verification Proof
            </h3>
            <p className="font-mono text-emerald-800 mb-1">
              Test: {incident.testCaseRef}
            </p>
            <p className="text-emerald-800">Note: {incident.resolutionNote}</p>
          </div>
        )}
      </div>
    </div>
  );
}

