import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { HeroClassId } from '../engine/types';
import { getRenderAlpha, getRenderFrame } from '../store/gameStore';

const STEEL = '#b9c9e2';
const HAND_Y = 0.72;
const RIGHT_HAND = 0.44;
const LEFT_HAND = -RIGHT_HAND;
const HAND_Z = 0.05;

function tint(geometry: THREE.BufferGeometry, color: string) {
  const part = geometry.index ? geometry.toNonIndexed() : geometry;
  if (part !== geometry) geometry.dispose();
  const colors = new Float32Array(part.attributes.position.count * 3);
  const { r, g, b } = new THREE.Color(color);
  for (let i = 0; i < colors.length; i += 3) {
    colors[i] = r;
    colors[i + 1] = g;
    colors[i + 2] = b;
  }
  part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return part;
}

function buildAccessories(heroClass: HeroClassId) {
  const fixed: THREE.BufferGeometry[] = [];
  const weapons: { geometry: THREE.BufferGeometry; handX: number }[] = [];
  function weapon(geometry: THREE.BufferGeometry, color: string, handX = RIGHT_HAND) {
    weapons.push({ geometry: tint(geometry, color), handX });
  }

  switch (heroClass) {
    case 'vanguard':
      fixed.push(
        tint(
          new THREE.CylinderGeometry(0.31, 0.27, 0.11, 6)
            .rotateX(Math.PI / 2)
            .translate(LEFT_HAND - 0.09, 0.73, 0.27),
          '#e9b64c',
        ),
      );
      fixed.push(
        tint(
          new THREE.CylinderGeometry(0.245, 0.215, 0.12, 6)
            .rotateX(Math.PI / 2)
            .translate(LEFT_HAND - 0.09, 0.73, 0.3),
          '#344a64',
        ),
      );
      fixed.push(
        tint(new THREE.OctahedronGeometry(0.095).translate(LEFT_HAND - 0.09, 0.73, 0.4), '#f9c96b'),
      );
      weapon(new THREE.BoxGeometry(0.16, 0.67, 0.075).translate(0, 0.47, 0).rotateZ(-0.2), STEEL);
      weapon(
        new THREE.ConeGeometry(0.116, 0.17, 4)
          .rotateY(Math.PI / 4)
          .scale(1, 1, 0.46)
          .translate(0, 0.86, 0)
          .rotateZ(-0.2),
        STEEL,
      );
      weapon(new THREE.BoxGeometry(0.35, 0.082, 0.12).translate(0, 0.15, 0), '#f2b94d');
      weapon(new THREE.BoxGeometry(0.085, 0.25, 0.095), '#6f4a35');
      break;
    case 'arcanist':
      fixed.push(
        tint(
          new THREE.TorusGeometry(0.39, 0.038, 5, 24)
            .rotateX(Math.PI / 2)
            .rotateZ(-0.2)
            .translate(0, 1.53, 0),
          '#83f2ff',
        ),
      );
      weapon(new THREE.CylinderGeometry(0.052, 0.063, 1.46, 6).translate(0, 0.23, 0), '#7555aa');
      weapon(new THREE.TorusGeometry(0.17, 0.042, 5, 12).translate(0, 1.0, 0), '#6d9cff');
      weapon(
        new THREE.OctahedronGeometry(0.135).scale(0.85, 1.45, 0.85).translate(0, 1.0, 0),
        '#92ffff',
      );
      break;
    case 'shadowblade':
      for (const handX of [LEFT_HAND - 0.1, RIGHT_HAND + 0.1]) {
        const angle = Math.sign(handX) * -0.91;
        weapon(
          new THREE.ConeGeometry(0.158, 0.55, 4)
            .rotateY(Math.PI / 4)
            .scale(1, 1, 0.47)
            .translate(0, 0.37, 0)
            .rotateZ(angle),
          '#d9c6ff',
          handX,
        );
        weapon(
          new THREE.BoxGeometry(0.24, 0.065, 0.092).translate(0, 0.08, 0).rotateZ(angle),
          '#633ec2',
          handX,
        );
        weapon(new THREE.BoxGeometry(0.075, 0.18, 0.09).rotateZ(angle), '#34283e', handX);
      }
      break;
  }

  const parts = [...fixed, ...weapons.map(({ geometry }) => geometry)];
  const merged = mergeGeometries(parts)!;
  const position = (merged.getAttribute('position') as THREE.BufferAttribute).setUsage(
    THREE.DynamicDrawUsage,
  );
  const normal = (merged.getAttribute('normal') as THREE.BufferAttribute).setUsage(
    THREE.DynamicDrawUsage,
  );
  const swingingParts = weapons.map(({ geometry, handX }) => ({
    positions: geometry.getAttribute('position').array,
    normals: geometry.getAttribute('normal').array,
    handX,
  }));
  let weaponStart = 0;
  for (const geometry of fixed) weaponStart += geometry.getAttribute('position').count;
  for (const geometry of parts) geometry.dispose();

  function swing(angle: number) {
    let output = weaponStart;
    for (const part of swingingParts) {
      // The second dagger counters the main-hand strike.
      const rotation = heroClass === 'shadowblade' && part.handX < 0 ? -angle * 0.65 : angle;
      const sine = Math.sin(rotation);
      const cosine = Math.cos(rotation);
      for (let i = 0; i < part.positions.length; i += 3) {
        const px = part.positions[i];
        const py = part.positions[i + 1];
        const pz = part.positions[i + 2];
        const nx = part.normals[i];
        const ny = part.normals[i + 1];
        const nz = part.normals[i + 2];
        position.setXYZ(
          output,
          px + part.handX,
          py * cosine - pz * sine + HAND_Y,
          py * sine + pz * cosine + HAND_Z,
        );
        normal.setXYZ(output, nx, ny * cosine - nz * sine, ny * sine + nz * cosine);
        output++;
      }
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
  }

  swing(0.25);
  return { geometry: merged, swing };
}

export function HeroAccessories({
  heroClass,
  reducedMotion,
}: {
  heroClass: HeroClassId;
  reducedMotion: boolean;
}) {
  const gear = useMemo(() => buildAccessories(heroClass), [heroClass]);
  const angle = useRef(0.25);
  useEffect(() => () => gear.geometry.dispose(), [gear]);

  useFrame(() => {
    const { tick, world } = getRenderFrame();
    const sinceAttack = tick - world.hero.lastAttackTick;
    const target = reducedMotion
      ? 0.25
      : sinceAttack >= 0 && sinceAttack < 4
        ? -0.8 + Math.sin(((sinceAttack + getRenderAlpha()) * Math.PI) / 4) * 2.1
        : THREE.MathUtils.lerp(angle.current, 0.25, 0.2);
    if (Math.abs(target - angle.current) < 0.002) return;
    angle.current = target;
    gear.swing(target);
  });

  return (
    <mesh geometry={gear.geometry} frustumCulled={false} castShadow>
      <meshStandardMaterial
        vertexColors
        roughness={0.45}
        metalness={0.3}
        emissive={heroClass === 'arcanist' ? '#4888b0' : '#000000'}
        emissiveIntensity={heroClass === 'arcanist' ? 0.38 : 0}
      />
    </mesh>
  );
}
