import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RARITY_META } from '../engine/data';
import { getRenderAlpha, getRenderFrame } from '../store/gameStore';
import { ColoredMeshBatch, trianglePositions } from './ColoredMeshBatch';

const MAX_PROJECTILES = 80;
const MAX_LOOT = 48;
const MAX_TELEGRAPHS = 16;
const MAX_VFX = 24;
const projectile = trianglePositions(new THREE.OctahedronGeometry(0.24));
const beam = trianglePositions(new THREE.CylinderGeometry(0.04, 0.14, 1, 6));
const telegraph = trianglePositions(new THREE.RingGeometry(0.12, 1, 28).rotateX(-Math.PI / 2));
const skillRing = trianglePositions(new THREE.RingGeometry(0.68, 1, 24).rotateX(-Math.PI / 2));
const portalRing = trianglePositions(new THREE.TorusGeometry(0.79, 0.055, 6, 24));
const barrierRing = trianglePositions(new THREE.TorusGeometry(1.05, 0.021, 4, 18));
const skillColors = {
  whirlwind: '#fbbf24',
  frost_nova: '#67e8f9',
  chain_lightning: '#818cf8',
  dash: '#38bdf8',
  battle_cry: '#fb923c',
  execute: '#f43f5e',
};

const capacity =
  projectile.count * MAX_PROJECTILES +
  (projectile.count + beam.count) * MAX_LOOT +
  telegraph.count * MAX_TELEGRAPHS +
  skillRing.count * MAX_VFX +
  portalRing.count +
  3 * barrierRing.count;

export function DungeonEffects({ reducedMotion }: { reducedMotion: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const batch = useMemo(() => new ColoredMeshBatch(capacity), []);
  const transform = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);
  useEffect(() => () => batch.dispose(), [batch]);

  useFrame(({ clock }) => {
    const { world } = getRenderFrame();
    const alpha = getRenderAlpha();
    const t = clock.getElapsedTime();

    const { portalPos, bossDefeated } = world.floorData;
    if (bossDefeated) {
      transform.position.set(portalPos.x, 1.26, portalPos.z - 0.22);
      transform.rotation.set(
        0,
        reducedMotion ? 0 : Math.sin(t * 2) * 0.24,
        reducedMotion ? 0 : t * 1.6,
      );
      transform.scale.setScalar(reducedMotion ? 1 : 1 + Math.sin(t * 5) * 0.08);
      transform.updateMatrix();
      batch.append(portalRing, transform.matrix, color.set('#80eaff'), 0.94);
    }

    transform.rotation.set(0, 0, 0);
    for (let i = 0; i < Math.min(world.telegraphs.length, MAX_TELEGRAPHS); i++) {
      const tg = world.telegraphs[i];
      const progress = Math.min(1, (tg.elapsedTicks + alpha) / tg.durationTicks);
      const radius = reducedMotion ? tg.radius : tg.radius * (0.25 + 0.75 * progress);
      transform.position.set(tg.x, 0.04, tg.z);
      transform.scale.set(radius, 1, radius);
      transform.updateMatrix();
      // Keep the full danger area visible, with opacity indicating time to impact.
      batch.append(
        telegraph,
        transform.matrix,
        color.set(tg.color),
        reducedMotion ? 0.28 + 0.16 * progress : 0.38,
      );
    }

    for (let i = 0; i < Math.min(world.vfx.length, MAX_VFX); i++) {
      const vfx = world.vfx[i];
      const progress = 1 - vfx.ttlTicks / vfx.maxTicks;
      const radius = reducedMotion ? vfx.radius : vfx.radius * (0.4 + 0.65 * progress);
      transform.position.set(vfx.x, 0.16, vfx.z);
      transform.scale.set(radius, 1, radius);
      transform.updateMatrix();
      batch.append(skillRing, transform.matrix, color.set(skillColors[vfx.kind]), 0.75);
    }

    let lootCount = 0;
    for (const drop of world.groundLoot) {
      if (lootCount >= MAX_LOOT) break;
      if (drop.collected) continue;
      const beamHeight = { unique: 4.6, epic: 3.4, rare: 2.4, magic: 1.3, common: 1.3 }[
        drop.rarity
      ];
      const beamWidth = drop.rarity === 'unique' ? 1.5 : 1;
      color.set(RARITY_META[drop.rarity].hex);

      transform.position.set(drop.x, beamHeight / 2, drop.z);
      transform.scale.set(beamWidth, beamHeight, beamWidth);
      transform.rotation.set(0, 0, 0);
      transform.updateMatrix();
      batch.append(beam, transform.matrix, color, 0.48);

      transform.position.set(
        drop.x,
        0.25 + (reducedMotion ? 0 : Math.sin(t * 4 + lootCount) * 0.08),
        drop.z,
      );
      transform.scale.setScalar(1);
      transform.rotation.y = reducedMotion ? 0 : t * 2 + lootCount;
      transform.updateMatrix();
      batch.append(projectile, transform.matrix, color);
      lootCount++;
    }

    transform.rotation.set(0, 0, 0);
    transform.scale.setScalar(1);
    for (let i = 0; i < Math.min(world.projectiles.length, MAX_PROJECTILES); i++) {
      const p = world.projectiles[i];
      transform.position.set(
        THREE.MathUtils.lerp(p.prevX, p.x, alpha),
        0.75,
        THREE.MathUtils.lerp(p.prevZ, p.z, alpha),
      );
      transform.updateMatrix();
      batch.append(projectile, transform.matrix, color.set(p.color));
    }

    const { hero } = world;
    if (hero.barrier > 0) {
      transform.position.set(
        THREE.MathUtils.lerp(hero.prevX, hero.x, alpha),
        0.85,
        THREE.MathUtils.lerp(hero.prevZ, hero.z, alpha),
      );
      color.set('#38bdf8');
      transform.updateMatrix();
      batch.append(barrierRing, transform.matrix, color, 0.48);
      transform.rotation.y = Math.PI / 2;
      transform.updateMatrix();
      batch.append(barrierRing, transform.matrix, color, 0.48);
      transform.rotation.set(Math.PI / 2, 0, 0);
      transform.updateMatrix();
      batch.append(barrierRing, transform.matrix, color, 0.48);
    }

    batch.flush();
    if (mesh.current) mesh.current.visible = batch.drawRange.count > 0;
  });

  return (
    <mesh ref={mesh} name="DungeonEffects" geometry={batch} frustumCulled={false}>
      <meshBasicMaterial vertexColors transparent depthWrite={false} />
    </mesh>
  );
}
