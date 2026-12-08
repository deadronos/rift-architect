import React, { useEffect, useId, useState } from 'react';
import {
  AlertTriangle,
  Cpu,
  Crown,
  Filter,
  Flame,
  Gem,
  Hammer,
  RefreshCw,
  Save,
  Shield,
  Sparkles,
} from 'lucide-react';
import { CombatAnnouncements } from './components/CombatAnnouncements';
import { FirstRunGuidanceBanner } from './components/FirstRunGuidanceBanner';
import { OfflineProgressModal, SaveModal } from './components/Modals';
import { SaveRecoveryDialog } from './components/SaveRecoveryDialog';
import { PushFarmGuidance } from './components/PushFarmGuidance';
import { TelemetryAndLog } from './components/TelemetryAndLog';
import { lazySection, OptionalSection } from './components/OptionalSection';
import { ViewportLoading } from './components/ViewportLoading';
import { ViewportShell } from './components/ViewportShell';
import { GearTab } from './components/tabs/GearTab';
import { getAutoSalvagePromptReason } from './engine/autoSalvageGuidance';
import { HERO_CLASSES } from './engine/data';
import { useReducedMotion, type MotionPreference } from './hooks/useReducedMotion';
import { startSimulationLoop, useGameStore } from './store/gameStore';

type TabId = 'gear' | 'gambits' | 'filter' | 'rift' | 'paragon';

const Viewport3D = lazySection(() => import('./components/Viewport3D').then((m) => m.Viewport3D));
const GambitsTab = lazySection(() =>
  import('./components/tabs/GambitsTab').then((m) => m.GambitsTab),
);
const LootFilterTab = lazySection(() =>
  import('./components/tabs/LootFilterTab').then((m) => m.LootFilterTab),
);
const RiftModsTab = lazySection(() =>
  import('./components/tabs/RiftModsTab').then((m) => m.RiftModsTab),
);
const ParagonTab = lazySection(() =>
  import('./components/tabs/ParagonTab').then((m) => m.ParagonTab),
);

const PANELS = {
  gear: GearTab,
  gambits: GambitsTab,
  filter: LootFilterTab,
  rift: RiftModsTab,
  paragon: ParagonTab,
};

