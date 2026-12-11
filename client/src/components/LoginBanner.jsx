import { useState } from "react";
import { Activity, Loader2, ShieldCheck, Terminal } from "lucide-react";

/**
 * Clean Vercel-inspired login card with standard credentials form
 * plus two 1-click demo buttons for Team Lead and Developer roles.
 *
 * @param {object} props
 * @param {(credentials: { email: string, password: string }) => Promise<void>} props.onLogin
 * @param {boolean} props.isLoading
 * @param {string} props.errorMessage
 * @returns {JSX.Element}
 */
export default function LoginBanner({ onLogin, isLoading, errorMessage }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();
    await onLogin({ email, password });
  }

  async function handleDemoLogin(demoEmail) {
    setEmail(demoEmail);
    setPassword("demo123");
    await onLogin({ email: demoEmail, password: "demo123" });
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center px-4">
      <div className="w-full max-w-md bg-white border border-[#EAEAEA] rounded-xl p-8">
        <div className="flex items-center gap-2.5 mb-2">
          <div className="w-8 h-8 rounded-md bg-black text-white flex items-center justify-center">
            <Activity className="w-4 h-4" />
          </div>
          <span className="text-lg font-semibold tracking-tight text-[#171717]">
            PulseGuard
          </span>
        </div>

        <p className="text-sm text-[#666666] mb-6">
          API Fault Triage, Assignment &amp; Regression Monitor
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-6">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => handleDemoLogin("lead@pulseguard.dev")}
            className="flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium rounded-md bg-black text-white hover:bg-[#333333] transition-colors disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Login as Team Lead
          </button>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => handleDemoLogin("dev@pulseguard.dev")}
            className="flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium rounded-md bg-white text-[#171717] border border-[#EAEAEA] hover:bg-[#F5F5F5] transition-colors disabled:opacity-50"
          >
            <Terminal className="w-3.5 h-3.5" />
            Login as Developer
          </button>
        </div>

        <div className="relative flex items-center justify-center mb-6">
          <div className="border-t border-[#EAEAEA] w-full" />
          <span className="bg-white px-3 text-[11px] uppercase tracking-wider text-[#888888]">
            or sign in
          </span>
          <div className="border-t border-[#EAEAEA] w-full" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#444444] mb-1.5">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="lead@pulseguard.dev"
              className="w-full px-3 py-2 text-sm bg-white border border-[#EAEAEA] rounded-md focus:outline-none focus:border-black transition-colors"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#444444] mb-1.5">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="demo123"
              className="w-full px-3 py-2 text-sm bg-white border border-[#EAEAEA] rounded-md focus:outline-none focus:border-black transition-colors"
            />
          </div>

          {errorMessage && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {errorMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-2 py-2.5 text-sm font-medium rounded-md bg-[#171717] text-white hover:bg-black transition-colors disabled:opacity-50"
          >
            {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
            Continue
          </button>
        </form>
      </div>
    </div>
  );
}

