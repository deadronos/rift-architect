import React, { Component, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  getRenderAlpha,
  getRenderFrame,
  subscribeRenderSync,
  useGameStore,
} from '../store/gameStore';
import { CombatFeedback } from './CombatFeedback';
import { HeroAccessories } from './HeroAccessories';
import { DungeonEffects } from './DungeonEffects';
import { resetDungeonKit, useDungeonKit, type DungeonKit } from './dungeonKit';
import { ViewportLoading } from './ViewportLoading';
import { AlertTriangle, Leaf, RefreshCw } from 'lucide-react';

// A decoder worker can fail before it posts a result. Bound the text-only transition.
const SCENE_LOAD_TIMEOUT_MS = 30_000;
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

  componentDidCatch(error: unknown): void {
    this.props.onError(
      error instanceof Error && error.message
        ? error.message
        : '3D renderer encountered an unexpected error.',
    );
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

function DungeonEnvironment({
  nodes,
  materials,
  reducedMotion,
}: DungeonKit & { reducedMotion: boolean }) {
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
        floor.setColorAt(tileIndex++, tmpColor.set(alternates ? '#f8f2ff' : '#e5daee'));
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
      light.intensity = bossDefeated
        ? 16 + (reducedMotion ? 0 : Math.sin(clock.getElapsedTime() * 2.8) * 2)
        : 2;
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
      <pointLight ref={portalLight} color="#38bdf8" distance={4.5} />
    </group>
  );
}

function HeroMiniature({
  nodes,
  materials,
  reducedMotion,
}: DungeonKit & { reducedMotion: boolean }) {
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
      const hop = reducedMotion
        ? 0
        : hero.isMoving
          ? Math.abs(Math.sin(t * 14)) * 0.28
          : Math.sin(t * 3) * 0.03;
      const sinceHit = tick - hero.lastHitTick;
      const hit = !reducedMotion && sinceHit >= 0 && sinceHit < 3;
      bodyRef.current.position.y = hop;
      bodyRef.current.scale.set(hit ? 1.18 : 1, hit ? 0.78 : 1, hit ? 1.18 : 1);
    }

    // Without extra easing, the camera follows the interpolated hero directly.
    // Demand mode also centers the camera in one repaint.
    const follow = !reducedMotion && frameloop === 'always' ? 0.07 : 1;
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
        <HeroAccessories key={heroClass} heroClass={heroClass} reducedMotion={reducedMotion} />
      </group>
    </group>
  );
}

function InstancedEnemies({
  nodes,
  materials,
  reducedMotion,
}: DungeonKit & { reducedMotion: boolean }) {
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
      const isElite = enemy.kind === 'elite';
      const mesh = isMelee ? melee : ranged;
      const capacity = isMelee ? MAX_MELEE_INSTANCES : MAX_RANGED_BOSS_INSTANCES;
      if (mesh.count >= capacity) continue;

      const x = THREE.MathUtils.lerp(enemy.prevX, enemy.x, alpha);
      const z = THREE.MathUtils.lerp(enemy.prevZ, enemy.z, alpha);
      const hop = reducedMotion ? 0 : Math.abs(Math.sin(t * 10 + x + z)) * (isBoss ? 0.056 : 0.14);
      const hitFlash = !reducedMotion && tick - enemy.lastHitTick < 2;
      // Keep melee squat, elites broad-shouldered, and bosses tall with a heavy base.
      const width = isBoss ? 2.42 : isElite ? 1.62 : isMelee ? 0.92 : 0.83;
      const height = isBoss ? 2.16 : isElite ? 1.48 : isMelee ? 0.88 : 1.04;

      dummy.position.set(x, hop, z);
      dummy.rotation.set(0, enemy.facing, 0);
      dummy.scale.set(width, hitFlash ? height * (isMelee ? 0.78 : 0.85) : height, width);
      dummy.updateMatrix();

      const color = isBoss
        ? '#ef658d'
        : enemy.chillTicks > 0
          ? '#67e8f9'
          : isElite
            ? '#ffd06a'
            : isMelee
              ? '#de8279'
              : '#c39ce9';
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

function DungeonScene({
  onReady,
  reducedMotion,
}: {
  onReady: (ready: boolean) => void;
  reducedMotion: boolean;
}) {
  const kit = useDungeonKit();
  useLayoutEffect(() => onReady(true), [onReady]);
  return (
    <>
      <DungeonEnvironment {...kit} reducedMotion={reducedMotion} />
      <HeroMiniature {...kit} reducedMotion={reducedMotion} />
      <InstancedEnemies {...kit} reducedMotion={reducedMotion} />
      <DungeonEffects reducedMotion={reducedMotion} />
    </>
  );
}

function RenderOnSync({ reducedMotion }: { reducedMotion: boolean }) {
  const frameloop = useThree((state) => state.frameloop);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (frameloop !== 'demand') return;
    invalidate();
    return subscribeRenderSync(invalidate);
  }, [frameloop, invalidate, reducedMotion]);
  return null;
}

export const Viewport3D: React.FC<{ reducedMotion: boolean }> = ({ reducedMotion }) => {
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
  const hud = useGameStore((s) => s.hud);

  const [webglStatus, setWebglStatus] = useState(() => detectWebGLSupport());
  const [rendererError, setRendererError] = useState<string | null>(null);
  const [sceneReady, setSceneReady] = useState(false);

  const fallbackReason = rendererError ?? (!webglStatus.supported ? webglStatus.reason : null);

  useEffect(() => {
    if (sceneReady || fallbackReason) return;
    const timeout = window.setTimeout(
      () => setRendererError('Loading the dungeon model or Draco decoder took too long.'),
      SCENE_LOAD_TIMEOUT_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [sceneReady, fallbackReason]);

  const handleRetryRenderer = () => {
    if (!sceneReady) resetDungeonKit();
    setSceneReady(false);
    setRendererError(null);
    setWebglStatus(detectWebGLSupport());
  };

  const quotaPct = Math.min(100, Math.round((hud.kills / Math.max(1, hud.killQuota)) * 100));
  const bossPct =
    hud.bossMaxHp > 0 ? Math.max(0, Math.round((hud.bossHp / hud.bossMaxHp) * 100)) : 0;

  return (
    <div ref={viewport} className="absolute inset-0">
      {!fallbackReason ? (
        <ViewportErrorBoundary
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
                  // R3F also loses the old context while disposing an unmounted canvas.
                  if (!gl.domElement.isConnected) return;
                  event.preventDefault();
                  setRendererError('WebGL rendering context was lost.');
                },
                { once: true },
              );
            }}
          >
            <RenderOnSync reducedMotion={reducedMotion} />
            <color attach="background" args={['#090b10']} />
            <ambientLight intensity={0.52} color="#ded9ef" />
            <directionalLight position={[7, 15, 11]} intensity={1.75} color="#fff1df" />
            <directionalLight position={[-10, 7, -6]} intensity={0.48} color="#bacbff" />
            <Suspense fallback={null}>
              <DungeonScene onReady={setSceneReady} reducedMotion={reducedMotion} />
              <CombatFeedback
                overlay={combatOverlay}
                ecoMode={ecoMode}
                reducedMotion={reducedMotion}
              />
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

      {!sceneReady && !fallbackReason && <ViewportLoading />}

      {/* Eco Mode Low-Power Overlay */}
      {ecoMode && sceneReady && !fallbackReason && (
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
    </div>
  );
};
