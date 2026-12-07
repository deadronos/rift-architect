import React, { useEffect, useState } from 'react';
import { Cpu, Crown, Filter, Flame, Gem, Hammer, Save, Shield, Sparkles } from 'lucide-react';
import { OfflineProgressModal, SaveModal } from './components/Modals';
import { TelemetryAndLog } from './components/TelemetryAndLog';
import { Viewport3D } from './components/Viewport3D';
import { GambitsTab } from './components/tabs/GambitsTab';
import { GearTab } from './components/tabs/GearTab';
import { LootFilterTab } from './components/tabs/LootFilterTab';
import { ParagonTab } from './components/tabs/ParagonTab';
import { RiftModsTab } from './components/tabs/RiftModsTab';
import { HERO_CLASSES } from './engine/data';
import { startSimulationLoop, useGameStore } from './store/gameStore';

type TabId = 'gear' | 'gambits' | 'filter' | 'rift' | 'paragon';

const TABS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'gear', label: 'Gear & Build', icon: Shield },
  { id: 'gambits', label: 'Gambits', icon: Cpu },
  { id: 'filter', label: 'Loot Filter', icon: Filter },
  { id: 'rift', label: 'Rift Mods', icon: Flame },
  { id: 'paragon', label: 'Paragon', icon: Crown },
];

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('gear');
  const [showSaveModal, setShowSaveModal] = useState(false);

  const gameState = useGameStore((s) => s.gameState);
  const clsDef = HERO_CLASSES[gameState.heroClass];
  const xpPct = Math.min(100, Math.round((gameState.xp / Math.max(1, gameState.xpToNext)) * 100));

  useEffect(() => {
    const stop = startSimulationLoop();
    return stop;
  }, []);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0d13] text-slate-100 overflow-hidden">
      {/* Top Global Header */}
      <header className="h-12 shrink-0 bg-[#0f131d] border-b border-slate-800/90 px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-amber-400 to-orange-600 flex items-center justify-center shadow-md shadow-amber-500/20">
            <Sparkles className="w-4 h-4 text-slate-950" />
          </div>
          <div>
            <h1 className="font-display text-sm font-bold tracking-wider text-amber-200 leading-none">
              RIFT ARCHITECT
            </h1>
            <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2">
              <span>Season {gameState.season}</span>
              <span>·</span>
              <span className="text-slate-200 font-medium">{clsDef.name}</span>
              <span>·</span>
              <span className="font-mono text-sky-300">Lv {gameState.level}</span>
              <div className="w-16 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div className="h-full bg-sky-400 transition-all" style={{ width: `${xpPct}%` }} />
              </div>
            </div>
          </div>
        </div>

        {/* Currencies & Save Button */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-mono">
            <div
              title="Salvage Shards — Used for Loot Filter tiers and Crafting Bench"
              className="px-2.5 py-1 rounded-md bg-slate-950 border border-slate-800 flex items-center gap-1.5 text-emerald-300"
            >
              <Hammer className="w-3.5 h-3.5 text-emerald-400" />
              <span>{gameState.salvageShards.toLocaleString()}</span>
              <span className="text-[10px] text-slate-500 hidden sm:inline">Salvage</span>
            </div>
            <div
              title="Rift Shards — Spend to attach stackable Rift Modifiers"
              className="px-2.5 py-1 rounded-md bg-slate-950 border border-slate-800 flex items-center gap-1.5 text-purple-300"
            >
              <Gem className="w-3.5 h-3.5 text-purple-400" />
              <span>{gameState.riftShards.toLocaleString()}</span>
              <span className="text-[10px] text-slate-500 hidden sm:inline">Rift</span>
            </div>
            <div
              title="Paragon Points — Permanent Prestige passive currency"
              className="px-2.5 py-1 rounded-md bg-slate-950 border border-slate-800 flex items-center gap-1.5 text-amber-300"
            >
              <Crown className="w-3.5 h-3.5 text-amber-400" />
              <span>{gameState.paragonPoints.toLocaleString()}</span>
              <span className="text-[10px] text-slate-500 hidden sm:inline">Paragon</span>
            </div>
          </div>

          <button
            onClick={() => setShowSaveModal(true)}
            className="px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 transition cursor-pointer"
          >
            <Save className="w-3.5 h-3.5 text-amber-400" /> Save
          </button>
        </div>
      </header>

      {/* Split-Screen Desktop Layout: Left 38% Viewport + Telemetry, Right 62% Tabbed Workspace */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* Left Column (38%) */}
        <section className="w-full lg:w-[38%] xl:w-[39%] h-[46vh] lg:h-full border-b lg:border-b-0 lg:border-r border-slate-800/90 flex flex-col min-h-0">
          <Viewport3D />
          <TelemetryAndLog />
        </section>

        {/* Right Column (62%) */}
        <section className="flex-1 min-h-0 flex flex-col bg-[#0c0f16]">
          {/* Workspace Tabs */}
          <nav className="shrink-0 flex items-center gap-1 overflow-x-auto px-4 pt-3 border-b border-slate-800/90 bg-[#0e121b]">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`shrink-0 whitespace-nowrap px-3.5 py-2.5 text-xs font-semibold rounded-t-lg border-t border-x flex items-center gap-1.5 transition cursor-pointer -mb-px ${
                    isActive
                      ? 'bg-[#0c0f16] border-slate-800/90 text-amber-300'
                      : 'bg-transparent border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 ${isActive ? 'text-amber-400' : 'text-slate-500'}`}
                  />
                  {tab.label}
                  {tab.id === 'gear' && gameState.inventory.length > 0 && (
                    <span className="ml-1 text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-300">
                      {gameState.inventory.length}
                    </span>
                  )}
                  {tab.id === 'rift' && gameState.activeRiftMods.length > 0 && (
                    <span className="ml-1 text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-rose-500/25 text-rose-300">
                      {gameState.activeRiftMods.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Active Workspace Content */}
          <div className="flex-1 min-h-0 p-4 overflow-hidden">
            {activeTab === 'gear' && <GearTab />}
            {activeTab === 'gambits' && <GambitsTab />}
            {activeTab === 'filter' && <LootFilterTab />}
            {activeTab === 'rift' && <RiftModsTab />}
            {activeTab === 'paragon' && <ParagonTab />}
          </div>
        </section>
      </main>

      {showSaveModal && <SaveModal onClose={() => setShowSaveModal(false)} />}
      <OfflineProgressModal />
    </div>
  );
};

export default App;
