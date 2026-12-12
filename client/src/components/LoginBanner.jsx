import { useState } from "react";
import { Activity, Loader2 } from "lucide-react";

/**
 * Clean Vercel-inspired manual sign-in card for Team Leads and Developers.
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
          Sign in with your Team Lead or Developer credentials
        </p>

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
              placeholder="lead1@pulseguard.dev"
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
              placeholder="••••••••"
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
            Sign In
          </button>
        </form>
      </div>
    </div>
  );
}
