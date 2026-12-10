import type { ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  PlusCircle,
  Film,
  Sparkles,
  ArrowLeft,
  Layers,
} from "lucide-react";
import type { StudioMode } from "../types";

interface StudioShellProps {
  children: ReactNode;
  mode?: StudioMode;
  onToggleMode?: (mode: StudioMode) => void;
}

const NAV_ITEMS = [
  { label: "Dashboard", to: "/studio", icon: LayoutDashboard },
  { label: "Create Video", to: "/studio/create", icon: PlusCircle },
  { label: "Render Queue", to: "/studio/render-queue", icon: Film },
];

export function StudioShell({ children, mode = "personal", onToggleMode }: StudioShellProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col md:flex-row">
      {/* Studio Sidebar */}
      <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-slate-800/80 bg-slate-900/60 backdrop-blur-xl flex flex-col justify-between p-4">
        <div>
          <div className="flex items-center justify-between px-2 py-2">
            <Link to="/studio" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-amber-500 text-white shadow-lg">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-bold tracking-tight text-white">Knowledge Studio</p>
                <p className="text-[11px] text-slate-400">AI Video Production</p>
              </div>
            </Link>
          </div>

          <nav className="mt-6 space-y-1">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.to;
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                    active
                      ? "bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-400/30"
                      : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
            <Link
              to="/shiva"
              className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-amber-300/90 hover:bg-amber-500/10 transition"
            >
              <Layers className="h-4 w-4" />
              <span>3D Mount Kailash</span>
            </Link>
          </nav>
        </div>

        <div className="mt-6 space-y-3 border-t border-slate-800/80 pt-4">
          {onToggleMode && (
            <div className="rounded-xl bg-slate-950/70 p-2 border border-slate-800">
              <p className="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Studio Mode
              </p>
              <div className="grid grid-cols-2 gap-1">
                {(["personal", "saas"] as StudioMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onToggleMode(m)}
                    className={`rounded-lg py-1.5 text-xs font-medium capitalize transition ${
                      mode === m
                        ? "bg-indigo-600 text-white"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          )}

          <Link
            to="/"
            className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-400 hover:bg-slate-800/60 hover:text-white transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Basecamp</span>
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-slate-950 to-black p-5 sm:p-8">
        {children}
      </main>
    </div>
  );
}
