import React, { Component, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RIFT_MODIFIERS } from '../engine/data';
import {
  getRenderAlpha,
  getRenderFrame,
  subscribeRenderSync,
  useGameStore,
} from '../store/gameStore';
import { FloorModeControls } from './FloorModeControls';
import { CombatFeedback } from './CombatFeedback';
import { HeroAccessories } from './HeroAccessories';
import { DungeonEffects } from './DungeonEffects';
import { useDungeonKit, type DungeonKit } from './dungeonKit';
import { AlertTriangle, Leaf, Pause, Play, RefreshCw, Shield, Skull, Sparkles } from 'lucide-react';

const MAX_MELEE_INSTANCES = 140;
const MAX_RANGED_BOSS_INSTANCES = 60;
const MAX_PILLARS = 8;
const dummy = new THREE.Object3D();
const tmpColor = new THREE.Color();

export function detectWebGLSupport(): { supported: boolean; reason?: string } {
  if (typeof document === 'undefined') {
    return { supported: false, reason: 'Document is unavailable for WebGL rendering.' };
  }
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2');
    if (!context) {
      return {
        supported: false,
        reason: 'WebGL 2 is unavailable or disabled in this browser.',
      };
    }
    context.getExtension('WEBGL_lose_context')?.loseContext();
    return { supported: true };
  } catch (error) {
    return {
      supported: false,
      reason: error instanceof Error ? error.message : 'WebGL initialization failed.',
    };
  }
}

interface ViewportErrorBoundaryProps {
  onError: (message: string) => void;
  children: React.ReactNode;
}

interface ViewportErrorBoundaryState {
  hasError: boolean;
}

class ViewportErrorBoundary extends Component<
  ViewportErrorBoundaryProps,
  ViewportErrorBoundaryState
