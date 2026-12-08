import { zlibSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyBuildCode, decodeBuildCode, exportBuildCode, reviewBuildCode } from './buildCodes';
import { loadFromLocalStorage, saveToLocalStorage } from './persistence';
import { createPlayerActionHandler } from './playerActions';
import { createInitialGameState, createSimWorld } from './simulation';
import {
  createSimulationDriver,
  type SavedMutation,
  type SimulationEvent,
} from './simulationDriver';

function buildFixture() {
  const author = createInitialGameState();
  author.gambits[0].condition = {
    all: [
      { subject: 'hero_hp', comparator: '<', value: 0.53 },
      { subject: 'melee_count', comparator: '>=', value: 2 },
    ],
  };
  author.gambits.push({
    id: 'authors-slot-id',
    enabled: false,
    skillId: 'battle_cry',
    conditionId: 'boss_present',
    lastTriggeredTick: 8310,
  });
  author.lootFilter.tier1Unlocked = true;
  author.lootFilter.tier2Unlocked = true;
  author.lootFilter.tier3Unlocked = true;
  author.lootFilter.tier3AutoEquipEnabled = true;
  author.lootFilter.autoSalvageRarities.magic = true;
  author.lootFilter.weights.skillLevel = 24;
  author.lootFilter.tier2Rules[0].operator = 'or';
  author.lootFilter.tier2Rules[0].slot = 'ring';
  author.paragonRanks.filter_logic_gate = 1;
  author.paragonRanks.extra_skill_slot = 1;
  author.paragonRanks.global_damage = 2;
  author.paragonRanks.clear_speed = 1;
  author.floor = 73;
  author.paragonPoints = 5000;
  author.salvageShards = 43100;
  return author;
}

