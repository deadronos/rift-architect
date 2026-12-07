import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { HERO_CLASSES, RARITY_META, RIFT_MODIFIERS } from '../engine/data';
import { getRenderAlpha, getRenderFrame, useGameStore } from '../store/gameStore';
import { FloorModeControls } from './FloorModeControls';
import { Leaf, Pause, Play, Shield, Skull, Sparkles } from 'lucide-react';

const MAX_MELEE_INSTANCES = 140;
const MAX_RANGED_BOSS_INSTANCES = 60;
const MAX_PROJECTILES = 80;
const MAX_LOOT = 48;
const MAX_TELEGRAPHS = 16;
const MAX_VFX = 24;

const dummy = new THREE.Object3D();
const tmpColor = new THREE.Color();

function DungeonEnvironment() {
  const floorRef = useRef<THREE.InstancedMesh>(null);
  const wallRef = useRef<THREE.InstancedMesh>(null);
  const pillarRef = useRef<THREE.InstancedMesh>(null);
  const portalRingRef = useRef<THREE.Mesh>(null);

  const tiles = useMemo(() => {
    const arr: { x: number; z: number; alt: boolean }[] = [];
    for (let gx = -5; gx <= 5; gx++) {
      for (let gz = -5; gz <= 5; gz++) {
        arr.push({ x: gx * 2, z: gz * 2, alt: (gx + gz) % 2 === 0 });
      }
    }
    return arr;
  }, []);

  const walls = useMemo(() => {
    const arr: { x: number; z: number; rotY: number }[] = [];
    // North edge (z = -11.3) and West edge (x = -11.3) for clean isometric diorama framing
    for (let i = -5; i <= 5; i++) {
      arr.push({ x: i * 2, z: -11.3, rotY: 0 });
      arr.push({ x: -11.3, z: i * 2, rotY: Math.PI / 2 });
    }
    return arr;
  }, []);

  useEffect(() => {
    if (floorRef.current) {
      tiles.forEach((t, i) => {
        dummy.position.set(t.x, -0.15, t.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        floorRef.current!.setMatrixAt(i, dummy.matrix);
        tmpColor.set(t.alt ? '#1e2433' : '#171c28');
        floorRef.current!.setColorAt(i, tmpColor);
      });
      floorRef.current.instanceMatrix.needsUpdate = true;
      if (floorRef.current.instanceColor) floorRef.current.instanceColor.needsUpdate = true;
    }

    if (wallRef.current) {
      walls.forEach((w, i) => {
        dummy.position.set(w.x, 0.9, w.z);
        dummy.rotation.set(0, w.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        wallRef.current!.setMatrixAt(i, dummy.matrix);
      });
      wallRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [tiles, walls]);

  useFrame(({ clock }) => {
    const { props, bossDefeated } = getRenderFrame().world.floorData;
    if (pillarRef.current) {
      for (let i = 0; i < 8; i++) {
        const p = props[i];
        if (p) {
          dummy.position.set(p.x, 1.15, p.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
        } else {
          dummy.position.set(0, -20, 0);
          dummy.scale.set(0.001, 0.001, 0.001);
        }
        dummy.updateMatrix();
        pillarRef.current.setMatrixAt(i, dummy.matrix);
      }
      pillarRef.current.instanceMatrix.needsUpdate = true;
    }

    if (portalRingRef.current) {
      const open = bossDefeated;
      const t = clock.getElapsedTime();
      portalRingRef.current.rotation.z = t * (open ? 2.4 : 0.4);
      const s = open ? 1.05 + Math.sin(t * 5) * 0.08 : 0.65;
      portalRingRef.current.scale.set(s, s, s);
      const mat = portalRingRef.current.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = open ? 2.4 : 0.35;
      mat.color.set(open ? '#38bdf8' : '#475569');
      mat.emissive.set(open ? '#38bdf8' : '#1e293b');
    }
  });

  return (
    <group>
      {/* Tabletop Diorama Plinth */}
      <mesh position={[0, -0.65, 0]} receiveShadow>
        <boxGeometry args={[23.2, 0.8, 23.2]} />
        <meshStandardMaterial color="#0f121a" roughness={0.85} metalness={0.15} />
      </mesh>
      <mesh position={[0, -0.32, 0]}>
        <boxGeometry args={[23.6, 0.16, 23.6]} />
        <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.4} />
      </mesh>

      {/* Instanced Floor_Tile */}
      <instancedMesh ref={floorRef} args={[undefined, undefined, tiles.length]} receiveShadow>
        <boxGeometry args={[1.92, 0.28, 1.92]} />
        <meshStandardMaterial roughness={0.82} metalness={0.08} />
      </instancedMesh>

      {/* Instanced Wall_Segment */}
      <instancedMesh ref={wallRef} args={[undefined, undefined, walls.length]} castShadow receiveShadow>
        <boxGeometry args={[2.02, 1.9, 0.55]} />
        <meshStandardMaterial color="#252d3f" roughness={0.78} metalness={0.12} />
      </instancedMesh>

      {/* Instanced Pillar */}
      <instancedMesh ref={pillarRef} args={[undefined, undefined, 8]} castShadow receiveShadow>
        <cylinderGeometry args={[0.42, 0.52, 2.3, 6]} />
        <meshStandardMaterial color="#364156" roughness={0.7} metalness={0.2} />
      </instancedMesh>

      {/* Portal_Stairs (North Edge) */}
      <group position={[0, 0, -8.5]}>
        <mesh position={[0, 0.12, 0]} receiveShadow>
          <cylinderGeometry args={[1.6, 1.9, 0.24, 8]} />
          <meshStandardMaterial color="#2c364b" roughness={0.7} />
        </mesh>
        <mesh position={[0, 0.34, 0]} receiveShadow>
          <cylinderGeometry args={[1.15, 1.35, 0.2, 8]} />
          <meshStandardMaterial color="#3b4761" roughness={0.65} />
        </mesh>
        <mesh ref={portalRingRef} position={[0, 1.35, 0]}>
          <torusGeometry args={[0.9, 0.11, 10, 24]} />
          <meshStandardMaterial
            color="#38bdf8"
            emissive="#38bdf8"
            emissiveIntensity={0.4}
            roughness={0.2}
          />
        </mesh>
      </group>
    </group>
  );
}

function HeroMiniature() {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const weaponPivotRef = useRef<THREE.Group>(null);
  const barrierRef = useRef<THREE.Mesh>(null);
  const heroClass = useGameStore((s) => s.gameState.heroClass);
  const clsDef = HERO_CLASSES[heroClass];

  useFrame(({ clock, camera }) => {
    const { world: { hero }, tick } = getRenderFrame();
    const alpha = getRenderAlpha();
    const ix = THREE.MathUtils.lerp(hero.prevX, hero.x, alpha);
    const iz = THREE.MathUtils.lerp(hero.prevZ, hero.z, alpha);

    if (rootRef.current) {
      rootRef.current.position.set(ix, 0, iz);
      rootRef.current.rotation.y = hero.facing;
    }

    // Procedural tabletop miniature animation: hopping walk, squash-on-hit, weapon swing
    if (bodyRef.current) {
      const t = clock.getElapsedTime();
      const hop = hero.isMoving ? Math.abs(Math.sin(t * 14)) * 0.28 : Math.sin(t * 3) * 0.03;
      const sinceHit = tick - hero.lastHitTick;
      const squash = sinceHit >= 0 && sinceHit < 3 ? 0.78 : 1.0;
      const stretch = sinceHit >= 0 && sinceHit < 3 ? 1.18 : 1.0;
      bodyRef.current.position.y = hop;
      bodyRef.current.scale.set(stretch, squash, stretch);
    }

    if (weaponPivotRef.current) {
      const sinceAtk = tick - hero.lastAttackTick;
      if (sinceAtk >= 0 && sinceAtk < 4) {
        const swingProgress = (sinceAtk + alpha) / 4;
        weaponPivotRef.current.rotation.x = -0.8 + Math.sin(swingProgress * Math.PI) * 2.1;
      } else {
        weaponPivotRef.current.rotation.x = THREE.MathUtils.lerp(
          weaponPivotRef.current.rotation.x,
          0.25,
          0.2
        );
      }
    }

    if (barrierRef.current) {
      barrierRef.current.visible = hero.barrier > 0;
    }

    // Smooth isometric camera follow
    const targetCamX = ix * 0.45 + 16;
    const targetCamZ = iz * 0.45 + 16;
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, targetCamX, 0.07);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetCamZ, 0.07);
    camera.lookAt(ix * 0.45, 0, iz * 0.45);
  });

  return (
    <group ref={rootRef}>
      {/* Miniature tabletop base */}
      <mesh position={[0, 0.07, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.58, 0.65, 0.14, 16]} />
        <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.5} />
      </mesh>
      {/* Golden base rim */}
      <mesh position={[0, 0.14, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.52, 0.62, 20]} />
        <meshBasicMaterial color={clsDef.accentHex} />
      </mesh>

      <group ref={bodyRef}>
        {/* Torso */}
        <mesh position={[0, 0.62, 0]} castShadow>
          <boxGeometry args={[0.62, 0.78, 0.44]} />
          <meshStandardMaterial color={clsDef.colorHex} roughness={0.45} metalness={0.25} />
        </mesh>
        {/* Head / Helm */}
        <mesh position={[0, 1.24, 0]} castShadow>
          <boxGeometry args={[0.42, 0.42, 0.42]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.35} metalness={0.4} />
        </mesh>
        {/* Visor */}
        <mesh position={[0, 1.25, 0.22]}>
          <boxGeometry args={[0.3, 0.1, 0.05]} />
          <meshStandardMaterial
            color={clsDef.accentHex}
            emissive={clsDef.accentHex}
            emissiveIntensity={1.6}
          />
        </mesh>
        {/* Offhand Shield */}
        <mesh position={[-0.42, 0.65, 0.12]} castShadow>
          <boxGeometry args={[0.14, 0.56, 0.42]} />
          <meshStandardMaterial color="#475569" roughness={0.4} metalness={0.6} />
        </mesh>
        {/* Pivot Weapon */}
        <group ref={weaponPivotRef} position={[0.44, 0.72, 0.05]}>
          <mesh position={[0, 0.45, 0.18]} castShadow>
            <boxGeometry args={[0.13, 1.15, 0.16]} />
            <meshStandardMaterial
              color={clsDef.accentHex}
              emissive={clsDef.accentHex}
              emissiveIntensity={0.7}
              roughness={0.25}
              metalness={0.7}
            />
          </mesh>
        </group>
      </group>

      {/* Barrier Bubble */}
      <mesh ref={barrierRef} position={[0, 0.85, 0]} visible={false}>
        <sphereGeometry args={[1.05, 16, 12]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.22} wireframe />
      </mesh>
    </group>
  );
}

function InstancedEntities() {
  const meleeRef = useRef<THREE.InstancedMesh>(null);
  const rangedBossRef = useRef<THREE.InstancedMesh>(null);
  const projRef = useRef<THREE.InstancedMesh>(null);
  const lootCubeRef = useRef<THREE.InstancedMesh>(null);
  const lootBeamRef = useRef<THREE.InstancedMesh>(null);
  const telegraphRef = useRef<THREE.InstancedMesh>(null);
  const vfxRef = useRef<THREE.InstancedMesh>(null);

  useFrame(({ clock }) => {
    const { world, tick } = getRenderFrame();
    const alpha = getRenderAlpha();
    const t = clock.getElapsedTime();

    // 1. Enemies split into Mob_Melee & Mob_Ranged_Boss instanced meshes
    if (meleeRef.current && rangedBossRef.current) {
      let mIdx = 0;
      let rbIdx = 0;

      for (const e of world.enemies) {
        const ix = THREE.MathUtils.lerp(e.prevX, e.x, alpha);
        const iz = THREE.MathUtils.lerp(e.prevZ, e.z, alpha);
        const hop = Math.abs(Math.sin(t * 10 + ix + iz)) * 0.14;
        const hitFlash = tick - e.lastHitTick < 2;

        if (e.kind === 'melee' || e.kind === 'elite') {
          if (mIdx >= MAX_MELEE_INSTANCES) continue;
          const s = e.kind === 'elite' ? 1.38 : 0.92;
          dummy.position.set(ix, 0.45 * s + hop, iz);
          dummy.rotation.set(0, e.facing, 0);
          dummy.scale.set(s, hitFlash ? s * 0.78 : s, s);
          dummy.updateMatrix();
          meleeRef.current.setMatrixAt(mIdx, dummy.matrix);
          if (hitFlash) tmpColor.set('#ffffff');
          else if (e.chillTicks > 0) tmpColor.set('#38bdf8');
          else if (e.kind === 'elite') tmpColor.set('#f59e0b');
          else tmpColor.set('#ef4444');
          meleeRef.current.setColorAt(mIdx, tmpColor);
          mIdx++;
        } else {
          if (rbIdx >= MAX_RANGED_BOSS_INSTANCES) continue;
          const isBoss = e.kind === 'boss';
          const s = isBoss ? 2.15 : 0.95;
          dummy.position.set(ix, 0.55 * s + hop * (isBoss ? 0.4 : 1), iz);
          dummy.rotation.set(0, e.facing, 0);
          dummy.scale.set(s, hitFlash ? s * 0.85 : s, s);
          dummy.updateMatrix();
          rangedBossRef.current.setMatrixAt(rbIdx, dummy.matrix);
          if (hitFlash) tmpColor.set('#ffffff');
          else if (isBoss) tmpColor.set('#e11d48');
          else if (e.chillTicks > 0) tmpColor.set('#67e8f9');
          else tmpColor.set('#a855f7');
          rangedBossRef.current.setColorAt(rbIdx, tmpColor);
          rbIdx++;
        }
      }

      // Hide unused slots
      dummy.scale.set(0, 0, 0);
      dummy.position.set(0, -30, 0);
      dummy.updateMatrix();
      for (let i = mIdx; i < MAX_MELEE_INSTANCES; i++) {
        meleeRef.current.setMatrixAt(i, dummy.matrix);
      }
      for (let i = rbIdx; i < MAX_RANGED_BOSS_INSTANCES; i++) {
        rangedBossRef.current.setMatrixAt(i, dummy.matrix);
      }
      meleeRef.current.instanceMatrix.needsUpdate = true;
      if (meleeRef.current.instanceColor) meleeRef.current.instanceColor.needsUpdate = true;
      rangedBossRef.current.instanceMatrix.needsUpdate = true;
      if (rangedBossRef.current.instanceColor) rangedBossRef.current.instanceColor.needsUpdate = true;
    }

    // 2. Projectiles
    if (projRef.current) {
      let idx = 0;
      for (const p of world.projectiles) {
        if (idx >= MAX_PROJECTILES) break;
        const ix = THREE.MathUtils.lerp(p.prevX, p.x, alpha);
        const iz = THREE.MathUtils.lerp(p.prevZ, p.z, alpha);
        dummy.position.set(ix, 0.75, iz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        projRef.current.setMatrixAt(idx, dummy.matrix);
        tmpColor.set(p.color);
        projRef.current.setColorAt(idx, tmpColor);
        idx++;
      }
      dummy.scale.set(0, 0, 0);
      dummy.position.set(0, -30, 0);
      dummy.updateMatrix();
      for (let i = idx; i < MAX_PROJECTILES; i++) {
        projRef.current.setMatrixAt(i, dummy.matrix);
      }
      projRef.current.instanceMatrix.needsUpdate = true;
      if (projRef.current.instanceColor) projRef.current.instanceColor.needsUpdate = true;
    }

    // 3. Loot Drops + Glowing Rarity Beams
    if (lootCubeRef.current && lootBeamRef.current) {
      let idx = 0;
      for (const drop of world.groundLoot) {
        if (drop.collected || idx >= MAX_LOOT) continue;
        const hex = RARITY_META[drop.rarity].hex;
        const beamH =
          drop.rarity === 'unique'
            ? 4.6
            : drop.rarity === 'epic'
              ? 3.4
              : drop.rarity === 'rare'
                ? 2.4
                : 1.3;

        dummy.position.set(drop.x, 0.25 + Math.sin(t * 4 + idx) * 0.08, drop.z);
        dummy.rotation.set(0, t * 2 + idx, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        lootCubeRef.current.setMatrixAt(idx, dummy.matrix);
        tmpColor.set(hex);
        lootCubeRef.current.setColorAt(idx, tmpColor);

        dummy.position.set(drop.x, beamH * 0.5, drop.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(drop.rarity === 'unique' ? 1.5 : 1, beamH, drop.rarity === 'unique' ? 1.5 : 1);
        dummy.updateMatrix();
        lootBeamRef.current.setMatrixAt(idx, dummy.matrix);
        lootBeamRef.current.setColorAt(idx, tmpColor);
        idx++;
      }
      dummy.scale.set(0, 0, 0);
      dummy.position.set(0, -30, 0);
      dummy.updateMatrix();
      for (let i = idx; i < MAX_LOOT; i++) {
        lootCubeRef.current.setMatrixAt(i, dummy.matrix);
        lootBeamRef.current.setMatrixAt(i, dummy.matrix);
      }
      lootCubeRef.current.instanceMatrix.needsUpdate = true;
      if (lootCubeRef.current.instanceColor) lootCubeRef.current.instanceColor.needsUpdate = true;
      lootBeamRef.current.instanceMatrix.needsUpdate = true;
      if (lootBeamRef.current.instanceColor) lootBeamRef.current.instanceColor.needsUpdate = true;
    }

    // 4. Readable AoE Telegraphs
    if (telegraphRef.current) {
      let idx = 0;
      for (const tg of world.telegraphs) {
        if (idx >= MAX_TELEGRAPHS) break;
        const pct = Math.min(1, (tg.elapsedTicks + alpha) / tg.durationTicks);
        const r = tg.radius * (0.25 + 0.75 * pct);
        dummy.position.set(tg.x, 0.04, tg.z);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(r, r, 1);
        dummy.updateMatrix();
        telegraphRef.current.setMatrixAt(idx, dummy.matrix);
        tmpColor.set(tg.color);
        telegraphRef.current.setColorAt(idx, tmpColor);
        idx++;
      }
      dummy.scale.set(0, 0, 0);
      dummy.position.set(0, -30, 0);
      dummy.updateMatrix();
      for (let i = idx; i < MAX_TELEGRAPHS; i++) {
        telegraphRef.current.setMatrixAt(i, dummy.matrix);
      }
      telegraphRef.current.instanceMatrix.needsUpdate = true;
      if (telegraphRef.current.instanceColor) telegraphRef.current.instanceColor.needsUpdate = true;
    }

    // 5. Skill VFX rings
    if (vfxRef.current) {
      let idx = 0;
      for (const v of world.vfx) {
        if (idx >= MAX_VFX) break;
        const progress = 1 - v.ttlTicks / v.maxTicks;
        const r = v.radius * (0.4 + 0.65 * progress);
        dummy.position.set(v.x, 0.16, v.z);
        dummy.rotation.set(-Math.PI / 2, 0, progress * 4);
        dummy.scale.set(r, r, 1);
        dummy.updateMatrix();
        vfxRef.current.setMatrixAt(idx, dummy.matrix);
        const colorMap = {
          whirlwind: '#fbbf24',
          frost_nova: '#67e8f9',
          chain_lightning: '#818cf8',
          dash: '#38bdf8',
          battle_cry: '#fb923c',
          execute: '#f43f5e',
        };
        tmpColor.set(colorMap[v.kind]);
        vfxRef.current.setColorAt(idx, tmpColor);
        idx++;
      }
      dummy.scale.set(0, 0, 0);
      dummy.position.set(0, -30, 0);
      dummy.updateMatrix();
      for (let i = idx; i < MAX_VFX; i++) {
        vfxRef.current.setMatrixAt(i, dummy.matrix);
      }
      vfxRef.current.instanceMatrix.needsUpdate = true;
      if (vfxRef.current.instanceColor) vfxRef.current.instanceColor.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* Mob_Melee */}
      <instancedMesh
        ref={meleeRef}
        args={[undefined, undefined, MAX_MELEE_INSTANCES]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.68, 0.9, 0.68]} />
        <meshStandardMaterial roughness={0.6} metalness={0.15} />
      </instancedMesh>

      {/* Mob_Ranged_Boss */}
      <instancedMesh
        ref={rangedBossRef}
        args={[undefined, undefined, MAX_RANGED_BOSS_INSTANCES]}
        castShadow
        receiveShadow
      >
        <coneGeometry args={[0.48, 1.15, 6]} />
        <meshStandardMaterial roughness={0.45} metalness={0.3} />
      </instancedMesh>

      {/* Projectiles */}
      <instancedMesh ref={projRef} args={[undefined, undefined, MAX_PROJECTILES]}>
        <octahedronGeometry args={[0.24, 0]} />
        <meshBasicMaterial />
      </instancedMesh>

      {/* Loot Cubes */}
      <instancedMesh ref={lootCubeRef} args={[undefined, undefined, MAX_LOOT]}>
        <octahedronGeometry args={[0.24, 0]} />
        <meshBasicMaterial />
      </instancedMesh>

      {/* Glowing Loot Beams */}
      <instancedMesh ref={lootBeamRef} args={[undefined, undefined, MAX_LOOT]}>
        <cylinderGeometry args={[0.04, 0.14, 1, 6]} />
        <meshBasicMaterial transparent opacity={0.48} depthWrite={false} />
      </instancedMesh>

      {/* AoE Telegraphs */}
      <instancedMesh ref={telegraphRef} args={[undefined, undefined, MAX_TELEGRAPHS]}>
        <ringGeometry args={[0.12, 1, 28]} />
        <meshBasicMaterial transparent opacity={0.38} side={THREE.DoubleSide} depthWrite={false} />
      </instancedMesh>

      {/* Skill VFX */}
      <instancedMesh ref={vfxRef} args={[undefined, undefined, MAX_VFX]}>
        <ringGeometry args={[0.68, 1, 24]} />
        <meshBasicMaterial transparent opacity={0.75} side={THREE.DoubleSide} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}

export const Viewport3D: React.FC = () => {
  const ecoMode = useGameStore((s) => s.gameState.ecoMode);
  const paused = useGameStore((s) => s.gameState.paused);
  const simSpeed = useGameStore((s) => s.gameState.simSpeed);
  const activeRiftMods = useGameStore((s) => s.gameState.activeRiftMods);
  const hud = useGameStore((s) => s.hud);
  const toggleEcoMode = useGameStore((s) => s.toggleEcoMode);
  const togglePaused = useGameStore((s) => s.togglePaused);
  const setSimSpeed = useGameStore((s) => s.setSimSpeed);

  const quotaPct = Math.min(100, Math.round((hud.kills / Math.max(1, hud.killQuota)) * 100));
  const hpPct = Math.max(0, Math.min(100, Math.round((hud.heroHp / Math.max(1, hud.heroMaxHp)) * 100)));
  const bossPct = hud.bossMaxHp > 0 ? Math.max(0, Math.round((hud.bossHp / hud.bossMaxHp) * 100)) : 0;

  return (
    <div className="relative w-full h-[54%] min-h-[290px] bg-[#090b10] border-b border-slate-800/80 overflow-hidden select-none">
      {/* 3D Canvas — switches to frameloop="demand" in Eco Mode */}
      <Canvas
        shadows
        orthographic
        frameloop={ecoMode ? 'demand' : 'always'}
        camera={{ position: [16, 19, 16], zoom: 27, near: 0.1, far: 120 }}
        dpr={[1, 1.5]}
      >
        <color attach="background" args={['#090b10']} />
        <ambientLight intensity={0.62} color="#b8c7e8" />
        <directionalLight
          position={[14, 24, 10]}
          intensity={1.55}
          color="#fff3dd"
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-left={-14}
          shadow-camera-right={14}
          shadow-camera-top={14}
          shadow-camera-bottom={-14}
        />
        <pointLight position={[0, 4, -8.5]} intensity={1.8} distance={10} color="#38bdf8" />
        <DungeonEnvironment />
        <HeroMiniature />
        <InstancedEntities />
      </Canvas>

      {/* Eco Mode Low-Power Overlay */}
      {ecoMode && (
        <div className="absolute inset-0 bg-[#090b10]/85 backdrop-blur-sm flex flex-col items-center justify-center gap-2 z-10 pointer-events-none">
          <Leaf className="w-8 h-8 text-emerald-400" />
          <div className="text-sm font-semibold text-emerald-300 tracking-wide uppercase">
            Eco Mode Active — 3D GPU Paused
          </div>
          <div className="text-xs text-slate-400">
            10 Hz Headless Simulation running at {simSpeed}x · Floor {hud.floorNumber} ({quotaPct}%)
          </div>
        </div>
      )}

      {/* Top-Left HUD: Floor Progress & Boss Bar */}
      <div className="absolute top-3 left-3 right-3 flex items-start justify-between gap-2 z-20 pointer-events-none">
        <div className="bg-slate-950/85 border border-slate-800/90 rounded-lg px-3 py-2 backdrop-blur-md min-w-[205px] shadow-lg">
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="font-semibold text-amber-300 tracking-wide">
              FLOOR {hud.floorNumber}
            </span>
            <span className="font-mono text-slate-300">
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
                hud.bossDefeated
                  ? 'bg-sky-400'
                  : hud.bossSpawned
                    ? 'bg-rose-500'
                    : 'bg-amber-400'
              }`}
              style={{ width: `${hud.bossSpawned ? 100 : quotaPct}%` }}
            />
          </div>
          {hud.bossSpawned && !hud.bossDefeated && hud.bossName && (
            <div className="mt-2 pt-1.5 border-t border-slate-800">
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
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            onClick={togglePaused}
            title={paused ? 'Resume Simulation' : 'Pause Simulation'}
            className="px-2 py-1.5 rounded-md bg-slate-950/85 hover:bg-slate-800 border border-slate-700/80 text-slate-200 text-xs flex items-center gap-1 transition cursor-pointer"
          >
            {paused ? <Play className="w-3.5 h-3.5 text-emerald-400" /> : <Pause className="w-3.5 h-3.5" />}
          </button>
          <div className="flex bg-slate-950/85 border border-slate-700/80 rounded-md overflow-hidden text-[11px] font-mono">
            {([1, 2, 4] as const).map((spd) => (
              <button
                key={spd}
                onClick={() => setSimSpeed(spd)}
                className={`px-2 py-1.5 transition cursor-pointer ${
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
            onClick={toggleEcoMode}
            title="Eco Mode pauses 3D GPU rendering while keeping the 10 Hz simulation running"
            className={`px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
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

      <div className="absolute bottom-16 left-3 z-20 rounded-lg border border-slate-800/90 bg-slate-950/85 px-2.5 py-2 shadow-lg backdrop-blur-md">
        <FloorModeControls />
      </div>

      {/* Bottom-Left HUD: Hero HP / Barrier & Active Rift Mods */}
      <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2 z-20 pointer-events-none">
        <div className="bg-slate-950/85 border border-slate-800/90 rounded-lg px-3 py-2 backdrop-blur-md min-w-[205px] shadow-lg">
          <div className="flex items-center justify-between text-xs mb-1">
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
  );
};