> {
  state: ViewportErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ViewportErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    this.props.onError(error.message || '3D renderer encountered an unexpected error.');
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

function DungeonEnvironment({ nodes, materials }: DungeonKit) {
  const floorRef = useRef<THREE.InstancedMesh>(null);
  const wallRef = useRef<THREE.InstancedMesh>(null);
  const pillarRef = useRef<THREE.InstancedMesh>(null);
  const portalRef = useRef<THREE.Mesh>(null);
  const portalLight = useRef<THREE.PointLight>(null);
  const palette = materials.Swatch_Palette;

  useLayoutEffect(() => {
    const floor = floorRef.current;
    const wall = wallRef.current;
    if (!floor || !wall) return;
    let tileIndex = 0;
    let wallIndex = 0;
    dummy.scale.setScalar(1);
    for (let x = -5; x <= 5; x++) {
      for (let z = -5; z <= 5; z++) {
        const alternates = (x + z) % 2 === 0;
        dummy.position.set(x * 2, 0, z * 2);
        dummy.rotation.set(0, alternates ? Math.PI / 2 : 0, 0);
        dummy.updateMatrix();
        floor.setMatrixAt(tileIndex, dummy.matrix);
        floor.setColorAt(tileIndex++, tmpColor.set(alternates ? '#f0efff' : '#c9cce0'));
      }
      dummy.position.set(x * 2, 0, -11.2);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      wall.setMatrixAt(wallIndex++, dummy.matrix);
      dummy.position.set(-11.2, 0, x * 2);
      dummy.rotation.y = Math.PI / 2;
      dummy.updateMatrix();
      wall.setMatrixAt(wallIndex++, dummy.matrix);
    }
    floor.instanceMatrix.needsUpdate = true;
    wall.instanceMatrix.needsUpdate = true;
    if (floor.instanceColor) floor.instanceColor.needsUpdate = true;
    floor.computeBoundingSphere();
    wall.computeBoundingSphere();
  }, []);

  useFrame(({ clock }) => {
    const { props, bossDefeated, portalPos } = getRenderFrame().world.floorData;
    const pillars = pillarRef.current;
    if (pillars) {
      pillars.count = Math.min(props.length, MAX_PILLARS);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      for (let i = 0; i < pillars.count; i++) {
        dummy.position.set(props[i].x, 0, props[i].z);
        dummy.updateMatrix();
        pillars.setMatrixAt(i, dummy.matrix);
      }
      pillars.instanceMatrix.needsUpdate = true;
    }

    portalRef.current?.position.set(portalPos.x, 0, portalPos.z);
    const light = portalLight.current;
    if (light) {
      light.position.set(portalPos.x, 2.4, portalPos.z);
      light.intensity = bossDefeated ? 24 + Math.sin(clock.getElapsedTime() * 5) * 5 : 3;
    }
  });

  return (
    <group>
      <instancedMesh
        ref={floorRef}
        name="Floor_Tile"
        args={[nodes.Floor_Tile.geometry, palette, 121]}
      />
      <instancedMesh
        ref={wallRef}
        name="Wall_Segment"
        args={[nodes.Wall_Segment.geometry, palette, 22]}
      />
      <instancedMesh
        ref={pillarRef}
        name="Pillar"
        args={[nodes.Pillar.geometry, palette, MAX_PILLARS]}
        frustumCulled={false}
      />
      <mesh
        ref={portalRef}
        name="Portal_Stairs"
        geometry={nodes.Portal_Stairs.geometry}
        material={palette}
      />
      <pointLight ref={portalLight} color="#38bdf8" distance={7} />
    </group>
  );
}

function HeroMiniature({ nodes, materials }: DungeonKit) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const heroClass = useGameStore((s) => s.gameState.heroClass);
  useFrame(({ clock, camera, frameloop }) => {
    const {
      world: { hero },
      tick,
    } = getRenderFrame();
    const alpha = getRenderAlpha();
    const ix = THREE.MathUtils.lerp(hero.prevX, hero.x, alpha);
    const iz = THREE.MathUtils.lerp(hero.prevZ, hero.z, alpha);

    if (rootRef.current) {
      rootRef.current.position.set(ix, 0, iz);
      rootRef.current.rotation.y = hero.facing;
    }

    if (bodyRef.current) {
      const t = clock.getElapsedTime();
      const hop = hero.isMoving ? Math.abs(Math.sin(t * 14)) * 0.28 : Math.sin(t * 3) * 0.03;
      const sinceHit = tick - hero.lastHitTick;
      const hit = sinceHit >= 0 && sinceHit < 3;
      bodyRef.current.position.y = hop;
      bodyRef.current.scale.set(hit ? 1.18 : 1, hit ? 0.78 : 1, hit ? 1.18 : 1);
    }

    // Demand mode centers the camera in one repaint.
    const follow = frameloop === 'always' ? 0.07 : 1;
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, ix * 0.45 + 16, follow);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, iz * 0.45 + 16, follow);
    camera.lookAt(ix * 0.45, 0, iz * 0.45);
  }, -1);

  return (
    <group ref={rootRef}>
      <group ref={bodyRef} name="HeroAnimation">
        <mesh
          name="Hero_Base"
          geometry={nodes.Hero_Base.geometry}
          material={materials.Swatch_Palette}
        />
        <HeroAccessories key={heroClass} heroClass={heroClass} />
      </group>
    </group>
  );
}