const TABS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'gear', label: 'Gear & Build', icon: Shield },
  { id: 'gambits', label: 'Gambits', icon: Cpu },
  { id: 'filter', label: 'Loot Filter', icon: Filter },
  { id: 'rift', label: 'Rift Mods', icon: Flame },
  { id: 'paragon', label: 'Paragon', icon: Crown },
];

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('gear');
  const tabsId = useId();

  function focusTab(id: TabId) {
    setActiveTab(id);
    document.getElementById(`${tabsId}-tab-${id}`)?.focus();
  }

  function handleTabKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
        next = (index - 1 + TABS.length) % TABS.length;
        break;
      case 'ArrowRight':
        next = (index + 1) % TABS.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = TABS.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    focusTab(TABS[next]!.id);
  }
  const [showSaveModal, setShowSaveModal] = useState(false);
  const { motionPreference, reducedMotion, setMotionPreference } = useReducedMotion();

  const gameState = useGameStore((s) => s.gameState);
  const saveOwnership = useGameStore((s) => s.saveOwnership);
  const retrySaveOwnership = useGameStore((s) => s.retrySaveOwnership);
  const clsDef = HERO_CLASSES[gameState.heroClass];
  const showAutoSalvagePrompt = getAutoSalvagePromptReason(gameState) !== null;
  const xpPct = Math.min(100, Math.round((gameState.xp / Math.max(1, gameState.xpToNext)) * 100));

  useEffect(() => {
    const stop = startSimulationLoop();
    return stop;
  }, []);

  return (
    <>
      <div
        id="app-shell"
        className="h-[100dvh] lg:h-screen w-full lg:w-screen flex flex-col bg-[#0b0d13] text-slate-100 overflow-hidden"
      >
        {/* Top Global Header */}
        <header className="min-h-12 lg:h-12 shrink-0 bg-[#0f131d] border-b border-slate-800/90 px-2.5 py-1.5 sm:px-4 lg:py-0 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 lg:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="w-6 h-6 sm:w-7 sm:h-7 shrink-0 rounded-lg bg-gradient-to-br from-amber-400 to-orange-600 flex items-center justify-center shadow-md shadow-amber-500/20">
              <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-950" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-xs sm:text-sm font-bold tracking-wider text-amber-200 leading-none truncate">
                RIFT ARCHITECT
              </h1>
              <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1.5 sm:gap-2">
                <span>S{gameState.season}</span>
                <span>·</span>
                <span className="text-slate-200 font-medium truncate">{clsDef.name}</span>
                <span>·</span>
                <span className="font-mono text-sky-300 shrink-0">Lv {gameState.level}</span>
                <div className="hidden sm:block w-16 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sky-400 transition-all"
                    style={{ width: `${xpPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <label className="ml-auto shrink-0 flex items-center gap-1 text-[11px] text-slate-300">
            <span>Motion</span>
            <select
              aria-label="Reduce motion"
              title="Reduce motion"
              value={motionPreference}
              onChange={(event) => setMotionPreference(event.target.value as MotionPreference)}
              className="bg-slate-950 border border-slate-700 rounded-md px-1 py-1 text-xs cursor-pointer"
            >
              <option value="system">System</option>
              <option value="reduced">Reduced</option>
              <option value="full">Full</option>
            </select>
          </label>

          {/* Currencies & Save Button */}
          <div className="flex items-center gap-1.5 sm:gap-3 ml-auto lg:ml-0 shrink-0">
            <div className="flex items-center gap-1 sm:gap-2 text-[11px] sm:text-xs font-mono">
              <div
                title="Salvage Shards — Used for Loot Filter tiers and Crafting Bench"
                className="px-1.5 py-0.5 sm:px-2.5 sm:py-1 rounded-md bg-slate-950 border border-slate-800 flex items-center gap-1 sm:gap-1.5 text-emerald-300"
              >
                <Hammer className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-400" />
                <span>{gameState.salvageShards.toLocaleString()}</span>
                <span className="text-[10px] text-slate-500 hidden sm:inline">Salvage</span>
              </div>
              <div
                title="Rift Shards — Spend to attach stackable Rift Modifiers"
                className="px-1.5 py-0.5 sm:px-2.5 sm:py-1 rounded-md bg-slate-950 border border-slate-800 flex items-center gap-1 sm:gap-1.5 text-purple-300"
              >
                <Gem className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-purple-400" />
                <span>{gameState.riftShards.toLocaleString()}</span>
                <span className="text-[10px] text-slate-500 hidden sm:inline">Rift</span>
              </div>
              <div
                title="Paragon Points — Permanent Prestige passive currency"
                className="px-1.5 py-0.5 sm:px-2.5 sm:py-1 rounded-md bg-slate-950 border border-slate-800 flex items-center gap-1 sm:gap-1.5 text-amber-300"
              >
                <Crown className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-400" />
                <span>{gameState.paragonPoints.toLocaleString()}</span>
                <span className="text-[10px] text-slate-500 hidden sm:inline">Paragon</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowSaveModal(true)}
              aria-label="Save Data"
              className="shrink-0 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-amber-400" /> Save
            </button>
          </div>
        </header>

        {/* Secondary Tab / Unsupported Save Lock Banner (#25) */}
        {(saveOwnership.role === 'secondary' || saveOwnership.role === 'unsupported') && (
          <div
            role="alert"
            className={`shrink-0 border-b px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
              saveOwnership.role === 'secondary'
                ? 'bg-amber-950/80 border-amber-500/40 text-amber-100'
                : 'bg-rose-950/80 border-rose-500/40 text-rose-100'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
              <span className="leading-snug">
                {saveOwnership.reason ??
                  'This tab is in read-only standby to prevent overwriting newer saves.'}
              </span>
            </div>
            {saveOwnership.role === 'secondary' && (
              <button
                type="button"
                onClick={() => {
                  void retrySaveOwnership();
                }}
                className="shrink-0 px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Retry &amp; Load Latest Save
              </button>
            )}
          </div>
        )}

        {/* Split-Screen Desktop Layout: Left 38% Viewport + Telemetry, Right 62% Tabbed Workspace */}
        <main className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* Left Column (38% desktop; compact top viewport on mobile) */}
          <section className="w-full lg:w-[38%] xl:w-[39%] shrink-0 h-[230px] sm:h-[255px] lg:h-full border-b lg:border-b-0 lg:border-r border-slate-800/90 flex flex-col min-h-0">
            <ViewportShell>
              <OptionalSection label="3D dungeon" loading={<ViewportLoading />}>
                <Viewport3D reducedMotion={reducedMotion} />
              </OptionalSection>
            </ViewportShell>
            <div className="hidden lg:flex lg:flex-col lg:flex-1 lg:min-h-0">
              <TelemetryAndLog />
            </div>
          </section>

          {/* Right Column (62%) */}
          <section className="flex-1 min-h-0 flex flex-col bg-[#0c0f16]">
            {/* Workspace Tabs: wrap cleanly on mobile so all tabs are visible & clickable; single-row on desktop */}
            <nav
              role="tablist"
              aria-label="Workspace sections"
              className="shrink-0 flex flex-wrap lg:flex-nowrap items-center gap-1 lg:overflow-x-auto px-2 py-1.5 lg:px-4 lg:pt-3 lg:pb-0 border-b border-slate-800/90 bg-[#0e121b]"
            >
              {TABS.map((tab, index) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    id={`${tabsId}-tab-${tab.id}`}
                    role="tab"
                    aria-controls={`${tabsId}-panel-${tab.id}`}
                    aria-selected={isActive}
                    tabIndex={isActive ? 0 : -1}
                    onClick={() => focusTab(tab.id)}
                    onKeyDown={(event) => handleTabKey(event, index)}
                    className={`shrink-0 whitespace-nowrap px-2 py-1.5 lg:px-3.5 lg:py-2.5 text-[11px] lg:text-xs font-semibold rounded-md lg:rounded-b-none lg:rounded-t-lg border lg:border-b-0 flex items-center gap-1.5 transition cursor-pointer lg:-mb-px focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-400 ${
                      isActive
                        ? 'bg-[#0c0f16] border-slate-700 lg:border-slate-800/90 text-amber-300'
                        : 'bg-transparent border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                    }`}
                  >
                    <Icon
                      aria-hidden="true"
                      className={`w-3.5 h-3.5 ${isActive ? 'text-amber-400' : 'text-slate-500'}`}
                    />
                    {tab.label}
                    {tab.id === 'gear' && gameState.inventory.length > 0 && (
                      <span className="ml-0.5 text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-300">
                        {gameState.inventory.length}
                      </span>
                    )}
                    {tab.id === 'gear' && gameState.uniqueClaimOverflow.length > 0 && (
                      <span
                        title={`${gameState.uniqueClaimOverflow.length} Unique items queued in Claim Overflow`}
                        className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-orange-500/25 text-orange-300 border border-orange-500/40"
                      >
                        +{gameState.uniqueClaimOverflow.length}
                      </span>
                    )}
                    {tab.id === 'filter' && showAutoSalvagePrompt && (
                      <>
                        <span
                          aria-hidden="true"
                          title="Auto-Salvage guidance available"
                          className="ml-0.5 text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-amber-500/25 text-amber-300 border border-amber-500/40"
                        >
                          !
                        </span>
                        <span className="sr-only"> (Auto-Salvage guidance available)</span>
                      </>
                    )}
                    {tab.id === 'rift' && gameState.activeRiftMods.length > 0 && (
                      <span className="ml-0.5 text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-rose-500/25 text-rose-300">
                        {gameState.activeRiftMods.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {TABS.map(({ id, label }) => {
              const isActive = activeTab === id;
              const Panel = id === 'gear' ? null : PANELS[id];
              return (
                <div
                  key={id}
                  id={`${tabsId}-panel-${id}`}
                  role="tabpanel"
                  aria-labelledby={`${tabsId}-tab-${id}`}
                  hidden={!isActive}
                  tabIndex={isActive ? 0 : undefined}
                  className={
                    isActive
                      ? 'flex-1 min-h-0 p-2.5 sm:p-4 overflow-hidden flex flex-col gap-2.5 sm:gap-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-400'
                      : undefined
                  }
                >
                  {isActive && (
                    <>
                      <FirstRunGuidanceBanner
                        activeTab={activeTab}
                        onOpenGambits={() => focusTab('gambits')}
                      />
                      <PushFarmGuidance onOpenTab={focusTab} />
                      <div className="flex-1 min-h-0 overflow-hidden">
                        <OptionalSection
                          label={label}
                          loading={
                            <p role="status" className="text-xs text-slate-400">
                              Loading {label}…
                            </p>
                          }
                        >
                          {Panel ? (
                            <Panel />
                          ) : (
                            <GearTab onOpenLootFilter={() => focusTab('filter')} />
                          )}
                        </OptionalSection>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </section>
        </main>
        <CombatAnnouncements />
      </div>

      {showSaveModal && <SaveModal onClose={() => setShowSaveModal(false)} />}
      <OfflineProgressModal />
      <SaveRecoveryDialog />
    </>
  );
};

export default App;
