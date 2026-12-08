import { useLayoutEffect, useMemo, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { MathUtils, Vector3, type Camera } from 'three';
import { MAX_DAMAGE_NUMBERS, type DamageNumber } from '../engine/simulation';
import { getRenderAlpha, getRenderConnectionVersion, getRenderFrame } from '../store/gameStore';

const FLOAT_SECONDS = 0.78;
const DRIFT_PIXELS = 32;
const LABEL_FONT = ['bold 15px system-ui', 'bold 19px system-ui'];
const LABEL_COLUMNS = [0, -1, 1, -2, 2];
const EMPTY_SLOT = {
  endsAt: 0,
  x: 0,
  y: 0,
  z: 0,
  screenX: 0,
  screenY: 0,
  offsetX: 0,
  offsetY: 0,
  text: '',
  width: 0,
  crit: false,
};
type LabelSlot = typeof EMPTY_SLOT;

function placeLabel(
  label: LabelSlot,
  slots: LabelSlot[],
  anchor: Vector3,
  camera: Camera,
  width: number,
  height: number,
  now: number,
  reducedMotion: boolean,
) {
  anchor.set(label.x, label.y, label.z).project(camera);
  const x = (label.screenX = (anchor.x + 1) * width * 0.5);
  const y = (label.screenY = (1 - anchor.y) * height * 0.5);
  // Record the positions at birth so labels keep their lanes while they float.
  const baselineGap = 24;
  for (let row = 0; row < 7; row++) {
    for (const column of LABEL_COLUMNS) {
      label.offsetX = column * (label.width + 10);
      label.offsetY = row * baselineGap;
      const labelX = x + label.offsetX;
      const labelY = y - label.offsetY;
      if (labelX - label.width / 2 < 0 || labelX + label.width / 2 > width || labelY < baselineGap)
        continue;
      const overlaps = slots.some((other) => {
        if (other === label || other.endsAt <= now) return false;
        let otherX = other.screenX + other.offsetX;
        let otherY = other.screenY - other.offsetY;
        if (!reducedMotion) {
          anchor.set(other.x, other.y, other.z).project(camera);
          const rise = (1 - (other.endsAt - now) / FLOAT_SECONDS) * DRIFT_PIXELS;
          otherX = (anchor.x + 1) * width * 0.5 + other.offsetX;
          otherY = (1 - anchor.y) * height * 0.5 - other.offsetY - rise;
        }
        return (
          Math.abs(labelX - otherX) < (label.width + other.width) / 2 + 4 &&
          Math.abs(labelY - otherY) < baselineGap
        );
      });
      if (!overlaps) return;
    }
  }
  // Prefer a clipped outlier over obscuring the center of the fight.
  label.offsetX = 0;
}

function floatingHeight(kind: DamageNumber['enemyKind']) {
  switch (kind) {
    case 'boss':
      return 3.8;
    case 'elite':
      return 2.1;
    default:
      return 1.65;
  }
}

// A fixed-size Canvas2D pool keeps feedback out of the WebGL draw budget.
// Anchors are projected every frame so they follow the isometric camera.
export function CombatFeedback({
  overlay,
  ecoMode,
  reducedMotion,
}: {
  overlay: RefObject<HTMLCanvasElement | null>;
  ecoMode: boolean;
  reducedMotion: boolean;
}) {
  const view = useMemo(
    () => ({
      anchor: new Vector3(),
      slots: Array.from({ length: MAX_DAMAGE_NUMBERS }, () => ({ ...EMPTY_SLOT })),
      nextSlot: 0,
      lastId: 0,
      connectionVersion: -1,
      encounterRevision: -1,
    }),
    [],
  );

  useLayoutEffect(() => {
    // Do not move an existing label when the user changes motion mode.
    for (const slot of view.slots) slot.endsAt = 0;
    const canvas = overlay.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  }, [ecoMode, reducedMotion, overlay, view]);

  useFrame(({ camera, gl, size }) => {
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
    const { world, encounterRevision, paused } = getRenderFrame();
    if (
      connectionVersion !== view.connectionVersion ||
      encounterRevision !== view.encounterRevision
    ) {
      view.encounterRevision = encounterRevision;
      view.connectionVersion = connectionVersion;
      view.lastId = 0;
      for (const slot of view.slots) slot.endsAt = 0;
    }

    // The R3F clock restarts on frameloop changes. Labels expire in real time.
    const now = performance.now() / 1000;
    if (paused) {
      for (const slot of view.slots) slot.endsAt = 0;
    }
    for (const hit of ecoMode || paused ? [] : world.damageNumbers) {
      if (hit.id <= view.lastId) continue;
      view.lastId = hit.id;
      const slot = view.slots[view.nextSlot];
      view.nextSlot = (view.nextSlot + 1) % view.slots.length;
      slot.endsAt = now + FLOAT_SECONDS;
      slot.x = hit.x;
      slot.y = floatingHeight(hit.enemyKind);
      slot.z = hit.z;
      slot.text = String(Math.max(1, Math.round(hit.damage)));
      slot.crit = hit.crit;
      context.font = LABEL_FONT[Number(hit.crit)];
      slot.width = context.measureText(slot.text).width;
      placeLabel(slot, view.slots, view.anchor, camera, width, height, now, reducedMotion);
    }

    const alpha = getRenderAlpha();
    for (const enemy of world.enemies) {
      if (enemy.kind !== 'elite' && enemy.kind !== 'boss') continue;
      const boss = enemy.kind === 'boss';
      view.anchor
        .set(
          MathUtils.lerp(enemy.prevX, enemy.x, alpha),
          boss ? 3.47 : 1.92,
          MathUtils.lerp(enemy.prevZ, enemy.z, alpha),
        )
        .project(camera);
      const x = (view.anchor.x + 1) * width * 0.5;
      const y = (1 - view.anchor.y) * height * 0.5;
      const barWidth = boss ? 52 : 34;
      const barHeight = boss ? 9 : 6;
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

    // Paint the hero locator above enemy bars so the white notch survives an overlap.
    const { hero } = world;
    view.anchor
      .set(
        MathUtils.lerp(hero.prevX, hero.x, alpha),
        2.05,
        MathUtils.lerp(hero.prevZ, hero.z, alpha),
      )
      .project(camera);
    const heroX = Math.round((view.anchor.x + 1) * width * 0.5);
    const heroY = Math.round((1 - view.anchor.y) * height * 0.5);
    context.beginPath();
    context.moveTo(heroX - 6, heroY - 5);
    context.lineTo(heroX, heroY);
    context.lineTo(heroX + 6, heroY - 5);
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.strokeStyle = '#090b10';
    context.lineWidth = 5;
    context.stroke();
    context.strokeStyle = '#f8fafc';
    context.lineWidth = 2;
    context.stroke();
    context.lineCap = 'butt';

    if (ecoMode || paused) return;

    context.textAlign = 'center';
    context.textBaseline = 'bottom';
    context.lineJoin = 'round';
    context.lineWidth = 3;
    context.strokeStyle = '#090b10';
    // Draw crits above ordinary numbers when several hits overlap.
    for (const crit of [false, true]) {
      context.font = LABEL_FONT[Number(crit)];
      context.fillStyle = crit ? '#ffd968' : '#f8fafc';
      for (const slot of view.slots) {
        if (slot.crit !== crit || slot.endsAt <= now) continue;
        const remaining = (slot.endsAt - now) / FLOAT_SECONDS;
        // Reduced-motion labels fade in the same screen location even as the camera follows.
        let x = slot.screenX + slot.offsetX;
        let y = slot.screenY - slot.offsetY;
        if (!reducedMotion) {
          view.anchor.set(slot.x, slot.y, slot.z).project(camera);
          x = (view.anchor.x + 1) * width * 0.5 + slot.offsetX;
          y = (1 - view.anchor.y) * height * 0.5 - slot.offsetY - (1 - remaining) * DRIFT_PIXELS;
        }
        context.globalAlpha = Math.min(1, remaining * 3);
        context.strokeText(slot.text, x, y);
        context.fillText(slot.text, x, y);
      }
    }
    context.globalAlpha = 1;
  });

  return null;
}