function InstancedEnemies({ nodes, materials }: DungeonKit) {
  const meleeRef = useRef<THREE.InstancedMesh>(null);
  const rangedBossRef = useRef<THREE.InstancedMesh>(null);
  const palette = materials.Swatch_Palette;

  useFrame(({ clock }) => {
    const melee = meleeRef.current;
    const ranged = rangedBossRef.current;
    if (!melee || !ranged) return;

    const { world, tick } = getRenderFrame();
    const alpha = getRenderAlpha();
    const t = clock.getElapsedTime();
    melee.count = 0;
    ranged.count = 0;

    for (const enemy of world.enemies) {
      const isMelee = enemy.kind === 'melee' || enemy.kind === 'elite';
      const isBoss = enemy.kind === 'boss';
      const mesh = isMelee ? melee : ranged;
      const capacity = isMelee ? MAX_MELEE_INSTANCES : MAX_RANGED_BOSS_INSTANCES;
      if (mesh.count >= capacity) continue;

      const x = THREE.MathUtils.lerp(enemy.prevX, enemy.x, alpha);
      const z = THREE.MathUtils.lerp(enemy.prevZ, enemy.z, alpha);
      const hop = Math.abs(Math.sin(t * 10 + x + z)) * (isBoss ? 0.056 : 0.14);
      const hitFlash = tick - enemy.lastHitTick < 2;
      const scale = isBoss ? 2.15 : enemy.kind === 'elite' ? 1.38 : isMelee ? 0.92 : 0.95;

      dummy.position.set(x, hop, z);
      dummy.rotation.set(0, enemy.facing, 0);
      dummy.scale.set(scale, hitFlash ? scale * (isMelee ? 0.78 : 0.85) : scale, scale);
      dummy.updateMatrix();

      const color = isBoss
        ? '#ef658d'
        : enemy.chillTicks > 0
          ? '#67e8f9'
          : enemy.kind === 'elite'
            ? '#ffd06a'
            : isMelee
              ? '#f87871'
              : '#c893ff';
      mesh.setMatrixAt(mesh.count, dummy.matrix);
      mesh.setColorAt(mesh.count++, tmpColor.set(hitFlash ? '#ffffff' : color));
    }

    for (const mesh of [melee, ranged]) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  });

  return (
    <group>
      <instancedMesh
        ref={meleeRef}
        name="Mob_Melee"
        args={[nodes.Mob_Melee.geometry, palette, MAX_MELEE_INSTANCES]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={rangedBossRef}
        name="Mob_Ranged_Boss"
        args={[nodes.Mob_Ranged_Boss.geometry, palette, MAX_RANGED_BOSS_INSTANCES]}
        frustumCulled={false}
      />
    </group>
  );
}

function DungeonScene() {
  const kit = useDungeonKit();
  return (
    <>
      <DungeonEnvironment {...kit} />
      <HeroMiniature {...kit} />
      <InstancedEnemies {...kit} />
      <DungeonEffects />
    </>
  );
}

function RenderOnSync() {
  const frameloop = useThree((state) => state.frameloop);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (frameloop !== 'demand') return;
    invalidate();
    return subscribeRenderSync(invalidate);
  }, [frameloop, invalidate]);
  return null;
}

