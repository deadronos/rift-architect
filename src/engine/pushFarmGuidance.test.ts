import { describe, expect, it } from 'vitest';
import { PRESTIGE_UNLOCK_FLOOR } from './data';
import { generateItem } from './loot';
import { exportSaveString, importSaveString } from './persistence';
import { createPlayerActionHandler } from './playerActions';
import {
  evaluatePushFarmGuidance,
  findHighestClearedFloorBelow,
  REPEATED_DEATH_THRESHOLD,
} from './pushFarmGuidance';
import { createInitialGameState, createSimWorld, stepSimulation } from './simulation';
import { applyDamageToHero } from './simulation/damage';
import { createSimulationDriver, type SimulationEvent } from './simulationDriver';

const rng = () => 0.5;

function runSession() {
  const state = createInitialGameState();
  const runtime = { state, world: createSimWorld(state, rng) };
  const act = createPlayerActionHandler(runtime);

  function clearFloor() {
    const { world } = runtime;
    world.enemies = [];
    world.floorData.bossDefeated = true;
    world.hero.x = world.floorData.portalPos.x;
    world.hero.z = world.floorData.portalPos.z;
    stepSimulation(state, world, rng);
  }

  function dieOnCurrentFloor() {
    const { world } = runtime;
    world.hero.buffs.invulnTicks = 0;
    applyDamageToHero(state, world, world.hero.maxHp * 100, rng);
  }

  return { state, runtime, act, clearFloor, dieOnCurrentFloor };
}

