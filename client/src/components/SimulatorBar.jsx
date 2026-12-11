import { useState } from "react";
import { Globe, Loader2, Radio } from "lucide-react";

/**
 * Toolbar for connecting/probing an external backend URL and displaying
 * real-time Redis Pub/Sub SSE stream status.
 *
 * @param {object} props
 * @param {(url: string) => void} props.onProbe
 * @param {boolean} props.isProbing
 * @param {object | null} props.lastProbeResult
 * @param {boolean} props.isStreamConnected
 * @returns {JSX.Element}
 */
export default function SimulatorBar({
  onProbe,
  isProbing,
  lastProbeResult,
  isStreamConnected,
}) {
  const [targetUrl, setTargetUrl] = useState("http://localhost:4000/api/health");

  function handleProbeSubmit(event) {
    event.preventDefault();
    if (targetUrl.trim()) {
      onProbe(targetUrl.trim());
    }
  }

  return (
    <div className="bg-white border border-[#EAEAEA] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <form
        onSubmit={handleProbeSubmit}
        className="flex items-center gap-2 flex-1 min-w-[260px]"
      >
        <Globe className="w-4 h-4 text-[#666666] shrink-0" />
        <span className="text-xs font-medium text-[#171717] shrink-0">
          Backend URL
        </span>
        <input
          type="url"
          required
          value={targetUrl}
          onChange={(event) => setTargetUrl(event.target.value)}
          placeholder="http://localhost:4000/api/health"
          className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-[#FAFAFA] border border-[#EAEAEA] rounded-md focus:outline-none focus:border-black"
        />
        <button
          type="submit"
          disabled={isProbing}
          className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md bg-black text-white hover:bg-[#333333] transition-colors disabled:opacity-50 shrink-0"
        >
          {isProbing && <Loader2 className="w-3 h-3 animate-spin" />}
          Probe Now
        </button>
      </form>

      <div className="flex items-center gap-2.5">
        {lastProbeResult && (
          <span
            className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
              lastProbeResult.statusCode < 400
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-red-50 text-red-700 border-red-200"
            }`}
          >
            HTTP {lastProbeResult.statusCode}
            {lastProbeResult.outcome ? ` · ${lastProbeResult.outcome}` : " · healthy"}
          </span>
        )}

        <div className="inline-flex items-center gap-1.5 text-xs text-[#666666] border border-[#EAEAEA] bg-[#FAFAFA] px-2.5 py-1 rounded-md">
          <Radio
            className={`w-3.5 h-3.5 ${
              isStreamConnected ? "text-emerald-600" : "text-[#888888]"
            }`}
          />
          <span>{isStreamConnected ? "Live" : "Connecting"}</span>
        </div>
      </div>
    </div>
  );
}
