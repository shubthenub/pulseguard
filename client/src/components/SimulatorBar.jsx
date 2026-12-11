import { useEffect, useState } from "react";
import { Globe, Loader2, Radio, Zap } from "lucide-react";

/**
 * Toolbar allowing evaluators to trigger preset faults (500, 429, 401)
 * or probe a real external backend URL (catching 4xx/5xx or offline 503 faults).
 *
 * @param {object} props
 * @param {(preset: string) => void} props.onSimulate
 * @param {boolean} props.isSimulating
 * @param {string | null} props.activePreset
 * @param {(url: string) => void} props.onProbe
 * @param {boolean} props.isProbing
 * @param {object | null} props.lastProbeResult
 * @returns {JSX.Element}
 */
export default function SimulatorBar({
  onSimulate,
  isSimulating,
  activePreset,
  onProbe,
  isProbing,
  lastProbeResult,
}) {
  const [targetUrl, setTargetUrl] = useState("http://localhost:4000/api/missing");
  const [autoPoll, setAutoPoll] = useState(false);

  const buttons = [
    { preset: "500", label: "Simulate 500 Checkout" },
    { preset: "429", label: "Simulate 429 Rate Limit" },
    { preset: "401", label: "Simulate 401 Token Expired" },
  ];

  useEffect(() => {
    if (!autoPoll || !targetUrl.trim()) {
      return undefined;
    }

    const timer = setInterval(() => {
      onProbe(targetUrl.trim());
    }, 5000);

    return () => clearInterval(timer);
  }, [autoPoll, targetUrl, onProbe]);

  function handleProbeSubmit(event) {
    event.preventDefault();
    if (targetUrl.trim()) {
      onProbe(targetUrl.trim());
    }
  }

  return (
    <div className="bg-white border border-[#EAEAEA] rounded-lg divide-y divide-[#EAEAEA]">
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Zap className="w-4 h-4 text-[#171717]" />
          <span className="text-xs font-medium text-[#171717]">Fault Simulator</span>
          <span className="text-xs text-[#888888] hidden sm:inline">
            Fire preset API errors to test grouping &amp; regression
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {buttons.map((button) => {
            const isCurrent = isSimulating && activePreset === button.preset;
            return (
              <button
                key={button.preset}
                type="button"
                disabled={isSimulating}
                onClick={() => onSimulate(button.preset)}
                className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-[#EAEAEA] bg-[#FAFAFA] hover:bg-[#F0F0F0] text-[#171717] transition-colors disabled:opacity-50"
              >
                {isCurrent && <Loader2 className="w-3 h-3 animate-spin" />}
                {button.label}
              </button>
            );
          })}
        </div>
      </div>

      <form
        onSubmit={handleProbeSubmit}
        className="px-4 py-2.5 bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <Globe className="w-3.5 h-3.5 text-[#666666] shrink-0" />
          <span className="text-xs font-medium text-[#444444] shrink-0">
            Live Target Probe
          </span>
          <input
            type="url"
            value={targetUrl}
            onChange={(event) => setTargetUrl(event.target.value)}
            placeholder="http://localhost:4000/api/health"
            className="flex-1 px-2.5 py-1 text-xs font-mono bg-white border border-[#EAEAEA] rounded-md focus:outline-none focus:border-black"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

          <button
            type="button"
            onClick={() => setAutoPoll((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md border transition-colors ${
              autoPoll
                ? "bg-black text-white border-black"
                : "bg-white text-[#444444] border-[#EAEAEA] hover:bg-[#F5F5F5]"
            }`}
          >
            <Radio className={`w-3 h-3 ${autoPoll ? "animate-pulse" : ""}`} />
            {autoPoll ? "Polling (5s)" : "Auto-Poll (5s)"}
          </button>

          <button
            type="submit"
            disabled={isProbing}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-md bg-black text-white hover:bg-[#333333] transition-colors disabled:opacity-50"
          >
            {isProbing && <Loader2 className="w-3 h-3 animate-spin" />}
            Probe Now
          </button>
        </div>
      </form>
    </div>
  );
}