describe('Push vs Farm contextual guidance', () => {
  it('walks a fresh profile from first clear to a deliberate Farm choice without auto-switching', () => {
    const { state, act, clearFloor } = runSession();

    // Fresh profile before any clear: no guidance yet.
    expect(state.floor).toBe(1);
    expect(state.floorMode).toBe('push');
    expect(evaluatePushFarmGuidance(state)).toBeNull();

    // First clear unlocks farming while staying in Auto-Push.
    clearFloor();
    expect(state.floor).toBe(2);
    expect(state.floorMode).toBe('push');
    expect(state.clearedFloorRanges).toEqual([[1, 1]]);

    const guidance = evaluatePushFarmGuidance(state);
    expect(guidance).not.toBeNull();
    expect(guidance?.reason).toBe('first_unlock');
    expect(guidance?.suggestedFarmFloor).toBe(1);
    expect(guidance?.advancementNote).toContain('Auto-Push advances');
    expect(guidance?.advancementNote).toContain('Farm repeats Floor 1');
    expect(guidance?.rewardsNote).toContain('Drop Quantity Streak');
    expect(guidance?.rewardsNote).toContain('resets Streak to 0%');
    expect(guidance?.reasonsToAct.farm).toContain('Farm Floor 1');
    expect(guidance?.reasonsToAct.gear).toContain('Gear & Build');
    expect(guidance?.reasonsToAct.gambits).toContain('Health Potion');

    // Deliberate player choice to Farm Floor 1 satisfies the unlock prompt.
    act(['setFloorMode', 'farm', 1]);
    expect(state.floorMode).toBe('farm');
    expect(state.floor).toBe(1);
    expect(evaluatePushFarmGuidance(state)).toBeNull();

    // Returning to Auto-Push does not re-trigger the first-unlock prompt.
    act(['setFloorMode', 'push']);
    expect(state.floorMode).toBe('push');
    expect(state.floor).toBe(2);
    expect(evaluatePushFarmGuidance(state)).toBeNull();
  });

  it('closes repeated-death guidance cleanly when choosing Farm mode without falsely blaming the new floor', () => {
    const { state, act, clearFloor, dieOnCurrentFloor } = runSession();
    clearFloor();
    clearFloor();
    act(['dismissPushFarmGuidance', 'first_unlock']);

    // Die twice on Floor 3 in Push mode -> repeated_deaths triggers suggesting Floor 2.
    dieOnCurrentFloor();
    dieOnCurrentFloor();
    expect(state.floorDeaths).toBe(2);
    expect(evaluatePushFarmGuidance(state)?.reason).toBe('repeated_deaths');

    // Deliberately switching to Farm Floor 2 closes the stall prompt even though floorDeaths is preserved.
    act(['setFloorMode', 'farm', 2]);
    expect(state.floorMode).toBe('farm');
    expect(state.floor).toBe(2);
    expect(state.floorDeaths).toBe(2);
    expect(evaluatePushFarmGuidance(state)).toBeNull();
  });

  it('allows dismissing the first-unlock prompt and surfaces repeated-death guidance when stalled', () => {
    const { state, act, clearFloor, dieOnCurrentFloor } = runSession();
    clearFloor();
    clearFloor();

    // Dismissing first-unlock leaves mode on Auto-Push and persists across save/load.
    act(['dismissPushFarmGuidance', 'first_unlock']);
    expect(state.floorMode).toBe('push');
    expect(evaluatePushFarmGuidance(state)).toBeNull();

    const reloaded = importSaveString(exportSaveString(state));
    expect(evaluatePushFarmGuidance(reloaded)).toBeNull();

    // Single death is not treated as a stall.
    dieOnCurrentFloor();
    expect(state.floorDeaths).toBe(1);
    expect(evaluatePushFarmGuidance(state)).toBeNull();

    // Second death on the same floor triggers repeated-death guidance without switching modes.
    state.inventory.push(generateItem(3, 0, { forcedRarity: 'rare', rng }));
    dieOnCurrentFloor();
    expect(state.floorDeaths).toBe(REPEATED_DEATH_THRESHOLD);
    expect(state.floorMode).toBe('push');

    const stallGuidance = evaluatePushFarmGuidance(state);
    expect(stallGuidance?.reason).toBe('repeated_deaths');
    expect(stallGuidance?.suggestedFarmFloor).toBe(2);
    expect(stallGuidance?.title).toContain('Floor 3');
    expect(stallGuidance?.title).toContain('2 deaths');
    expect(stallGuidance?.reasonsToAct.farm).toContain('Farm Floor 2');
    expect(stallGuidance?.reasonsToAct.gear).toContain('1 item in bag');
    expect(stallGuidance?.reasonsToAct.gambits).toContain('Gambit');

    // Dismissing repeated-death guidance persists across save/load and Prestige.
    act(['dismissPushFarmGuidance', 'repeated_deaths']);
    expect(evaluatePushFarmGuidance(state)).toBeNull();
    const afterReload = importSaveString(exportSaveString(state));
    expect(evaluatePushFarmGuidance(afterReload)).toBeNull();

    afterReload.maxFloorThisSeason = PRESTIGE_UNLOCK_FLOOR;
    const prestigeRuntime = { state: afterReload, world: createSimWorld(afterReload, rng) };
    createPlayerActionHandler(prestigeRuntime)(['performPrestige', afterReload.heroClass]);
    expect(afterReload.pushFarmGuidance.dismissedRepeatedDeaths).toBe(true);
  });

  it('handles repeated deaths on Floor 1 before any clear without suppressing first_unlock later', () => {
    const { state, act, clearFloor, dieOnCurrentFloor } = runSession();

    dieOnCurrentFloor();
    dieOnCurrentFloor();

    const preUnlockStall = evaluatePushFarmGuidance(state);
    expect(preUnlockStall?.reason).toBe('repeated_deaths');
    expect(preUnlockStall?.suggestedFarmFloor).toBeNull();
    expect(preUnlockStall?.advancementNote).toContain('first clear also unlocks Farm mode');
    expect(preUnlockStall?.reasonsToAct.farm).toContain('Once Floor 1 is cleared');

    act(['dismissPushFarmGuidance']);
    expect(evaluatePushFarmGuidance(state)).toBeNull();

    // Once the player breaks through Floor 1, first_unlock should still appear.
    clearFloor();
    expect(evaluatePushFarmGuidance(state)?.reason).toBe('first_unlock');
  });

  it('prioritizes repeated_deaths over an un-dismissed first_unlock and prevents double prompts on dismiss', () => {
    const { state, act, clearFloor, dieOnCurrentFloor } = runSession();
    clearFloor();
    expect(evaluatePushFarmGuidance(state)?.reason).toBe('first_unlock');

    dieOnCurrentFloor();
    dieOnCurrentFloor();
    expect(evaluatePushFarmGuidance(state)?.reason).toBe('repeated_deaths');

    act(['dismissPushFarmGuidance', 'repeated_deaths']);
    expect(evaluatePushFarmGuidance(state)).toBeNull();
  });

  it('suggests a lower cleared floor when stalling in Farm mode across non-contiguous ranges', () => {
    const { state, dieOnCurrentFloor } = runSession();
    state.clearedFloorRanges = [
      [1, 2],
      [4, 4],
    ];
    state.maxFloorThisSeason = 5;
    state.floorMode = 'farm';
    state.floor = 4;

    expect(findHighestClearedFloorBelow(state, 4)).toBe(2);
    expect(findHighestClearedFloorBelow(state, 1)).toBeNull();

    dieOnCurrentFloor();
    dieOnCurrentFloor();
    const guidance = evaluatePushFarmGuidance(state);
    expect(guidance?.reason).toBe('repeated_deaths');
    expect(guidance?.suggestedFarmFloor).toBe(2);
    expect(guidance?.reasonsToAct.farm).toContain('Farm Floor 2');

    state.floor = 1;
    expect(evaluatePushFarmGuidance(state)?.suggestedFarmFloor).toBeNull();
  });

  it('hydrates legacy saves safely and rejects malformed pushFarmGuidance payloads', () => {
    const state = createInitialGameState();
    state.clearedFloorRanges = [[1, 3]];
    state.floor = 4;
    state.maxFloorThisSeason = 4;

    const legacyPush = { ...state, pushFarmGuidance: undefined };
    const importedPush = importSaveString(btoa(JSON.stringify({ v: 1, state: legacyPush })));
    expect(importedPush.pushFarmGuidance).toEqual({
      dismissedFirstUnlock: false,
      dismissedRepeatedDeaths: false,
      hasChosenFarmMode: false,
    });
    expect(evaluatePushFarmGuidance(importedPush)?.reason).toBe('first_unlock');

    const legacyFarm = { ...state, floorMode: 'farm', floor: 3, pushFarmGuidance: undefined };
    const importedFarm = importSaveString(btoa(JSON.stringify({ v: 1, state: legacyFarm })));
    expect(importedFarm.pushFarmGuidance.hasChosenFarmMode).toBe(true);
    expect(evaluatePushFarmGuidance(importedFarm)).toBeNull();

    const malformed = { ...state, pushFarmGuidance: ['bad'] };
    expect(() => importSaveString(btoa(JSON.stringify({ v: 1, state: malformed })))).toThrow(
      'Invalid Rift Architect save string',
    );
  });

  it('processes guidance dismissal and hard reset through simulationDriver', () => {
    const state = createInitialGameState();
    state.clearedFloorRanges = [[1, 1]];
    state.floor = 2;
    state.maxFloorThisSeason = 2;

    const events: SimulationEvent[] = [];
    const driver = createSimulationDriver(
      (event) => events.push(structuredClone(event)),
      () => ({ wallMs: 1000, monotonicMs: 0 }),
      () => {},
    );
    driver.receive({ type: 'init', state, elapsedSeconds: 0, visible: true });

    driver.receive({
      type: 'action',
      mutationId: 1,
      action: ['dismissPushFarmGuidance', 'first_unlock'],
    });
    const afterDismiss = events.filter((e) => e.type === 'checkpoint').at(-1);
    expect(afterDismiss?.state.pushFarmGuidance.dismissedFirstUnlock).toBe(true);
    expect(afterDismiss?.state.floorMode).toBe('push');
    expect(evaluatePushFarmGuidance(afterDismiss!.state)).toBeNull();

    // Unknown/invalid reason values are safely ignored.
    driver.receive({
      type: 'action',
      mutationId: 2,
      action: ['dismissPushFarmGuidance', 'invalid' as never],
    });
    expect(events.filter((e) => e.type === 'checkpoint').at(-1)?.state.pushFarmGuidance).toEqual(
      afterDismiss?.state.pushFarmGuidance,
    );

    // Hard reset starts a fresh profile with clean guidance state.
    driver.receive({ type: 'replace', mutationId: 3 });
    const afterReset = events.filter((e) => e.type === 'checkpoint').at(-1);
    expect(afterReset?.state.pushFarmGuidance).toEqual({
      dismissedFirstUnlock: false,
      dismissedRepeatedDeaths: false,
      hasChosenFarmMode: false,
    });
  });
});