function encodeFixture(value: unknown): string {
  const buffer = zlibSync(new TextEncoder().encode(JSON.stringify(value)));
  return (
    'RA-B1.' +
    btoa(String.fromCharCode(...buffer))
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('build codes', () => {
  it('round-trips rules including custom conditions and spends only the recipient’s own points', () => {
    const author = buildFixture();
    const code = exportBuildCode(author);
    expect(code.length).toBeLessThan(800);
    const encodedRules = decodeBuildCode(code);
    expect(encodedRules.gambits[0].condition).toEqual(author.gambits[0].condition);
    expect(encodedRules.gambits[3]).not.toHaveProperty('id');
    expect(encodedRules.gambits[3]).not.toHaveProperty('lastTriggeredTick');
    expect(encodedRules.filter).not.toHaveProperty('tier3Unlocked');
    expect(encodedRules.filter.tier2Rules[0]).not.toHaveProperty('id');
    expect(encodedRules).not.toHaveProperty('floor');
    expect(encodedRules).not.toHaveProperty('paragonPoints');
    expect(encodedRules).not.toHaveProperty('inventory');

    const recipient = createInitialGameState();
    recipient.paragonPoints = 50;
    recipient.floor = 9;
    recipient.tick = 1234;
    recipient.salvageShards = 35;
    const original = structuredClone(recipient);
    expect(reviewBuildCode(recipient, code)).toMatchObject({
      ok: true,
      cost: 36,
      gambitCount: 4,
      filterRuleCount: 1,
    });
    expect(recipient).toEqual(original);

    expect(applyBuildCode(recipient, code, 36)).toEqual({ ok: true });
    expect(exportBuildCode(recipient)).toBe(code);
    expect(recipient).toMatchObject({
      floor: 9,
      tick: 1234,
      paragonPoints: 14,
      salvageShards: 35,
      equipment: original.equipment,
      inventory: original.inventory,
      lootFilter: { tier1Unlocked: false, tier2Unlocked: false, tier3Unlocked: false },
    });
    expect(recipient.gambits[3].id).not.toBe(author.gambits[3].id);
    expect(recipient.gambits[3].lastTriggeredTick).toBe(-999);
  });

  it('tells players with an empty imported Gambit queue how to share their build', () => {
    const state = createInitialGameState();
    state.gambits = [];
    expect(() => exportBuildCode(state)).toThrow(
      'Add at least one Gambit slot before sharing your build.',
    );
    const rules = decodeBuildCode(exportBuildCode(createInitialGameState()));
    expect(() => decodeBuildCode(encodeFixture({ ...rules, gambits: [] }))).toThrow(
      'Invalid or unsupported Rift Architect build code.',
    );
  });

  it('rejects invalid codes, unsupported versions, unknown rules and extra save fields without changing the state', () => {
    const state = createInitialGameState();
    const before = structuredClone(state);
    const code = exportBuildCode(state);
    const rules = decodeBuildCode(code);
    const invalid = [
      '',
      'invalid',
      code.replace('RA-B1.', 'RA-B9.'),
      code.slice(0, -6),
      'RA-B1.' + 'x'.repeat(12289),
      encodeFixture({ ...rules, floor: 999 }),
      encodeFixture({ ...rules, paragon: { extra_skill_slot: 999 } }),
      encodeFixture({
        ...rules,
        gambits: [
          {
            ...rules.gambits[0],
            condition: { all: [{ subject: 'unknown', comparator: '==', value: 1 }] },
          },
        ],
      }),
      encodeFixture({ ...rules, filter: { ...rules.filter, tier1Unlocked: true } }),
      encodeFixture({
        ...rules,
        filter: { ...rules.filter, weights: { ...rules.filter.weights, armor: 900 } },
      }),
    ];
    for (const input of invalid) {
      expect(reviewBuildCode(state, input)).toMatchObject({ ok: false });
      expect(applyBuildCode(state, input, 0)).toMatchObject({ ok: false });
      expect(state).toEqual(before);
    }
  });

  it('rejects overspending, incompatible permanent picks, missing prerequisites and over-cap slot counts atomically', () => {
    const state = createInitialGameState();
    const code = exportBuildCode(buildFixture());
    expect(reviewBuildCode(state, code)).toMatchObject({
      ok: false,
      error: expect.stringContaining('36 unspent Paragon points'),
    });
    const rules = decodeBuildCode(code);
    state.paragonPoints = 50;
    const before = structuredClone(state);

    expect(applyBuildCode(state, code, 37)).toMatchObject({
      ok: false,
      error: expect.stringContaining('Review the build again'),
    });
    expect(
      applyBuildCode(state, encodeFixture({ ...rules, paragon: { extra_skill_slot: 1 } }), 8),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining('prerequisite'),
    });
    expect(applyBuildCode(state, encodeFixture({ ...rules, paragon: {} }), 0)).toMatchObject({
      ok: false,
      error: expect.stringContaining('more rules'),
    });
    expect(state).toEqual(before);
    state.paragonRanks.global_damage = 3;
    expect(applyBuildCode(state, code, 0)).toMatchObject({
      ok: false,
      error: expect.stringContaining('cannot be reset'),
    });
    expect(state.paragonRanks.global_damage).toBe(3);
    expect(state.paragonPoints).toBe(50);
  });

  it('preserves imported disabled auto-equip until a later legitimate tier unlock', () => {
    const source = createInitialGameState();
    source.lootFilter.tier3Unlocked = true;
    source.lootFilter.tier3AutoEquipEnabled = false;
    const recipient = createInitialGameState();
    recipient.lootFilter.tier1Unlocked = true;
    recipient.lootFilter.tier2Unlocked = true;
    recipient.salvageShards = 380;
    expect(applyBuildCode(recipient, exportBuildCode(source), 0)).toEqual({ ok: true });
    expect(recipient.lootFilter.tier3Unlocked).toBe(false);
    expect(recipient.salvageShards).toBe(380);
    createPlayerActionHandler({ state: recipient, world: createSimWorld(recipient) })([
      'unlockFilterTier',
      3,
    ]);
    expect(recipient.lootFilter.tier3Unlocked).toBe(true);
    expect(recipient.lootFilter.tier3AutoEquipEnabled).toBe(false);
    expect(recipient.salvageShards).toBe(0);
  });

  it('a fresh build code keeps the normal auto-equip default when Tier 3 is later unlocked', () => {
    const state = createInitialGameState();
    const code = exportBuildCode(state);
    expect(decodeBuildCode(code).filter.tier3AutoEquipEnabled).toBe(true);
    expect(applyBuildCode(state, code, 0)).toEqual({ ok: true });
    expect(state.lootFilter).toMatchObject({
      tier3Unlocked: false,
      tier3AutoEquipEnabled: false,
      tier3AutoEquipOnUnlock: true,
    });
    expect(exportBuildCode(state)).toBe(code);
  });

  it('replays a durable build mutation exactly once and reports a separate worker result', () => {
    const state = createInitialGameState();
    state.paused = true;
    state.paragonPoints = 50;
    const mutation: SavedMutation = {
      type: 'build',
      mutationId: 6,
      encoded: exportBuildCode(buildFixture()),
      expectedCost: 36,
    };
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    const now = Date.now();
    expect(saveToLocalStorage(state, now, [mutation])).toMatchObject({ ok: true });
    const restored = loadFromLocalStorage();
    expect(restored?.pendingMutations).toEqual([mutation]);
    const events: SimulationEvent[] = [];
    const driver = createSimulationDriver(
      (event) => events.push(structuredClone(event)),
      () => ({ monotonicMs: 0, wallMs: now }),
      () => {
        throw new Error('Unexpected queued simulation');
      },
    );
    driver.receive({
      type: 'init',
      state: restored!.state,
      elapsedSeconds: 0,
      visible: true,
      pendingMutations: restored!.pendingMutations,
    });
    expect(events.at(-1)).toEqual({ type: 'build-result', requestId: 6, ok: true });
    driver.receive(mutation);
    const checkpoint = events.filter((event) => event.type === 'checkpoint').at(-1);
    expect(checkpoint?.appliedMutationId).toBe(6);
    expect(checkpoint?.state.paragonPoints).toBe(14);
    expect(checkpoint?.state.gambits).toHaveLength(4);
  });
});
