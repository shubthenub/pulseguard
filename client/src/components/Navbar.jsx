import { Activity, LogOut } from "lucide-react";

/**
 * Top navigation bar displaying the PulseGuard brand, signed-in user,
 * role badge, and a button to sign out or switch roles.
 *
 * @param {object} props
 * @param {{ name: string, email: string, role: string }} props.user
 * @param {() => void} props.onLogout
 * @returns {JSX.Element}
 */
export default function Navbar({ user, onLogout }) {
  const isLead = user.role === "lead";
  const roleLabel = isLead ? "Team Lead" : "Developer";
  const roleClass = isLead
    ? "bg-black text-white border-black"
    : "bg-[#F5F5F5] text-[#444444] border-[#EAEAEA]";

  return (
    <header className="bg-white border-b border-[#EAEAEA]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-md bg-black text-white flex items-center justify-center">
            <Activity className="w-4 h-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-[#171717]">
            PulseGuard
          </span>
          <span className="hidden sm:inline-block text-xs text-[#888888] border-l border-[#EAEAEA] pl-2.5">
            Fault Triage &amp; Regression Monitor
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-[#171717]">{user.name}</span>
            <span
              className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${roleClass}`}
            >
              {roleLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#666666] hover:text-[#171717] border border-[#EAEAEA] hover:border-[#CCCCCC] rounded-md px-2.5 py-1.5 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Switch User
          </button>
        </div>
      </div>
    </header>
  );
}

