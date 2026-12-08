import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFirstRunGuidanceSnapshot, RECENTLY_FIRED_WINDOW_TICKS } from './firstRunGuidance';
import { exportSaveString, importSaveString } from './persistence';
import { createPlayerActionHandler } from './playerActions';
import { createInitialGameState, createSimWorld, stepSimulation } from './simulation';
import { createSimulationDriver, type SimulationEvent } from './simulationDriver';
import { buildHudSnapshot } from './simulationPresentation';

function seededRng(seed = 0x4152) {
  return () => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return seed / 0x1_000_000_000;
  };
}

function legacySave(state: object): string {
  const json = JSON.stringify({ v: 1, savedAt: 1_767_225_600_000, state });
  return btoa(
    Array.from(new TextEncoder().encode(json), (byte) => String.fromCharCode(byte)).join(''),
  );
}

afterEach(() => vi.restoreAllMocks());

describe('First-run guidance (#49)', () => {
  it('guides kill quota -> boss clear -> Gambit edit -> edited rule fire -> dismiss on a fresh run', () => {
    const rng = seededRng(0x4152);
    const state = createInitialGameState();
    const world = createSimWorld(state, rng);
    const handle = createPlayerActionHandler({ state, world });

    // 1. Fresh state starts on kill_quota
    const initial = getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world));
    expect(initial).toMatchObject({
      step: 'kill_quota',
      visible: true,
      firstBossDefeated: false,
      kills: 0,
      killQuota: 14,
      editedGambit: null,
    });

    // 2. Advance until Floor 1 Boss spawns -> defeat_boss
    let sawBossStep = false;
    for (let i = 0; i < 400; i++) {
      stepSimulation(state, world, rng);
      const snap = getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world));
      if (snap.step === 'defeat_boss') {
        sawBossStep = true;
        expect(snap.bossHpPct).toBeGreaterThan(0);
        expect(snap.bossName).toBeTruthy();
        break;
      }
    }
    expect(sawBossStep).toBe(true);

    // 3. Advance until Floor 1 Boss is defeated -> inspect_gambit
    let sawInspectStep = false;
    for (let i = 0; i < 400; i++) {
      stepSimulation(state, world, rng);
      const snap = getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world));
      if (snap.step === 'inspect_gambit') {
        sawInspectStep = true;
        expect(snap.firstBossDefeated).toBe(true);
        break;
      }
    }
    expect(sawInspectStep).toBe(true);

    // Finish walking through portal to Floor 2 and verify inspect_gambit persists
    for (let i = 0; i < 100 && state.floor === 1; i++) {
      stepSimulation(state, world, rng);
    }
    expect(state.floor).toBe(2);
    expect(getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world)).step).toBe('inspect_gambit');

    // 4. Edit Slot 2 (Whirlwind) from >= 3 melee to >= 1 melee -> watch_edited_fire
    handle(['updateGambit', 'gambit_2', { conditionId: 'enemies_melee_1' }]);
    const watching = getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world));
    expect(watching.step).toBe('watch_edited_fire');
    expect(watching.editedGambit).toMatchObject({
      id: 'gambit_2',
      skillName: 'Whirlwind',
      conditionShort: '≥ 1 Melee',
      firedSinceEdit: false,
      recentlyFired: false,
      fireCount: 0,
    });

    // 5. Step simulation until the edited rule fires -> edited_rule_fired
    let firedTick: number | null = null;
    for (let i = 0; i < 200; i++) {
      stepSimulation(state, world, rng);
      const snap = getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world));
      if (snap.step === 'edited_rule_fired') {
        firedTick = state.tick;
        expect(snap.editedGambit).toMatchObject({
          id: 'gambit_2',
          firedSinceEdit: true,
          recentlyFired: true,
          fireCount: 1,
        });
        break;
      }
    }
    expect(firedTick).not.toBeNull();

    // Advance past the recent flash window while pausing skill cooldown/firing checks by checking window boundary
    const snapshotAtWindowEdge = getFirstRunGuidanceSnapshot(
      {
        ...state,
        tick: (firedTick ?? 0) + RECENTLY_FIRED_WINDOW_TICKS + 1,
      },
      buildHudSnapshot(world),
    );
    expect(snapshotAtWindowEdge.step).toBe('edited_rule_fired');
    expect(snapshotAtWindowEdge.editedGambit?.recentlyFired).toBe(false);

    // 6. Dismiss hides guidance permanently for this save
    handle(['dismissFirstRunGuidance']);
    const dismissed = getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world));
    expect(dismissed.step).toBe('dismissed');
    expect(dismissed.visible).toBe(false);
  });

  it('ignores no-op or disabling edits, resets when re-edited, and supports priority reorder', () => {
    const state = createInitialGameState();
    state.firstRunGuidance.firstBossDefeated = true;
    state.floor = 2;
    const world = createSimWorld(state, seededRng(7));
    const handle = createPlayerActionHandler({ state, world });

    // No-op update does not count
    handle(['updateGambit', 'gambit_2', { conditionId: 'enemies_melee_3' }]);
    expect(getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world)).step).toBe('inspect_gambit');

    // Disabling a slot does not advance to watch_edited_fire
    handle(['updateGambit', 'gambit_2', { enabled: false }]);
    expect(getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world)).step).toBe('inspect_gambit');

    // Re-enabling counts as an active edit
    handle(['updateGambit', 'gambit_2', { enabled: true }]);
    expect(getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world)).step).toBe(
      'watch_edited_fire',
    );
    expect(state.firstRunGuidance.editedGambitId).toBe('gambit_2');

    // Disabling the tracked slot clears tracking back to inspect_gambit
    handle(['updateGambit', 'gambit_2', { enabled: false }]);
    expect(getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world)).step).toBe('inspect_gambit');
    expect(state.firstRunGuidance.editedGambitId).toBeNull();

    // Invalid move direction is ignored and does not mark an edit
    handle(['moveGambit', 'gambit_3', 0 as unknown as -1]);
    expect(state.firstRunGuidance.editedGambitId).toBeNull();

    // Reordering an enabled slot tracks that slot and detects when it fires
    handle(['moveGambit', 'gambit_3', -1]);
    expect(state.firstRunGuidance.editedGambitId).toBe('gambit_3');

    // Removing the tracked slot clears tracking cleanly
    handle(['removeGambit', 'gambit_3']);
    expect(getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world)).step).toBe('inspect_gambit');
  });

  it('resets fire tracking when the player makes a subsequent edit and survives early edits', () => {
    const rng = seededRng(99);
    const state = createInitialGameState();
    const world = createSimWorld(state, rng);
    const handle = createPlayerActionHandler({ state, world });

    // Edit while still on Floor 1 before boss defeat
    handle(['updateGambit', 'gambit_3', { skillId: 'chain_lightning', conditionId: 'in_combat' }]);
    expect(getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world)).step).toBe('kill_quota');

    // Step until Chain Lightning fires in combat during Floor 1
    for (let i = 0; i < 40; i++) {
      stepSimulation(state, world, rng);
    }
    expect(state.firstRunGuidance.editedRuleFireCount).toBeGreaterThanOrEqual(1);

    // Once boss is defeated, guidance reflects the already-verified edit
    state.firstRunGuidance.firstBossDefeated = true;
    const afterBoss = getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world));
    expect(afterBoss.step).toBe('edited_rule_fired');
    expect(afterBoss.editedGambit?.skillName).toBe('Chain Lightning');

    // Making another edit watches the new rule until it fires
    handle(['updateGambit', 'gambit_2', { conditionId: 'enemies_melee_1' }]);
    const reEdited = getFirstRunGuidanceSnapshot(state, buildHudSnapshot(world));
    expect(reEdited.step).toBe('watch_edited_fire');
    expect(reEdited.editedGambit).toMatchObject({
      id: 'gambit_2',
      firedSinceEdit: false,
      fireCount: 0,
    });
  });

  it('maintains save round-trip fidelity and handles legacy/invalid guidance saves safely', () => {
    const state = createInitialGameState();
    state.firstRunGuidance = {
      dismissed: false,
      firstBossDefeated: true,
      editedGambitId: 'gambit_2',
      editedAtTick: 120,
      editedRuleFiredAtTick: 145,
      editedRuleFireCount: 2,
    };
    const encoded = exportSaveString(state, state.lastSavedAt);
    expect(importSaveString(encoded)).toEqual(state);

    // Progressed legacy save without firstRunGuidance auto-dismisses so veterans aren't interrupted
    const { firstRunGuidance: _omitted, ...withoutGuidance } = createInitialGameState();
    const veteranLegacy = importSaveString(
      legacySave({
        ...withoutGuidance,
        floor: 8,
        maxFloorThisSeason: 8,
        clearedFloorRanges: [[1, 7]],
      }),
    );
    expect(veteranLegacy.firstRunGuidance.dismissed).toBe(true);
    expect(veteranLegacy.firstRunGuidance.firstBossDefeated).toBe(true);

    // Fresh legacy save without firstRunGuidance starts active on Floor 1
    const freshLegacy = importSaveString(legacySave(withoutGuidance));
    expect(freshLegacy.firstRunGuidance.dismissed).toBe(false);
    expect(freshLegacy.firstRunGuidance.firstBossDefeated).toBe(false);

    // Malformed firstRunGuidance is rejected
    expect(() =>
      importSaveString(
        legacySave({
          ...withoutGuidance,
          firstRunGuidance: [],
        }),
      ),
    ).toThrow('Invalid Rift Architect save string');
  });

  it('persists dismissal across driver checkpoints and resets on hard reset', () => {
    const events: SimulationEvent[] = [];
    const driver = createSimulationDriver(
      (event) => events.push(event),
      () => ({ wallMs: 1_000_000, monotonicMs: 100 }),
      () => {},
    );

    driver.receive({
      type: 'init',
      state: createInitialGameState(),
      elapsedSeconds: 0,
      visible: true,
    });
    driver.receive({
      type: 'action',
      mutationId: 1,
      action: ['dismissFirstRunGuidance'],
    });

    const latestAfterDismiss = events.filter((e) => e.type === 'checkpoint').at(-1);
    expect(
      latestAfterDismiss?.type === 'checkpoint' &&
        latestAfterDismiss.state.firstRunGuidance.dismissed,
    ).toBe(true);
    expect(latestAfterDismiss?.type === 'checkpoint' && latestAfterDismiss.save).toBe(true);

    // Hard reset (replace with undefined encoded save) restores active first-run guidance
    driver.receive({
      type: 'replace',
      mutationId: 2,
    });
    const latestAfterReset = events.filter((e) => e.type === 'checkpoint').at(-1);
    expect(
      latestAfterReset?.type === 'checkpoint' &&
        getFirstRunGuidanceSnapshot(latestAfterReset.state, latestAfterReset.hud).step,
    ).toBe('kill_quota');
  });
});
