import { BarChart3, Mountain, Plus, ShieldCheck, Smartphone } from 'lucide-react';
import type { PrototypeRoleView } from '../types/prototype';

interface PrototypeHeaderProps {
  roleView: PrototypeRoleView;
  onChangeRoleView: (view: PrototypeRoleView) => void;
  onStartNewSession: () => void;
  totalSessionsCount: number;
  liveSessionsCount: number;
}

export function PrototypeHeader({
  roleView,
  onChangeRoleView,
  onStartNewSession,
  totalSessionsCount,
  liveSessionsCount,
}: PrototypeHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#263F35]/15 bg-[#F7F5ED]/95 backdrop-blur-sm">
      {/* Main 3-Zone Header */}
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        {/* Zone 1: Brand & Event Context */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#263F35] text-[#F7F5ED]">
              <Mountain className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-lg font-bold tracking-tight text-[#263F35]">
                  HuluGuard
                </span>
                <span className="text-xs font-medium text-[#607565]">
                  Putri Ketjil Ayah · STACK 2026
                </span>
              </div>
              <p className="text-xs text-[#607565]">
                Verifikasi Sampah Pendakian Berbasis AI &amp; Penjaga Pos Basecamp
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onStartNewSession}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-[#263F35] px-3.5 py-2 text-xs font-semibold text-[#F7F5ED] transition hover:bg-[#1E332A] sm:hidden"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Sesi Baru</span>
          </button>
        </div>

        {/* Zone 2: Role Switcher */}
        <nav
          aria-label="Pengalih Tampilan Peran"
          className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#263F35]/15 bg-[#EAE9DD] p-1 sm:inline-flex"
        >
          <button
            type="button"
            onClick={() => onChangeRoleView('basecamp_mobile')}
            className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              roleView === 'basecamp_mobile'
                ? 'bg-[#263F35] text-[#F7F5ED] shadow-xs'
                : 'text-[#263F35]/80 hover:bg-[#F7F5ED]/60 hover:text-[#263F35]'
            }`}
          >
            <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Pemeriksaan Basecamp (Mobile View)</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeRoleView('manager_desktop')}
            className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              roleView === 'manager_desktop'
                ? 'bg-[#263F35] text-[#F7F5ED] shadow-xs'
                : 'text-[#263F35]/80 hover:bg-[#F7F5ED]/60 hover:text-[#263F35]'
            }`}
          >
            <BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Dashboard Pengelola (Desktop View)</span>
          </button>
        </nav>

        {/* Zone 3: Quick Metrics & Primary New Session Action (Desktop) */}
        <div className="hidden items-center gap-3 sm:flex">
          <div className="text-right text-xs text-[#607565] tabular-nums">
            <span className="font-semibold text-[#263F35]">{liveSessionsCount}</span> Live
            <span className="mx-1.5 text-[#263F35]/25">·</span>
            <span className="font-semibold text-[#263F35]">{totalSessionsCount}</span> Total Sesi
          </div>
          <button
            type="button"
            onClick={onStartNewSession}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#263F35] px-4 py-2 text-xs font-semibold text-[#F7F5ED] transition hover:bg-[#1E332A]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Sesi Baru</span>
          </button>
        </div>
      </div>

      {/* Prototype AI Engine Transparency Bar */}
      <div className="border-t border-[#263F35]/10 bg-[#EAE9DD]/75 px-4 py-1.5 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-[#263F35]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#263F35]" aria-hidden="true" />
            <span>
              Active Engine: Gemini Multimodal Vision (Semifinal Prototype) | Edge YOLOv11n Offline Mode: Scheduled for Final Day
            </span>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#607565]">
            Human-in-the-Loop Verification
          </span>
        </div>
      </div>
    </header>
  );
}
