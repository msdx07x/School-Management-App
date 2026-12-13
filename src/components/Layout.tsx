import React, { useMemo, useRef, useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Users,
  IndianRupee,
  ReceiptText,
  Clock,
  Sliders,
  BarChart3,
  DatabaseBackup,
  Settings,
  Search,
  Menu,
  X,
  LogOut,
  WifiOff,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  CalendarRange,
  Monitor,
  Smartphone,
} from 'lucide-react';
import { useSchoolData } from '../context/SchoolDataContext';
import { logOutAdmin } from '../lib/firebase';
import { DEFAULT_LOGO_PATH, type Student } from '../types/models';
import { PWAInstallButton } from './PWAInstallButton';

export type NavSection =
  | 'dashboard'
  | 'students'
  | 'fee-structure'
  | 'collect-fee'
  | 'receipts'
  | 'pending-fees'
  | 'reports'
  | 'backups'
  | 'settings';

export type DisplayMode = 'pc' | 'phone';

interface LayoutProps {
  activeNav: NavSection;
  onNavigate: (nav: NavSection) => void;
  onSelectStudentProfile: (studentId: string) => void;
  children: React.ReactNode;
}

interface NavItemDef {
  id: NavSection;
  label: string;
  shortLabel: string;
  group: 'Core' | 'Finance' | 'Administration';
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItemDef[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', group: 'Core', icon: LayoutDashboard },
  { id: 'students', label: 'Students', shortLabel: 'Students', group: 'Core', icon: Users },
  { id: 'collect-fee', label: 'Fee Collection', shortLabel: 'Collect', group: 'Finance', icon: IndianRupee },
  { id: 'receipts', label: 'Receipts (A4)', shortLabel: 'Receipts', group: 'Finance', icon: ReceiptText },
  { id: 'pending-fees', label: 'Pending Fees', shortLabel: 'Dues', group: 'Finance', icon: Clock },
  { id: 'fee-structure', label: 'Fee Structure', shortLabel: 'Fees', group: 'Finance', icon: Sliders },
  { id: 'reports', label: 'Reports', shortLabel: 'Reports', group: 'Administration', icon: BarChart3 },
  { id: 'backups', label: 'Backup & Restore', shortLabel: 'Backups', group: 'Administration', icon: DatabaseBackup },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', group: 'Administration', icon: Settings },
];

const PHONE_BOTTOM_TABS: NavSection[] = ['dashboard', 'students', 'collect-fee', 'receipts'];
const DISPLAY_MODE_STORAGE_KEY = 'scholarledger_display_mode_v1';

function getInitialDisplayMode(): DisplayMode {
  if (typeof window === 'undefined') return 'pc';
  try {
    const saved = window.localStorage.getItem(DISPLAY_MODE_STORAGE_KEY);
    if (saved === 'pc' || saved === 'phone') return saved;
  } catch {
    // Ignore storage read error
  }
  return window.innerWidth < 960 ? 'phone' : 'pc';
}

export const Layout: React.FC<LayoutProps> = ({
  activeNav,
  onNavigate,
  onSelectStudentProfile,
  children,
}) => {
  const {
    school,
    user,
    sessions,
    activeSessionId,
    setActiveSessionView,
    allStudents,
    isOnline,
    syncState,
    pendingSyncCount,
    conflicts,
    syncNow,
  } = useSchoolData();

  const [displayMode, setDisplayMode] = useState<DisplayMode>(getInitialDisplayMode);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const handleChangeDisplayMode = (mode: DisplayMode) => {
    setDisplayMode(mode);
    setMobileMenuOpen(false);
    try {
      window.localStorage.setItem(DISPLAY_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage write error
    }
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const universalResults = useMemo<Student[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return allStudents
      .filter((s) => {
        const classSection = `${s.className} ${s.sectionName}`.toLowerCase();
        return (
          s.studentName.toLowerCase().includes(q) ||
          s.admissionNumber.toLowerCase().includes(q) ||
          s.fatherName.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q) ||
          s.sectionName.toLowerCase().includes(q) ||
          classSection.includes(q) ||
          s.mobile.toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [allStudents, searchQuery]);

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === activeNav)?.label || 'Dashboard';
  const navGroups: Array<'Core' | 'Finance' | 'Administration'> = ['Core', 'Finance', 'Administration'];

  const renderSyncButton = (compact = false) => (
    <button
      type="button"
      onClick={() => {
        if (conflicts.length > 0) {
          onNavigate('settings');
        } else {
          syncNow();
        }
      }}
      title="Synchronize with Cloud Firestore"
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
        compact ? 'min-h-[38px] px-2.5' : 'px-3 py-1.5'
      } ${
        !isOnline
          ? 'border-amber-300 bg-amber-50 text-amber-800'
          : conflicts.length > 0
          ? 'border-red-300 bg-red-50 text-red-700'
          : pendingSyncCount > 0 || syncState === 'syncing'
          ? 'border-sky-300 bg-sky-50 text-sky-800'
          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
      }`}
    >
      {!isOnline ? (
        <>
          <WifiOff className="w-3.5 h-3.5" />
          <span>Offline{pendingSyncCount > 0 ? ` (${pendingSyncCount})` : ''}</span>
        </>
      ) : conflicts.length > 0 ? (
        <>
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>{conflicts.length} Conflict</span>
        </>
      ) : pendingSyncCount > 0 || syncState === 'syncing' ? (
        <>
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          {!compact && <span>Syncing ({pendingSyncCount})</span>}
        </>
      ) : (
        <>
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          {!compact && <span>Synced</span>}
        </>
      )}
    </button>
  );

  const renderModeToggle = (compact = false) => (
    <div
      role="group"
      aria-label="Workspace Display Mode"
      className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg shrink-0"
    >
      <button
        type="button"
        onClick={() => handleChangeDisplayMode('pc')}
        title="Switch to PC Desktop Mode"
        className={`inline-flex items-center gap-1 rounded-md text-xs font-medium whitespace-nowrap transition-all ${
          compact ? 'px-2 py-1.5' : 'px-2.5 py-1'
        } ${
          displayMode === 'pc'
            ? 'bg-[#0F2544] text-white shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <Monitor className="w-3.5 h-3.5 shrink-0" />
        <span>PC</span>
      </button>
      <button
        type="button"
        onClick={() => handleChangeDisplayMode('phone')}
        title="Switch to Phone Mobile Mode"
        className={`inline-flex items-center gap-1 rounded-md text-xs font-medium whitespace-nowrap transition-all ${
          compact ? 'px-2 py-1.5' : 'px-2.5 py-1'
        } ${
          displayMode === 'phone'
            ? 'bg-[#0F2544] text-white shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <Smartphone className="w-3.5 h-3.5 shrink-0" />
        <span>Phone</span>
      </button>
    </div>
  );

  // ==================== PHONE MODE SHELL ====================
  if (displayMode === 'phone') {
    return (
      <div className="min-h-screen bg-slate-200/70 sm:py-3 flex justify-center">
        <div className="phone-mode-active w-full sm:max-w-[440px] min-h-screen sm:min-h-[calc(100vh-1.5rem)] bg-[#F5F7FA] text-slate-900 flex flex-col relative sm:rounded-2xl sm:border sm:border-slate-300/80 sm:shadow-[0_12px_40px_rgba(15,37,68,0.12)] sm:overflow-x-clip">
          {/* Compact Mobile Top Bar (54px) */}
          <header className="no-print sticky top-0 z-30 h-[54px] bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-3 flex items-center justify-between gap-2 sm:rounded-t-2xl">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation drawer"
                className="min-w-[40px] min-h-[40px] -ml-1 flex items-center justify-center text-slate-700 hover:bg-slate-100 rounded-lg shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-[15px] font-semibold text-slate-900 truncate leading-tight">
                  {currentNavLabel}
                </h1>
                <p className="text-[11px] text-slate-500 truncate leading-tight">
                  {school?.name || 'ScholarLedger'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {renderModeToggle(true)}
              {renderSyncButton(true)}
            </div>
          </header>

          {/* Slide-over Navigation Drawer for All Pages */}
          {mobileMenuOpen && (
            <div className="no-print fixed inset-0 z-50 flex">
              <div
                className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
                onClick={() => setMobileMenuOpen(false)}
              />
              <aside className="relative w-72 max-w-[84vw] bg-[#0B1F3A] text-white flex flex-col h-full z-10 shadow-2xl">
                <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={school?.logoUrl || DEFAULT_LOGO_PATH}
                      alt="School logo"
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-lg object-cover bg-white shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate font-display">
                        {school?.name || 'ScholarLedger'}
                      </p>
                      <p className="text-[11px] text-slate-300 truncate">Phone Mode</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-300 hover:text-white rounded-lg"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <nav className="flex-1 p-3 space-y-4 overflow-y-auto">
                  {navGroups.map((group) => (
                    <div key={group} className="space-y-1">
                      <p className="px-3 text-[11px] font-medium text-slate-400">{group}</p>
                      {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
                        const Icon = item.icon;
                        const active = activeNav === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              onNavigate(item.id);
                              setMobileMenuOpen(false);
                            }}
                            className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                              active
                                ? 'bg-white/15 text-white'
                                : 'text-slate-300 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            <Icon
                              className={`w-4 h-4 shrink-0 ${active ? 'text-sky-300' : 'text-slate-400'}`}
                            />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </nav>

                <div className="p-4 border-t border-white/10 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => handleChangeDisplayMode('pc')}
                    className="w-full min-h-[42px] flex items-center justify-center gap-2 py-2 rounded-lg bg-sky-500/20 border border-sky-400/30 text-xs font-medium text-sky-100 hover:bg-sky-500/30"
                  >
                    <Monitor className="w-4 h-4" />
                    Switch to PC Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => logOutAdmin()}
                    className="w-full min-h-[42px] flex items-center justify-center gap-2 py-2 rounded-lg bg-white/10 text-xs font-medium text-white hover:bg-white/20"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out ({user?.email?.split('@')[0]})
                  </button>
                </div>
              </aside>
            </div>
          )}

          {/* Offline Notice */}
          {!isOnline && (
            <div className="no-print bg-amber-50 border-b border-amber-200 px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-amber-900">
              <div className="flex items-center gap-1.5 min-w-0">
                <WifiOff className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                <span className="truncate">Offline Mode · Saving locally</span>
              </div>
              {pendingSyncCount > 0 && (
                <span className="font-mono font-semibold shrink-0">{pendingSyncCount} queued</span>
              )}
            </div>
          )}

          {/* Scrollable Session & Quick Student Search Bar */}
          <div ref={searchBoxRef} className="no-print px-3.5 pt-3 space-y-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  placeholder="Search student, Adm #, mobile..."
                  className="w-full h-10 pl-9 pr-8 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0F2544]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 h-10 px-2.5 bg-white border border-slate-200 rounded-xl shrink-0">
                <CalendarRange className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <select
                  aria-label="Select Academic Session"
                  value={activeSessionId}
                  onChange={(e) => setActiveSessionView(e.target.value)}
                  className="text-xs font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {searchOpen && searchQuery.trim().length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden divide-y divide-slate-100">
                {universalResults.length === 0 ? (
                  <div className="p-3 text-xs text-slate-500 text-center">
                    No matching students for &ldquo;{searchQuery}&rdquo;.
                  </div>
                ) : (
                  universalResults.map((stu) => (
                    <button
                      key={stu.id}
                      type="button"
                      onClick={() => {
                        onSelectStudentProfile(stu.id);
                        setSearchQuery('');
                        setSearchOpen(false);
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {stu.studentName}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          #{stu.admissionNumber} · {stu.fatherName}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-[#0F2544] shrink-0">
                        {stu.className}-{stu.sectionName}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Main Mobile Content Area (padded for Bottom Tab Bar) */}
          <main className="flex-1 px-3.5 pt-4 pb-24 w-full min-w-0">{children}</main>

          {/* Ergonomic Bottom Tab Navigation Bar */}
          <nav
            aria-label="Primary Mobile Navigation"
            className="no-print fixed sm:sticky bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/90 sm:rounded-b-2xl"
          >
            <div className="grid grid-cols-5 h-[60px]">
              {PHONE_BOTTOM_TABS.map((tabId) => {
                const item = NAV_ITEMS.find((n) => n.id === tabId)!;
                const Icon = item.icon;
                const active = activeNav === tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => onNavigate(tabId)}
                    className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                      active ? 'text-[#0F2544]' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Icon className={`w-5 h-5 ${active ? 'stroke-[2.2]' : 'stroke-[1.75]'}`} />
                    <span className={`text-[10px] leading-none ${active ? 'font-semibold' : 'font-medium'}`}>
                      {item.shortLabel}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                  !PHONE_BOTTOM_TABS.includes(activeNav)
                    ? 'text-[#0F2544]'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Menu className="w-5 h-5" />
                <span className="text-[10px] font-medium leading-none">More</span>
              </button>
            </div>
          </nav>
        </div>
      </div>
    );
  }

  // ==================== PC DESKTOP MODE SHELL ====================
  return (
    <div className="min-h-screen w-full overflow-x-auto bg-[#F4F6FA] text-slate-900">
      <div className="pc-mode-shell min-h-screen flex min-w-[1040px]">
        {/* Persistent Commercial Desktop Sidebar */}
        <aside className="no-print flex flex-col w-64 shrink-0 bg-[#0B1F3A] text-slate-100 border-r border-[#173257] sticky top-0 h-screen">
          {/* Brand Zone */}
          <div className="h-16 px-5 flex items-center gap-3 border-b border-white/10 shrink-0">
            <img
              src={school?.logoUrl || DEFAULT_LOGO_PATH}
              alt={school?.name || 'School Logo'}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-lg object-cover bg-white ring-1 ring-white/20 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate font-display tracking-tight">
                {school?.name || 'ScholarLedger'}
              </p>
              <p className="text-[11px] text-slate-300/80 truncate">School Fee Ledger</p>
            </div>
          </div>

          {/* Grouped Navigation Links */}
          <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
            {navGroups.map((group) => (
              <div key={group} className="space-y-1">
                <p className="px-3 text-[11px] font-medium text-slate-400/90">{group}</p>
                {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onNavigate(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white/14 text-white shadow-xs'
                          : 'text-slate-300 hover:bg-white/7 hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${active ? 'text-sky-300' : 'text-slate-400'}`}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          {/* Bottom Admin Profile & Sign Out */}
          <div className="p-4 border-t border-white/10 shrink-0 bg-[#08172C]/60">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">
                  {user?.displayName || 'School Administrator'}
                </p>
                <p className="text-[11px] text-slate-300/80 truncate">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={() => logOutAdmin()}
                title="Sign Out"
                className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </aside>

        {/* Main Content Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Desktop Top Workspace Header */}
          <header className="no-print sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200/90 px-6 flex items-center justify-between gap-6">
            <div className="flex items-center gap-2.5 min-w-0 shrink-0">
              <h1 className="text-[17px] font-semibold text-slate-900 truncate font-display">
                {currentNavLabel}
              </h1>
            </div>

            {/* Universal Student Search */}
            <div ref={searchBoxRef} className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Search student, admission #, father, class, mobile..."
                className="w-full pl-9 pr-8 py-2 text-sm bg-slate-50/90 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-[#0F2544]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {searchOpen && searchQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden z-50">
                  {universalResults.length === 0 ? (
                    <div className="p-4 text-sm text-slate-500 text-center">
                      No matching students found for &ldquo;{searchQuery}&rdquo;.
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                      {universalResults.map((stu) => (
                        <li key={stu.id}>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectStudentProfile(stu.id);
                              setSearchOpen(false);
                              setSearchQuery('');
                            }}
                            className="w-full px-4 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between gap-3 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 truncate">
                                {stu.studentName}
                              </p>
                              <p className="text-xs text-slate-500 truncate">
                                Adm #{stu.admissionNumber} · S/D of {stu.fatherName} · {stu.mobile}
                              </p>
                            </div>
                            <span className="text-xs font-semibold text-[#0F2544] whitespace-nowrap shrink-0">
                              {stu.className}-{stu.sectionName}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Right Workspace Controls: Session + PC/Phone Toggle + Sync + Install */}
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="flex items-center gap-1.5 border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white">
                <CalendarRange className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <select
                  aria-label="Select Academic Session"
                  value={activeSessionId}
                  onChange={(e) => setActiveSessionView(e.target.value)}
                  className="text-xs font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      Session {s.name} {s.isActive ? '(Active)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {renderModeToggle(false)}
              {renderSyncButton(false)}

              <div className="hidden xl:block">
                <PWAInstallButton compact />
              </div>
            </div>
          </header>

          {/* Offline Banner when Disconnected */}
          {!isOnline && (
            <div className="no-print bg-amber-50 border-b border-amber-200 px-6 py-2 flex items-center justify-between gap-4 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <WifiOff className="w-4 h-4 shrink-0 text-amber-700" />
                <span>
                  <strong>Offline Mode Active:</strong> Previously loaded records remain accessible. New admissions and fee collections save locally to IndexedDB and upload automatically once internet returns.
                </span>
              </div>
              {pendingSyncCount > 0 && (
                <span className="font-mono font-semibold whitespace-nowrap shrink-0">
                  {pendingSyncCount} queued
                </span>
              )}
            </div>
          )}

          {/* Main Workspace Viewport */}
          <main className="flex-1 p-6 lg:p-8 max-w-[1440px] w-full mx-auto">{children}</main>
        </div>
      </div>
    </div>
  );
};
