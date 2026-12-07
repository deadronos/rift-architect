import { useLayoutEffect, useMemo, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { MathUtils, Vector3 } from 'three';
import { MAX_DAMAGE_NUMBERS, type DamageNumber } from '../engine/simulation';
import { getRenderAlpha, getRenderConnectionVersion, getRenderFrame } from '../store/gameStore';

const FLOAT_SECONDS = 0.78;
const EMPTY_SLOT = { endsAt: 0, x: 0, y: 0, z: 0, offset: 0, text: '', crit: false };

function floatingHeight(kind: DamageNumber['enemyKind']) {
  switch (kind) {
    case 'boss': return 3.2;
    case 'elite': return 2.1;
    default: return 1.65;
  }
}

// A fixed-size Canvas2D pool keeps feedback out of the WebGL draw budget.
// Anchors are projected every frame so they follow the isometric camera.
export function CombatFeedback({
  overlay,
  ecoMode,
}: {
  overlay: RefObject<HTMLCanvasElement | null>;
  ecoMode: boolean;
}) {
  const view = useMemo(() => ({
    anchor: new Vector3(),
    slots: Array.from({ length: MAX_DAMAGE_NUMBERS }, () => ({ ...EMPTY_SLOT })),
    nextSlot: 0,
    lastId: 0,
    connectionVersion: -1,
  }), []);

  useLayoutEffect(() => {
    if (!ecoMode) return;
    for (const slot of view.slots) slot.endsAt = 0;
    const canvas = overlay.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  }, [ecoMode, overlay, view]);

  useFrame(({ camera, clock, gl, size }) => {
    const canvas = overlay.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const { width, height } = size;
    const dpr = gl.getPixelRatio();
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    camera.updateMatrixWorld();

    const connectionVersion = getRenderConnectionVersion();
    if (connectionVersion !== view.connectionVersion) {
      view.connectionVersion = connectionVersion;
      view.lastId = 0;
      for (const slot of view.slots) slot.endsAt = 0;
    }

    const { world } = getRenderFrame();
    const now = clock.getElapsedTime();
    for (const hit of ecoMode ? [] : world.damageNumbers) {
      if (hit.id <= view.lastId) continue;
      view.lastId = hit.id;
      const slot = view.slots[view.nextSlot];
      view.nextSlot = (view.nextSlot + 1) % view.slots.length;
      slot.endsAt = now + FLOAT_SECONDS;
      slot.x = hit.x;
      slot.y = floatingHeight(hit.enemyKind);
      slot.z = hit.z;
      slot.offset = ((hit.id % 5) - 2) * 7;
      slot.text = String(Math.max(1, Math.round(hit.damage)));
      slot.crit = hit.crit;
    }

    const alpha = getRenderAlpha();
    for (const enemy of world.enemies) {
      if (enemy.kind !== 'elite' && enemy.kind !== 'boss') continue;
      const boss = enemy.kind === 'boss';
      view.anchor.set(
        MathUtils.lerp(enemy.prevX, enemy.x, alpha),
        boss ? 2.93 : 1.82,
        MathUtils.lerp(enemy.prevZ, enemy.z, alpha),
      ).project(camera);
      const x = (view.anchor.x + 1) * width * 0.5;
      const y = (1 - view.anchor.y) * height * 0.5;
      const barWidth = boss ? 52 : 34;
      const barHeight = boss ? 7 : 6;
      const left = Math.round(x - barWidth / 2);
      const top = Math.round(y - barHeight / 2);
      const ratio = MathUtils.clamp(enemy.hp / Math.max(1, enemy.maxHp), 0, 1);

      context.fillStyle = '#090b10';
      context.fillRect(left, top, barWidth, barHeight);
      context.fillStyle = boss ? '#601833' : '#57320f';
      context.fillRect(left + 1, top + 1, barWidth - 2, barHeight - 2);
      context.fillStyle = boss ? '#fb7185' : '#fbbf24';
      context.fillRect(left + 1, top + 1, (barWidth - 2) * ratio, barHeight - 2);
    }

    if (ecoMode) return;

    context.textAlign = 'center';
    context.textBaseline = 'bottom';
    context.lineJoin = 'round';
    context.lineWidth = 3;
    context.strokeStyle = '#090b10';
    // Draw crits above ordinary numbers when several hits overlap.
    for (const crit of [false, true]) {
      context.font = crit ? 'bold 19px system-ui' : 'bold 15px system-ui';
      context.fillStyle = crit ? '#ffd968' : '#f8fafc';
      for (const slot of view.slots) {
        if (slot.crit !== crit || slot.endsAt <= now) continue;
        const remaining = (slot.endsAt - now) / FLOAT_SECONDS;
        view.anchor.set(slot.x, slot.y, slot.z).project(camera);
        const x = (view.anchor.x + 1) * width * 0.5 + slot.offset * (1.3 - remaining * 0.3);
        const y = (1 - view.anchor.y) * height * 0.5 - (1 - remaining) * 32;
        context.globalAlpha = Math.min(1, remaining * 3);
        context.strokeText(slot.text, x, y);
        context.fillText(slot.text, x, y);
      }
    }
    context.globalAlpha = 1;
  });

  return null;
}