export const Viewport3D: React.FC = () => {
  const viewport = useRef<HTMLDivElement>(null);
  const [documentVisible, setDocumentVisible] = useState(() => !document.hidden);
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const updateVisibility = () => setDocumentVisible(!document.hidden);
    document.addEventListener('visibilitychange', updateVisibility);
    updateVisibility();
    return () => document.removeEventListener('visibilitychange', updateVisibility);
  }, []);

  useEffect(() => {
    if (!viewport.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);

  const combatOverlay = useRef<HTMLCanvasElement>(null);
  const ecoMode = useGameStore((s) => s.gameState.ecoMode);
  const paused = useGameStore((s) => s.gameState.paused);
  const frameloop = !documentVisible || !inView ? 'never' : paused || ecoMode ? 'demand' : 'always';
  const simSpeed = useGameStore((s) => s.gameState.simSpeed);
  const activeRiftMods = useGameStore((s) => s.gameState.activeRiftMods);
  const hud = useGameStore((s) => s.hud);
  const toggleEcoMode = useGameStore((s) => s.toggleEcoMode);
  const togglePaused = useGameStore((s) => s.togglePaused);
  const setSimSpeed = useGameStore((s) => s.setSimSpeed);

  const [webglStatus, setWebglStatus] = useState(() => detectWebGLSupport());
  const [rendererError, setRendererError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const fallbackReason = rendererError ?? (!webglStatus.supported ? webglStatus.reason : null);

  const handleRetryRenderer = () => {
    setRendererError(null);
    setWebglStatus(detectWebGLSupport());
    setRetryCount((count) => count + 1);
  };

  const quotaPct = Math.min(100, Math.round((hud.kills / Math.max(1, hud.killQuota)) * 100));
  const hpPct = Math.max(
    0,
    Math.min(100, Math.round((hud.heroHp / Math.max(1, hud.heroMaxHp)) * 100)),
  );
  const bossPct =
    hud.bossMaxHp > 0 ? Math.max(0, Math.round((hud.bossHp / hud.bossMaxHp) * 100)) : 0;

  return (
    <div
      ref={viewport}
      className="relative w-full h-full lg:h-[54%] lg:min-h-[290px] bg-[#090b10] border-b border-slate-800/80 overflow-hidden select-none"
    >
      {!fallbackReason ? (
        <ViewportErrorBoundary
          key={retryCount}
          onError={(message) => {
            setRendererError(message);
          }}
        >
          <Canvas
            orthographic
            frameloop={frameloop}
            camera={{ position: [16, 19, 16], zoom: 27, near: 0.1, far: 120 }}
            dpr={[1, 1.5]}
            onCreated={({ gl }) => {
              gl.domElement.addEventListener(
                'webglcontextlost',
                (event) => {
                  event.preventDefault();
                  setRendererError('WebGL rendering context was lost.');
                },
                { once: true },
              );
            }}
          >
            <RenderOnSync />
            <color attach="background" args={['#090b10']} />
            <ambientLight intensity={0.62} color="#b8c7e8" />
            <directionalLight position={[14, 24, 10]} intensity={1.55} color="#fff3dd" />
            <Suspense fallback={null}>
              <DungeonScene />
              <CombatFeedback overlay={combatOverlay} ecoMode={ecoMode} />
            </Suspense>
          </Canvas>
          <canvas
            ref={combatOverlay}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
        </ViewportErrorBoundary>
      ) : (
        <div
          role="region"
          aria-label="Text-only dungeon status"
          className="absolute inset-0 bg-[#090b10] flex flex-col items-center justify-center text-center px-4 py-12 gap-1.5 z-10"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
            <span>3D Renderer Unavailable — Text-Only Mode</span>
          </div>
          <p className="text-[11px] text-slate-400 max-w-xs leading-snug">{fallbackReason}</p>
          <div className="text-[11px] font-mono text-slate-300">
            Simulation running: Floor {hud.floorNumber} ·{' '}
            {hud.bossDefeated
              ? 'Portal Open'
              : hud.bossSpawned
                ? `Boss ${bossPct}%`
                : `${hud.kills}/${hud.killQuota} kills`}{' '}
            · {paused ? 'Paused' : `${simSpeed}x`}
          </div>
          <button
            type="button"
            onClick={handleRetryRenderer}
            className="mt-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs text-slate-100 flex items-center gap-1.5 transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-amber-400" /> Retry 3D Renderer
          </button>
        </div>
      )}

      {/* Eco Mode Low-Power Overlay */}
      {ecoMode && !fallbackReason && (
        <div className="absolute inset-0 bg-[#090b10]/85 backdrop-blur-sm flex flex-col items-center justify-center gap-1.5 px-4 text-center z-10 pointer-events-none">
          <Leaf className="w-6 h-6 sm:w-8 sm:h-8 text-emerald-400" />
          <div className="text-xs sm:text-sm font-semibold text-emerald-300 tracking-wide uppercase">
            Eco Mode Active — 3D GPU Paused
          </div>
          <div className="text-[11px] sm:text-xs text-slate-400">
            10 Hz Headless Simulation running at {simSpeed}x · Floor {hud.floorNumber} ({quotaPct}%)
          </div>
        </div>
      )}

      {/* Top HUD: Floor Progress & Viewport Controls */}
      <div className="absolute top-2 left-2 right-2 lg:top-3 lg:left-3 lg:right-3 flex flex-wrap sm:flex-nowrap items-start justify-between gap-1.5 sm:gap-2 z-20 pointer-events-none">
        <div className="bg-slate-950/85 border border-slate-800/90 rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-2 backdrop-blur-md min-w-[130px] flex-1 sm:flex-none sm:min-w-[205px] shadow-lg">
          <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs mb-1">
            <span className="font-semibold text-amber-300 tracking-wide shrink-0">
              FLOOR {hud.floorNumber}
            </span>
            <span className="font-mono text-slate-300 truncate">
              {hud.bossDefeated
                ? 'PORTAL OPEN'
                : hud.bossSpawned
                  ? 'BOSS ACTIVE'
                  : `${quotaPct}% (${hud.kills}/${hud.killQuota})`}
            </span>
          </div>
          <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${
                hud.bossDefeated ? 'bg-sky-400' : hud.bossSpawned ? 'bg-rose-500' : 'bg-amber-400'
              }`}
              style={{ width: `${hud.bossSpawned ? 100 : quotaPct}%` }}
            />
          </div>
          {hud.bossSpawned && !hud.bossDefeated && hud.bossName && (
            <div className="mt-1.5 pt-1 border-t border-slate-800">
              <div className="flex items-center justify-between text-[11px] text-rose-300 mb-0.5">
                <span className="flex items-center gap-1 font-medium truncate max-w-[140px]">
                  <Skull className="w-3 h-3 shrink-0" /> {hud.bossName}
                </span>
                <span className="font-mono">{bossPct}%</span>
              </div>
              <div className="h-1.5 w-full bg-rose-950 rounded-full overflow-hidden">
                <div
                  className="h-full bg-rose-500 transition-all duration-150"
                  style={{ width: `${bossPct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Viewport Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 pointer-events-auto shrink-0 ml-auto">
          <button
            type="button"
            onClick={togglePaused}
            aria-label={paused ? 'Resume Simulation' : 'Pause Simulation'}
            aria-pressed={paused}
            title={paused ? 'Resume Simulation' : 'Pause Simulation'}
            className="px-2 py-1.5 rounded-md bg-slate-950/85 hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs flex items-center gap-1 transition cursor-pointer"
          >
            {paused ? (
              <Play className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Pause className="w-3.5 h-3.5" />
            )}
          </button>
          <div className="flex bg-slate-950/85 border border-slate-700/80 rounded-md overflow-hidden text-[11px] font-mono">
            {([1, 2, 4] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                aria-pressed={simSpeed === spd}
                onClick={() => setSimSpeed(spd)}
                className={`px-1.5 sm:px-2 py-1.5 transition cursor-pointer ${
                  simSpeed === spd
                    ? 'bg-amber-500/25 text-amber-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={toggleEcoMode}
            aria-pressed={ecoMode}
            title="Eco Mode pauses 3D GPU rendering while keeping the 10 Hz simulation running"
            className={`px-2 sm:px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1 sm:gap-1.5 transition cursor-pointer ${
              ecoMode
                ? 'bg-emerald-500/20 border-emerald-500/70 text-emerald-300'
                : 'bg-slate-950/85 border-slate-700/80 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Leaf className="w-3.5 h-3.5" />
            Eco
          </button>
        </div>
      </div>

      {/* Bottom HUD Stack: Floor Mode + Hero HP / Barrier & Active Rift Mods */}
      <div className="absolute bottom-2 left-2 right-2 lg:bottom-3 lg:left-3 lg:right-3 flex flex-col gap-1.5 z-20 pointer-events-none">
        <div className="self-start pointer-events-auto rounded-lg border border-slate-800/90 bg-slate-950/85 px-2 py-1.5 sm:px-2.5 sm:py-2 shadow-lg backdrop-blur-md">
          <FloorModeControls />
        </div>

        <div className="flex items-end justify-between gap-2">
          <div className="bg-slate-950/85 border border-slate-800/90 rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-2 backdrop-blur-md min-w-[160px] flex-1 sm:flex-none sm:min-w-[205px] shadow-lg">
            <div className="flex items-center justify-between text-[11px] sm:text-xs mb-1">
              <span className="text-slate-300 font-medium flex items-center gap-1.5">
                Hero HP
                {hud.heroBarrier > 0 && (
                  <span className="text-[10px] text-sky-300 bg-sky-500/20 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                    <Shield className="w-2.5 h-2.5" /> +{hud.heroBarrier}
                  </span>
                )}
              </span>
              <span className="font-mono text-slate-200">
                {hud.heroHp} / {hud.heroMaxHp}
              </span>
            </div>
            <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  hpPct < 35 ? 'bg-rose-500' : hpPct < 65 ? 'bg-amber-400' : 'bg-emerald-500'
                }`}
                style={{ width: `${hpPct}%` }}
              />
            </div>
          </div>

          {/* Active Rift Mods pills */}
          {activeRiftMods.length > 0 && (
            <div className="flex flex-wrap justify-end gap-1 max-w-[50%]">
              {activeRiftMods.map((m) => (
                <span
                  key={m}
                  className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-rose-950/90 border border-rose-500/60 text-rose-200 flex items-center gap-1"
                >
                  <Sparkles className="w-2.5 h-2.5 text-rose-400" />
                  {RIFT_MODIFIERS[m].name}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
