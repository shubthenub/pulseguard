import { AlertCircle, Flame, RotateCcw, Search } from "lucide-react";

/**
 * Displays the 4 KPI summary cards (Open, Investigating, Critical 5xx, Regressions)
 * with Vercel-style skeleton cards while loading.
 *
 * @param {object} props
 * @param {object | undefined} props.stats
 * @param {boolean} props.isLoading
 * @returns {JSX.Element}
 */
export default function KpiCards({ stats, isLoading }) {
  if (isLoading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((item) => (
          <div
            key={item}
            className="bg-white border border-[#EAEAEA] rounded-lg p-5 animate-pulse"
          >
            <div className="h-3.5 w-24 bg-[#EFEFEF] rounded mb-4" />
            <div className="h-8 w-14 bg-[#E5E5E5] rounded mb-2" />
            <div className="h-3 w-32 bg-[#F5F5F5] rounded" />
          </div>
        ))}
      </div>
    );
  }

  const cards = [
    {
      label: "Open Incidents",
      value: stats?.openCount ?? 0,
      hint: "Awaiting lead triage",
      icon: AlertCircle,
      accent: "text-[#171717]",
    },
    {
      label: "Investigating",
      value: stats?.investigatingCount ?? 0,
      hint: "Assigned to developers",
      icon: Search,
      accent: "text-blue-600",
    },
    {
      label: "Critical 5xx",
      value: stats?.critical5xxCount ?? 0,
      hint: "Unresolved server faults",
      icon: Flame,
      accent: "text-red-600",
    },
    {
      label: "Regressions",
      value: stats?.regressionCount ?? 0,
      hint: "Reopened after resolution",
      icon: RotateCcw,
      accent: "text-amber-600",
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="bg-white border border-[#EAEAEA] rounded-lg p-5 hover:border-[#CCCCCC] transition-colors"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-[#666666]">{card.label}</span>
              <Icon className={`w-4 h-4 ${card.accent}`} />
            </div>
            <div className="text-2xl font-semibold tracking-tight text-[#171717] mb-1">
              {card.value}
            </div>
            <p className="text-xs text-[#888888]">{card.hint}</p>
          </div>
        );
      })}
    </div>
  );
}

