import { useState } from "react";
import { Loader2, X } from "lucide-react";

/**
 * Modal enforcing mandatory testCaseRef and resolutionNote before closing an incident.
 *
 * @param {object} props
 * @param {object | null} props.incident
 * @param {() => void} props.onClose
 * @param {(payload: { id: string, testCaseRef: string, resolutionNote: string }) => Promise<void>} props.onResolve
 * @param {boolean} props.isSubmitting
 * @param {string} props.errorMessage
 * @returns {JSX.Element | null}
 */
export default function ResolveModal({
  incident,
  onClose,
  onResolve,
  isSubmitting,
  errorMessage,
}) {
  const [testCaseRef, setTestCaseRef] = useState("");
  const [resolutionNote, setResolutionNote] = useState("");

  if (!incident) {
    return null;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    await onResolve({
      id: incident._id,
      testCaseRef: testCaseRef.trim(),
      resolutionNote: resolutionNote.trim(),
    });
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center px-4">
      <div className="w-full max-w-lg bg-white border border-[#EAEAEA] rounded-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-[#171717]">
            Resolve Incident with Test Proof
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-[#666666] hover:text-[#171717]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mb-4 p-3 rounded-md bg-[#FAFAFA] border border-[#EAEAEA]">
          <p className="font-mono text-xs font-medium text-[#171717]">
            {incident.method} {incident.endpoint} ({incident.statusCode})
          </p>
          <p className="text-xs text-[#666666] mt-1 truncate">
            {incident.errorSignature}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#444444] mb-1.5">
              Regression Test Case Reference
            </label>
            <input
              type="text"
              required
              value={testCaseRef}
              onChange={(event) => setTestCaseRef(event.target.value)}
              placeholder="e.g. auth.test.js: rejects expired token"
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#EAEAEA] rounded-md focus:outline-none focus:border-black"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#444444] mb-1.5">
              Resolution Note
            </label>
            <textarea
              rows={3}
              required
              value={resolutionNote}
              onChange={(event) => setResolutionNote(event.target.value)}
              placeholder="Describe the root cause and fix..."
              className="w-full px-3 py-2 text-xs bg-white border border-[#EAEAEA] rounded-md focus:outline-none focus:border-black"
            />
          </div>

          {errorMessage && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {errorMessage}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#EAEAEA] text-[#444444] hover:bg-[#F5F5F5]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-md bg-black text-white hover:bg-[#333333] disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Mark Resolved
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

