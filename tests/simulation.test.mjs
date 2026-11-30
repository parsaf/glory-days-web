import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { SpriteBattlefieldRenderer } from "../public/js/renderer.mjs";
import { persistLabConfigSection } from "../server/lab_config_store.mjs";
import {
  AIRCRAFT_CONFIG,
  AIRCRAFT_ORDNANCE_DAMAGE,
  AUTO_PRODUCTION_COLUMN_PAUSE_TICKS,
  AUTO_PRODUCTION_COLUMN_SIZE,
  AUTO_PRODUCTION_COOLDOWN_TICKS,
  AUTO_PRODUCTION_GATE_CLEARANCE,
  AUTO_PRODUCTION_PATTERN,
  BASE_INCOME_PER_SEC,
  BASES,
  BUNKER_INCOME_PER_SEC,
  BUNKER_X_POSITIONS,
  BURST_FIRE_INTERVAL,
  BURST_MAX_TICKS,
  BURST_RECHARGE_DELAY,
  CAMERA_CONFIG,
  CAMERA_TUNING_SCHEMA,
  CEILING_Y,
  CIVILIAN_GAME_HARD_CAP,
  CIVILIAN_KILL_PENALTY,
  CIVILIAN_SPAWN_INITIAL_PER_SPOT,
  CIVILIAN_SPAWN_INTERVALS,
  CIVILIAN_SPAWN_MAX_ACTIVE_SPOTS,
  CIVILIAN_SPAWN_PER_SPOT_TOTAL,
  CIVILIAN_SPAWN_X_POSITIONS,
  DEFAULT_BUNKER_CONFIG,
  DEFAULT_CAMERA_CONFIG,
  DEFAULT_GROUND_BEHAVIOR_CONFIG,
  DEFAULT_HELI_CONFIG,
  DEFAULT_P47_CONFIG,
  DEFAULT_UNIT_CONFIG,
  DEFENSE_CONFIG,
  evaluateP47LandingSpeed,
  GRAVITY,
  GROUND_BEHAVIOR_CONFIG,
  HELI_MISSILE_BOOST_TICKS,
  HELI_MISSILE_DROP_TICKS,
  HELI_MISSILE_UNBOOSTED_DAMAGE_MULT,
  HELI_TUNING_SCHEMA,
  MAX_X,
  MIN_X,
  MISSILE_FUEL_DISTANCE,
  P47_TUNING_SCHEMA,
  RENDER_HEIGHTS,
  SLOW_FIRE_INTERVAL,
  SPECIAL_WEAPON_CIV_GOAL_BASE,
  SPECIAL_WEAPON_CIV_GOAL_MULTI_HELI,
  STRATEGIC_CONFIG,
  UNIT_CONFIG,
  VILLAGE_X_POSITIONS,
  WORLD_WIDTH
} from "../shared/constants.mjs";
import {
  addPlayer,
  calculateCivilianPayout,
  computeBotPilotInput,
  configureMatch,
  createInitialState,
  createNetworkSnapshot,
  getCivilianSpecialGoal,
  getGroundConfigSnapshot,
  getGroundUnitFireCooldown,
  getGroundUnitSpeedMultiplier,
  handlePlayerRequisition,
  handlePlayerUtility,
  isOnFriendlyPad,
  isOnFriendlyServiceZone,
  launchSpecialWeapon,
  planSamInterception,
  reconcileClientState,
  removePlayer,
  resetMatch,
  returnToLobby,
  setAutoProduction,
  setPlayerLobbyChoice,
  spawnCivilian,
  spawnGroundUnit,
  spawnPlayerHeliTest,
  spawnPlayerP47Test,
  startMatch,
  stepSimulation,
  swapPlayerAircraft,
  syncBotPlayers,
  updateCameraConfig,
  updateGroundConfig,
  updateHeli,
  updateHeliConfig,
  updateP47Config
} from "../shared/simulation.mjs";

test("Primary gun (A) burst reservoir fires 12/s for 80 ticks, drops to 1/0.5s, and recharges after 120 idle ticks", () => {
  const state = createInitialState({ includePracticeTargets: false });
  const player = addPlayer(state, "p1", "allied", "heli");
  player.y = 200; // airborne

  let burstShots = 0;
  for (let t = 0; t < BURST_MAX_TICKS; t++) {
    stepSimulation(state, { p1: { firePrimary: true } });
    if (state.events.some((e) => e.type === "primary_fired")) burstShots++;
  }
  assert.equal(player.burstReservoir, 0);
  // Fires on ticks 0, 5, 10, ..., 85 -> 90 / 5 = 18 rapid shots
  assert.equal(burstShots, BURST_MAX_TICKS / BURST_FIRE_INTERVAL);

  // Hold A for another 90 ticks while empty -> fires slow sustained rate (every 30 ticks)
  let slowShots = 0;
  for (let t = 0; t < 90; t++) {
    stepSimulation(state, { p1: { firePrimary: true } });
    if (state.events.some((e) => e.type === "primary_fired")) slowShots++;
  }
  assert.equal(slowShots, 90 / SLOW_FIRE_INTERVAL);

  // Release trigger for 119 ticks -> should not recharge yet
  for (let t = 0; t < BURST_RECHARGE_DELAY - 1; t++) {
    stepSimulation(state, { p1: { firePrimary: false } });
  }
  assert.equal(player.burstReservoir, 0);

  // Hold off for 31 more ticks -> triggers recharge after 120 idle ticks and fills to 90
  for (let t = 0; t < 31; t++) {
    stepSimulation(state, { p1: { firePrimary: false } });
  }
  assert.equal(player.burstReservoir, BURST_MAX_TICKS);
});

test("Helicopter missile drops under heli, boosts rapidly to straight trajectory for 4000m (1/3 map), then burns out and falls", () => {
  const state = createInitialState({ includePracticeTargets: false });
  const player = addPlayer(state, "p1", "allied", "heli");
  player.x = -5000;
  player.y = 500;
  player.vx = 200;
  player.pitch = 0;

  stepSimulation(state, { p1: { fireSecondary: true } });
  const missile = state.projectiles.find((p) => p.kind === "heli_missile");
  assert.ok(missile, "Helicopter missile spawned");
  assert.equal(missile.fuelBurnedOut, false);
  assert.equal(missile.maxFuelDistance, MISSILE_FUEL_DISTANCE);
  assert.equal(missile.missileStage, "drop", "Missile starts in slight drop phase under heli");
  assert.equal(missile.damage, Math.round(AIRCRAFT_CONFIG.heli.missileDamage * HELI_MISSILE_UNBOOSTED_DAMAGE_MULT));

  const yAtSpawn = missile.y;
  let sawBoostEvent = false;
  for (let t = 0; t < HELI_MISSILE_DROP_TICKS; t++) {
    stepSimulation(state, { p1: {} });
    if (state.events.some((e) => e.type === "missile_booster_ignited" && e.id === missile.id)) {
      sawBoostEvent = true;
    }
  }
  assert.ok(missile.y < yAtSpawn - 10, "Missile drops noticeably beneath helicopter before booster ignites");
  assert.equal(sawBoostEvent, true, "Missile booster ignites shortly after drop");
  assert.equal(missile.missileStage, "boost");

  for (let t = 0; t < HELI_MISSILE_BOOST_TICKS; t++) {
    stepSimulation(state, { p1: {} });
  }
  assert.equal(missile.missileStage, "cruise", "Booster rapidly accelerates missile to cruise");
  assert.equal(missile.damage, AIRCRAFT_CONFIG.heli.missileDamage, "Full damage restored once at cruise speed");
  assert.equal(missile.airDamage, AIRCRAFT_CONFIG.heli.missileAirDamage, "Full air damage restored once at cruise speed");

  const startX = missile.x;
  const startY = missile.y;
  const initVx = missile.vx;
  const initVy = missile.vy;
  assert.equal(Math.round(Math.hypot(initVx, initVy)), AIRCRAFT_CONFIG.heli.missileSpeed);
  let burnoutTick = -1;
  for (let t = 0; t < 400; t++) {
    stepSimulation(state, { p1: {} });
    if (missile.fuelBurnedOut && burnoutTick === -1) {
      burnoutTick = t;
      break;
    }
    assert.equal(missile.vx, initVx, "Missile preserves straight X velocity before fuel burnout");
    assert.equal(missile.vy, initVy, "Missile preserves straight Y velocity before fuel burnout");
    const slope = (missile.y - startY) / (missile.x - startX);
    assert.ok(Math.abs(slope - initVy / initVx) < 1e-9, "Missile follows exact straight line before burnout");
  }

  assert.ok(burnoutTick > 0, "Missile runs out of fuel after 1/3 map width");
  assert.ok(missile.distanceTraveled >= MISSILE_FUEL_DISTANCE);

  const vyAtBurnout = missile.vy;
  for (let t = 0; t < 20; t++) stepSimulation(state, { p1: {} });
  const projectedStraightY = startY + (initVy / initVx) * (missile.x - startX);
  assert.ok(missile.vy < vyAtBurnout, "Missile accelerates downward under gravity after fuel burnout");
  assert.ok(missile.y < projectedStraightY - 5, "Missile drops below straight trajectory line after fuel burnout");
});

test("P-47 tracks nose under thrust and executes reversible hold-to-turnaround at any airspeed", () => {
  const cfg = AIRCRAFT_CONFIG.p47;
  const rendererProto = SpriteBattlefieldRenderer.prototype;
  const state = createInitialState({ includePracticeTargets: false });
  const player = addPlayer(state, "p1", "allied", "p47");
  player.x = -2000;
  player.y = 450;
  player.speed = cfg.cruiseSpeed;
  player.vx = cfg.cruiseSpeed;
  player.dir = 1;

  // 1. Powered flight above cruiseSpeed tracks nose pitch cleanly (level wave, Up climb, Down dive)
  for (let t = 0; t < 45; t++) stepSimulation(state, { p1: { right: true } });
  const ys = [];
  for (let t = 0; t < 60; t++) {
    stepSimulation(state, { p1: { right: true } });
    ys.push(player.y);
  }
  assert.ok(Math.max(...ys) - Math.min(...ys) > 3, "Powered level cruise has subtle sine oscillation");

  const yClimbStart = player.y;
  for (let t = 0; t < 35; t++) stepSimulation(state, { p1: { right: true, up: true } });
  assert.ok(player.y > yClimbStart + 80 && player.vy > 200, "Powered flight above cruise climbs cleanly along nose");

  // 2. Reversible turnaround windup at high airspeed (releasing before commit reverses back without turning or braking)
  const spdBeforeTap = player.speed;
  const holdTicksShort = Math.max(2, Math.floor((cfg.turnCommitTime * 0.55) / (1 / 60)));
  for (let t = 0; t < holdTicksShort; t++) stepSimulation(state, { p1: { left: true } });
  assert.equal(player.turnTimer, 0, "Short opposite-key hold does not prematurely commit U-turn");
  assert.equal(player.dir, 1, "Facing unchanged before turn commit");
  assert.ok(player.turnHoldProgress > 0.25 && player.turnHoldProgress < 1, "turnHoldProgress advances during windup");
  assert.ok(player.speed > cfg.cruiseSpeed + 40, "Opposite-key windup does NOT brake airspeed");

  const windupFrame = rendererProto.getAircraftFrame(player);
  assert.ok(windupFrame.key === "p47_turn_1" || windupFrame.key === "p47_turn_2", `Renders turn initiation sprite (${windupFrame.key})`);

  // Releasing opposite key smoothly reverses animation back to normal forward flight
  for (let t = 0; t < 30; t++) stepSimulation(state, { p1: {} });
  assert.equal(player.turnHoldProgress, 0, "Releasing early unwinds turnHoldProgress back to 0");
  assert.equal(player.turnTimer, 0);
  assert.equal(player.dir, 1, "Facing stays in original direction after aborted turn");
  const revertedFrame = rendererProto.getAircraftFrame(player);
  assert.ok(revertedFrame.key.startsWith("p47_fly_"), "Reverts to normal fly sprite after unwind");

  // 3. Holding opposite key long enough at high speed (or cruise speed) commits full U-turn preserving speed
  for (const entrySpd of [cfg.maxSpeed, cfg.cruiseSpeed]) {
    player.dir = 1;
    player.x = -1500;
    player.y = 450;
    player.speed = entrySpd;
    player.vx = entrySpd;
    player.vy = 0;
    player.turnHoldProgress = 0;
    player.turnTimer = 0;

    while (player.turnTimer === 0) {
      stepSimulation(state, { p1: { left: true } });
    }
    const speedAtCommit = player.turnStartSpeed;
    assert.ok(player.turnTimer > 0, `Committed U-turn triggers at speed=${entrySpd}`);
    assert.equal(player.turnFromWindup, true);
    const broadsideFrame = rendererProto.getAircraftFrame(player);
    assert.equal(broadsideFrame.key, "p47_turn_3", "Committed windup enters broadside p47_turn_3 cleanly");

    const xAtTurnStart = player.x;
    for (let t = 0; t < 6; t++) stepSimulation(state, { p1: {} });
    assert.ok(player.x > xAtTurnStart && player.vx > 0, "Carries forward horizontal momentum early in U-turn");

    while (player.turnTimer > 0) stepSimulation(state, { p1: {} });
    assert.equal(player.dir, -1, `Completes turnaround at speed=${entrySpd}`);
    assert.ok(Math.abs(player.speed - speedAtCommit) < 1, "U-turn preserves airspeed across turnaround arc");
    assert.ok(player.vx < -speedAtCommit + 5);
  }
  assert.ok(spdBeforeTap > 0);
});

test("Base landing auto-repairs/reloads without modal and manual Q->0 swaps aircraft only at Base", () => {
  const state = createInitialState({ includePracticeTargets: false });
  const player = addPlayer(state, "p1", "allied", "heli");

  // Airborne cannot swap aircraft
  player.y = 120;
  stepSimulation(state, { p1: {} });
  assert.equal(player.landedAtBase, false);
  assert.equal(swapPlayerAircraft(state, "p1"), false);

  // Landed on Base pad repairs, reloads secondary ordnance, and allows manual swap via Q->0
  player.y = 0;
  player.vx = 0;
  player.vy = 0;
  player.hp = 200;
  player.secondaryAmmo = 2;

  for (let t = 0; t < 60; t++) stepSimulation(state, { p1: {} });
  assert.equal(player.landedAtBase, true);
  assert.ok(player.hp > 280, "Base pad repairs HP");
  assert.equal(player.secondaryAmmo, 4, "Base pad reloads secondary ammo every 0.5s");

  assert.equal(swapPlayerAircraft(state, "p1"), true);
  assert.equal(player.aircraftType, "p47");
  assert.equal(swapPlayerAircraft(state, "p1"), true);
  assert.equal(player.aircraftType, "heli");
});

test("Helicopter E-key drops paratroopers that transition through chute collapse to capture bunkers", () => {
  const state = createInitialState({ includePracticeTargets: false });
  const player = addPlayer(state, "p1", "allied", "heli");
  player.x = state.bunkers[1].x; // directly above neutral bunker 1
  player.y = 80;

  assert.equal(handlePlayerUtility(state, "p1"), true);
  assert.equal(player.passengers.length, 3);
  assert.equal(state.paratroopers.length, 1);
  assert.equal(state.paratroopers[0].phase, "descent");

  // Simulate until paratrooper lands, collapses chute, and captures bunker
  let sawCollapse = false;
  for (let t = 0; t < 180; t++) {
    stepSimulation(state, { p1: {} });
    if (state.paratroopers[0]?.phase === "collapse") sawCollapse = true;
  }
  assert.ok(sawCollapse, "Paratrooper enters chute-collapse transition upon landing");
  assert.equal(state.bunkers[1].owner, "allied", "Dropped paratrooper captures neutral bunker");
});

test("P-47 drops ballistic dumb bombs inheriting exact plane momentum and falling under gravity", () => {
  const state = createInitialState({ includePracticeTargets: false });
  const player = addPlayer(state, "p1", "allied", "p47");
  player.x = 0;
  player.y = 320;
  player.speed = 380;
  player.vx = 380;
  player.vy = 0;

  stepSimulation(state, { p1: { right: true, fireSecondary: true } });
  const bomb = state.projectiles.find((p) => p.kind === "p47_bomb");
  assert.ok(bomb, "P-47 spawns dumb bomb on Secondary fire");
  assert.equal(bomb.fuelBurnedOut, true, "Dumb bomb is ballistic (no rocket propulsion)");
  assert.equal(bomb.vx, player.vx, "P-47 transfers horizontal momentum to dumb bomb");

  const initVy = bomb.vy;
  for (let t = 0; t < 15; t++) stepSimulation(state, { p1: { right: true } });
  assert.ok(bomb.vy < initVy - 80, "Dumb bomb accelerates downward under gravity");
});

test("Helicopter primary cannon shoots straight out front at 0 deg + pitch, and tilts nose-down when moving left or right", () => {
  const state = createInitialState({ includePracticeTargets: false });
  const player = addPlayer(state, "p1", "allied", "heli");
  player.x = 0;
  player.y = 300;
  player.vx = 0;
  player.vy = 0;
  player.pitch = 0;

  // Flat hover -> fires horizontally straight ahead (vy === 0)
  stepSimulation(state, { p1: { firePrimary: true } });
  const flatShot = state.projectiles.find((p) => p.kind === "bullet");
  assert.ok(flatShot);
  assert.ok(Math.abs(flatShot.vy) < 1e-6, "Flat chopper primary gun shoots straight ahead at 0 deg");

  // Tilted nose-down -> fires downward at exact same pitch angle
  state.projectiles = [];
  player.primaryCooldown = 0;
  player.vx = 240;
  player.pitch = -0.2;
  stepSimulation(state, { p1: { right: true, firePrimary: true } });
  const pitchedShot = state.projectiles.find((p) => p.kind === "bullet");
  assert.ok(pitchedShot);
  assert.ok(pitchedShot.vy < -50, "Pitched chopper shoots downward along cockpit pitch");

  // Left travel tilt verification in renderer: moving left must tilt nose-down (positive canvas angle inside flipped ctx)
  const renderer = new SpriteBattlefieldRenderer({ getContext: () => ({}) });
  const rightFrame = renderer.getAircraftFrame({ aircraftType: "heli", dir: 1, pitch: -0.22, rotorPhase: 0, turnTimer: 0 });
  const leftFrame = renderer.getAircraftFrame({ aircraftType: "heli", dir: -1, pitch: -0.22, rotorPhase: 0, turnTimer: 0 });
  assert.equal(rightFrame.flipX, false);
  assert.equal(leftFrame.flipX, true);
  assert.ok(rightFrame.angle > 0, "Right-moving chopper pitches nose down");
  assert.ok(leftFrame.angle > 0, "Left-moving chopper also pitches nose down in flipped canvas space");
});

test("Airborne idle helicopter gently sinks under gravity until landing", () => {
  const state = createInitialState({ includePracticeTargets: false });
  const player = addPlayer(state, "p1", "allied", "heli");
  player.x = BASES.allied.padCenterX;
  player.y = 60;
  player.vy = 0;

  for (let t = 0; t < 180; t++) {
    stepSimulation(state, { p1: {} });
  }
  assert.ok(player.y < 20, "Idle helicopter slowly sinks toward ground under gravity");
  assert.ok(player.vy <= 0);
});

test("P-47 Option 1 aerodynamics: ~1s cruise<->max transitions, no opposite braking, smooth nose droop, and higher-drag nose-up descent", () => {
  const cfg = AIRCRAFT_CONFIG.p47;

  // 1. Cruise -> Max thrust follows a bell-shaped acceleration curve over ~1 second
  const sAccel = createInitialState({ includePracticeTargets: false });
  const pAccel = addPlayer(sAccel, "p1", "allied", "p47");
  pAccel.x = -2000;
  pAccel.y = 450;
  pAccel.speed = cfg.cruiseSpeed;
  pAccel.vx = cfg.cruiseSpeed;
  pAccel.dir = 1;
  const accelSamples = [];
  let prevSpd = pAccel.speed;
  for (let t = 1; t <= 90; t++) {
    stepSimulation(sAccel, { p1: { right: true } });
    const dv = (pAccel.speed - prevSpd) * 60;
    accelSamples.push(dv);
    prevSpd = pAccel.speed;
  }
  const accelStart = accelSamples[1];   // t = 0.03s (spooling up)
  const accelPeak = accelSamples[16];   // t = 0.28s (bell peak)
  const accelTail = accelSamples[70];   // t = 1.18s (tapering toward maxSpeed)
  assert.ok(accelPeak > accelStart * 2.0, `Acceleration ramps up into mid-curve peak (${accelStart.toFixed(0)} -> ${accelPeak.toFixed(0)})`);
  assert.ok(accelPeak > accelTail * 3.0, `Acceleration tapers back down near maxSpeed (${accelPeak.toFixed(0)} -> ${accelTail.toFixed(0)})`);
  assert.ok(Math.abs(pAccel.speed - cfg.maxSpeed) < 12, `Reaches maxSpeed (~1-1.5s, got ${pAccel.speed.toFixed(1)})`);

  // 2. Releasing thrust smoothly decelerates maxSpeed -> cruiseSpeed over ~1s, and brief opposite press does NOT add braking
  const sCoast = createInitialState({ includePracticeTargets: false });
  const pCoast = addPlayer(sCoast, "p1", "allied", "p47");
  pCoast.x = -2000;
  pCoast.y = 450;
  pCoast.speed = cfg.maxSpeed;
  pCoast.vx = cfg.maxSpeed;
  pCoast.throttle = 1;
  pCoast.dir = 1;

  const sOpp = createInitialState({ includePracticeTargets: false });
  const pOpp = addPlayer(sOpp, "p1", "allied", "p47");
  pOpp.x = -2000;
  pOpp.y = 450;
  pOpp.speed = cfg.maxSpeed;
  pOpp.vx = cfg.maxSpeed;
  pOpp.throttle = 1;
  pOpp.dir = 1;

  for (let t = 0; t < 12; t++) {
    stepSimulation(sCoast, { p1: {} });
    stepSimulation(sOpp, { p1: { left: true } }); // < turnCommitTime
  }
  assert.ok(Math.abs(pOpp.speed - pCoast.speed) < 0.1, "Opposite key does not decelerate plane any faster than neutral coast");

  for (let t = 0; t < 48; t++) stepSimulation(sCoast, { p1: {} }); // total 1.0s
  assert.ok(pCoast.speed < cfg.maxSpeed - 140 && pCoast.speed >= cfg.cruiseSpeed - 10, `Smooth ~1s decel toward cruise (${pCoast.speed.toFixed(1)})`);

  // 3. Hands-off off-throttle gradually pitches nose downward smoothly (no step jumps)
  let prevPitch = 0;
  let maxPitchStep = 0;
  const sDroop = createInitialState({ includePracticeTargets: false });
  const pDroop = addPlayer(sDroop, "p1", "allied", "p47");
  pDroop.x = -2000;
  pDroop.y = 600;
  pDroop.speed = cfg.cruiseSpeed;
  pDroop.vx = cfg.cruiseSpeed;
  for (let t = 0; t < 180; t++) {
    stepSimulation(sDroop, { p1: {} });
    maxPitchStep = Math.max(maxPitchStep, Math.abs(pDroop.pitch - prevPitch));
    assert.ok(pDroop.pitch <= prevPitch + 1e-6, "Nose droop is monotonically smooth downward");
    prevPitch = pDroop.pitch;
  }
  assert.ok(maxPitchStep < 0.025, `No discontinuous pitch jumps (max step=${maxPitchStep.toFixed(4)})`);
  assert.ok(pDroop.pitch < -0.32, `Nose gradually droops downward over a few seconds (${pDroop.pitch.toFixed(2)})`);

  // 4. Off-throttle holding Up: brief elevation gain, then gravity wins AND nose-up descends slower than nose-down
  const sUp = createInitialState({ includePracticeTargets: false });
  const pUp = addPlayer(sUp, "p1", "allied", "p47");
  pUp.x = -2000;
  pUp.y = 500;
  pUp.speed = cfg.cruiseSpeed;
  pUp.vx = cfg.cruiseSpeed;
  let peakY = pUp.y;
  for (let t = 0; t < 240; t++) {
    stepSimulation(sUp, { p1: { up: true } });
    if (pUp.y > peakY) peakY = pUp.y;
  }
  assert.ok(peakY > 500.5, `Nose-up off-throttle gets temporary lift elevation gain (peak=${peakY.toFixed(1)})`);
  assert.ok(pUp.vy < -60, `Lift eventually gives out and gravity pulls plane down (vy=${pUp.vy.toFixed(1)})`);

  const sDown = createInitialState({ includePracticeTargets: false });
  const pDown = addPlayer(sDown, "p1", "allied", "p47");
  pDown.x = -2000;
  pDown.y = 650;
  pDown.speed = cfg.cruiseSpeed;
  pDown.vx = cfg.cruiseSpeed;
  for (let t = 0; t < 90; t++) stepSimulation(sDown, { p1: { down: true } });
  assert.ok(pDown.y > 50, `Dive test remains airborne at t=1.5s (y=${pDown.y.toFixed(1)})`);
  assert.ok(Math.abs(pUp.vy) < Math.abs(pDown.vy) - 80, `Higher drag with nose up slows descent (${pUp.vy.toFixed(0)} vs ${pDown.vy.toFixed(0)})`);

  // 5. Partial nose-up (+10° / +18°) off-throttle never climbs indefinitely (both default idleThrust & 0)
  for (const testIdle of [DEFAULT_P47_CONFIG.idleThrust, 0]) {
    updateP47Config({ idleThrust: testIdle });
    for (const targetPitch of [0.175, 0.314]) {
      const sPart = createInitialState({ includePracticeTargets: false });
      const pPart = addPlayer(sPart, "p1", "allied", "p47");
      pPart.x = -2000;
      pPart.y = 520;
      pPart.speed = cfg.cruiseSpeed;
      pPart.vx = cfg.cruiseSpeed;
      pPart.pitch = targetPitch;
      let partPeakY = pPart.y;
      for (let t = 0; t < 240; t++) {
        stepSimulation(sPart, { p1: {} });
        pPart.pitch = targetPitch; // simulate feathering partial nose-up pitch off-throttle
        if (pPart.y > partPeakY) partPeakY = pPart.y;
      }
      assert.ok(partPeakY > 522, `Partial pitch (${targetPitch.toFixed(2)}rad, idle=${testIdle}) briefly gains altitude`);
      assert.ok(pPart.speed < cfg.cruiseSpeed - 80, `Partial pitch bleeds speed cleanly (${pPart.speed.toFixed(0)})`);
      assert.ok(pPart.vy < -40, `Partial pitch transitions back into descent instead of endless climb (vy=${pPart.vy.toFixed(0)})`);
    }
  }
  updateP47Config({ reset: true });

  // 6. Thrust bursts in nose-up high-drag sink do NOT latch a passive engine climb loop
  const sShort = createInitialState({ includePracticeTargets: false });
  const pShort = addPlayer(sShort, "p1", "allied", "p47");
  pShort.x = -2000;
  pShort.y = 480;
  pShort.speed = 360;
  pShort.pitch = cfg.maxPitch;
  pShort.vx = 340;
  pShort.vy = -115;
  for (let t = 0; t < 18; t++) stepSimulation(sShort, { p1: { up: true, right: true } }); // 0.3s burst
  const speedAfterShort = pShort.speed;
  assert.ok(speedAfterShort < 480, `Short 0.3s burst gently nudges speed (${speedAfterShort.toFixed(0)}) without catapulting`);

  const sBurst = createInitialState({ includePracticeTargets: false });
  const pBurst = addPlayer(sBurst, "p1", "allied", "p47");
  pBurst.x = -2000;
  pBurst.y = 400;
  pBurst.speed = 360;
  pBurst.pitch = cfg.maxPitch;
  pBurst.vx = 340;
  pBurst.vy = -115;
  for (let t = 0; t < 48; t++) stepSimulation(sBurst, { p1: { up: true, right: true } }); // 0.8s burst pushes > cruiseSpeed
  assert.ok(pBurst.speed > cfg.cruiseSpeed + 20, `0.8s burst pushes past cruiseSpeed (${pBurst.speed.toFixed(0)})`);
  for (let t = 0; t < 180; t++) stepSimulation(sBurst, { p1: { up: true } }); // release thrust while holding nose up
  assert.ok(pBurst.speed < cfg.cruiseSpeed - 120, `After releasing burst, speed bleeds cleanly (${pBurst.speed.toFixed(0)})`);
  assert.ok(pBurst.vy < -60, `Returns smoothly to high-drag descent after burst (${pBurst.vy.toFixed(0)})`);

  // 7. Under realisticAuthority, pulsing throttle from nose-up sink recovers smoothly without violent stall-snap spike
  try {
    updateP47Config({ realisticAuthority: true });
    const sPulse = createInitialState({ includePracticeTargets: false });
    const pPulse = addPlayer(sPulse, "p1", "allied", "p47");
    pPulse.x = -2000;
    pPulse.y = 400;
    pPulse.pitch = cfg.maxPitch;
    pPulse.vx = 260;
    pPulse.vy = -135;
    pPulse.speed = Math.hypot(260, -135);
    let maxAySpike = 0;
    for (let t = 1; t <= 210; t++) {
      const prevVy = pPulse.vy;
      const thrustOn = ((t / 60) % 0.45) < 0.24;
      stepSimulation(sPulse, { p1: { up: true, right: thrustOn } });
      maxAySpike = Math.max(maxAySpike, (pPulse.vy - prevVy) * 60);
    }
    assert.ok(maxAySpike < 600, `Realistic wing un-stalls smoothly without violent spike (peakAy=${maxAySpike.toFixed(0)})`);
  } finally {
    updateP47Config({ reset: true });
  }
});

test("P-47 survivable ground touch bounces back up; fatal crash slides and destroys vehicles/troops in its path", () => {
  // 1. Moderate hard landing on friendly airstrip -> takes damage and bounces back up
  const state = createInitialState({ includePracticeTargets: false });
  const pStrip = addPlayer(state, "p1", "allied", "p47");
  pStrip.x = BASES.allied.stripCenterX;
  pStrip.y = 1;
  pStrip.speed = 340;
  pStrip.pitch = -0.34;
  pStrip.vx = 340 * Math.cos(pStrip.pitch);
  pStrip.vy = 340 * Math.sin(pStrip.pitch);
  stepSimulation(state, { p1: { down: true } });
  assert.equal(pStrip.alive, true, "Moderate hard landing survives with proportional damage");
  assert.ok(pStrip.hp < pStrip.maxHp, "Hard landing on airstrip inflicts proportional damage");
  assert.ok(pStrip.y > 1 && pStrip.vy > 40, "Survivable ground impact bounces plane back up");

  // 2. Survivable off-base ground touch -> takes proportional damage and bounces back up
  const stateOff = createInitialState({ includePracticeTargets: false });
  const pOff = addPlayer(stateOff, "pOff", "allied", "p47");
  pOff.x = 0; // middle of map, outside base
  pOff.y = 1;
  pOff.speed = 280;
  pOff.pitch = -0.18;
  pOff.vx = 280 * Math.cos(pOff.pitch);
  pOff.vy = 280 * Math.sin(pOff.pitch);
  for (let t = 0; t < 3; t++) {
    stepSimulation(stateOff, { pOff: { down: true } });
    if (pOff.hp < pOff.maxHp) break;
  }
  assert.ok(pOff.hp < pOff.maxHp && pOff.hp > 0, "Touching ground outside base deals proportional survivable damage");
  assert.ok(pOff.y > 1 && pOff.vy > 40, "Survivable off-base touch bounces plane back up");

  // 3. Fatal dive slam -> enters crash-landing slide, drags along ground, destroys vehicle + troop in path, then dies
  const stateCrash = createInitialState({ includePracticeTargets: false });
  stateCrash.targets.push({
    id: "victim_tank",
    kind: "main_battle_tank",
    team: "enemy",
    x: 110,
    y: 0,
    vx: 0,
    minX: 110,
    maxX: 110,
    hp: 650,
    maxHp: 650,
    dir: -1,
    respawnTimer: 0
  });
  stateCrash.paratroopers.push({
    id: "victim_troop",
    team: "enemy",
    kind: "infantry",
    x: 150,
    y: 0,
    vx: 0,
    vy: 0,
    dir: -1,
    phase: "march",
    collapseTimer: 0,
    walkPhase: 0,
    hp: 40
  });

  const pSlam = addPlayer(stateCrash, "p2", "allied", "p47");
  pSlam.x = 0;
  pSlam.y = 2;
  pSlam.hp = 60; // low enough that high-speed dive slam is fatal
  pSlam.speed = 520;
  pSlam.pitch = -0.52;
  pSlam.vx = 520 * Math.cos(pSlam.pitch);
  pSlam.vy = 520 * Math.sin(pSlam.pitch);

  stepSimulation(stateCrash, { p2: { down: true } });
  assert.equal(pSlam.crashing, true, "Fatal impact begins crash-landing slide instead of instant vanish");
  assert.equal(pSlam.alive, true);

  const slideStartX = pSlam.x;
  for (let t = 0; t < 80; t++) {
    stepSimulation(stateCrash, { p2: {} });
  }
  assert.ok(pSlam.x > slideStartX + 80, "Crash-landing wreck drags forward along ground");
  assert.equal(stateCrash.targets[0].hp, 0, "Crash slide destroys ground vehicle in its path");
  assert.equal(stateCrash.paratroopers.length, 0, "Crash slide destroys ground troops in its path");
  assert.equal(pSlam.crashing, false);
  assert.equal(pSlam.alive, false, "Wreck detonates and starts respawn after slide completes");
});

test("Dev P-47 config tuning (2D aero & reversible turnaround params), and test spawner work cleanly", () => {
  try {
    const updated = updateP47Config({
      speedTimeConst: 0.42,
      throttleSpoolTime: 0.30,
      idleThrust: 0,
      parasiticDragAtCruise: 70,
      realisticAuthority: true,
      turnCommitTime: 0.25,
      noseDroopRate: 0.55,
      verticalDragCoeff: 0.012,
      cruiseSpeed: 400,
      maxSpeed: 560,
      ignoreUnknownKey: 999
    });
    assert.equal(updated.speedTimeConst, 0.42);
    assert.equal(updated.throttleSpoolTime, 0.30);
    assert.equal(updated.idleThrust, 0);
    assert.equal(updated.parasiticDragAtCruise, 70);
    assert.equal(updated.realisticAuthority, true);
    assert.equal(updated.turnCommitTime, 0.25);
    assert.equal(updated.noseDroopRate, 0.55);
    assert.equal(updated.verticalDragCoeff, 0.012);
    assert.equal("ignoreUnknownKey" in updated, false);

    const schemaKeys = new Set(P47_TUNING_SCHEMA.flatMap((g) => g.items.map((i) => i.key)));
    for (const k of ["idleThrust", "throttleSpoolTime", "parasiticDragAtCruise", "realisticAuthority"]) {
      assert.equal(schemaKeys.has(k), true, `P47_TUNING_SCHEMA includes ${k} control`);
    }

    // Verify realisticAuthority ignores cruiseSpeed & throttle u in lift calculation, and resets cleanly to false
    const makeRealPlane = (cruiseSpd) => {
      updateP47Config({ realisticAuthority: true, cruiseSpeed: cruiseSpd, maxSpeed: 720, parasiticDragAtCruise: 55 });
      const st = createInitialState({ includePracticeTargets: false });
      const pl = addPlayer(st, "r1", "allied", "p47");
      pl.x = -1000;
      pl.y = 400;
      pl.speed = 360;
      pl.vx = 360;
      pl.vy = 0;
      pl.pitch = 0.20;
      stepSimulation(st, { r1: { up: true } });
      return pl;
    };
    const rLowCruise = makeRealPlane(420);
    const rHighCruise = makeRealPlane(620);
    assert.ok(Math.abs(rLowCruise.liftRatio - rHighCruise.liftRatio) < 1e-6, "Realistic authority lift is invariant to cruiseSpeed");
    updateP47Config({ realisticAuthority: false, cruiseSpeed: 400, maxSpeed: 560, throttleSpoolTime: 0.30, idleThrust: 0, parasiticDragAtCruise: 70 });

    const state = createInitialState({ includePracticeTargets: false });
    const p1 = addPlayer(state, "p1", "allied", "heli");

    // 1. Spawn in Air switches aircraft from Heli -> P-47 at tuned maxSpeed, then coasts smoothly off-throttle
    assert.equal(spawnPlayerP47Test(state, "p1", "air"), true);
    assert.equal(p1.aircraftType, "p47");
    assert.equal(p1.speed, 560);
    assert.ok(p1.y > 300);

    for (let t = 0; t < 45; t++) stepSimulation(state, { p1: {} });
    assert.ok(p1.speed < 520, "Airspeed decelerates smoothly toward tuned cruiseSpeed off-throttle");
    assert.ok(p1.pitch < -0.1, "Nose gradually droops downward off-throttle");

    // 2. Spawn on Runway places P-47 resting on friendly landing strip at 0 speed
    assert.equal(spawnPlayerP47Test(state, "p1", "runway"), true);
    assert.equal(p1.x, BASES.allied.stripSpawnX);
    assert.equal(p1.y, 0);
    assert.equal(p1.speed, 0);
  } finally {
    const resetCfg = updateP47Config({ reset: true });
    assert.equal(resetCfg.realisticAuthority, false);
    assert.equal(resetCfg.speedTimeConst, DEFAULT_P47_CONFIG.speedTimeConst);
    assert.equal(resetCfg.turnCommitTime, DEFAULT_P47_CONFIG.turnCommitTime);
    assert.equal(resetCfg.cruiseSpeed, DEFAULT_P47_CONFIG.cruiseSpeed);
    assert.equal(resetCfg.maxSpeed, DEFAULT_P47_CONFIG.maxSpeed);
  }
});

test("Flight Lab scenarios (stall, brake, bounce, crash) and smooth wavePhase integration work seamlessly", () => {
  try {
    const state = createInitialState({ includePracticeTargets: true });
    const p1 = addPlayer(state, "p1", "allied", "heli");

    // 1. Stall scenario spawns at altitude, bleeds overspeed off-throttle, and smoothly droops nose into descent
    assert.equal(spawnPlayerP47Test(state, "p1", "stall"), true);
    assert.equal(p1.aircraftType, "p47");
    assert.ok(p1.y >= 450);
    for (let t = 0; t < 180; t++) stepSimulation(state, { p1: {} });
    assert.ok(p1.speed < AIRCRAFT_CONFIG.p47.cruiseSpeed + 65 && p1.speed > AIRCRAFT_CONFIG.p47.cruiseSpeed - 10, "Off-throttle settles near cruiseSpeed");
    assert.ok(p1.pitch < -0.30, "Hands-free off-throttle smoothly droops nose down");
    assert.ok(p1.vy < -100, "Plane enters smooth aerodynamic descent");

    // 2. Brake scenario spawns at cruiseSpeed ready for opposite-key shaving & U-turn
    assert.equal(spawnPlayerP47Test(state, "p1", "brake"), true);
    assert.equal(p1.speed, AIRCRAFT_CONFIG.p47.cruiseSpeed);

    // 3. Bounce scenario hits ground hard enough to damage + rebound into air
    assert.equal(spawnPlayerP47Test(state, "p1", "bounce"), true);
    let bounced = false;
    for (let t = 0; t < 60; t++) {
      stepSimulation(state, { p1: {} });
      if (state.events.some((e) => e.type === "hard_landing" && e.bounced)) {
        bounced = true;
        break;
      }
    }
    assert.equal(bounced, true, "Bounce scenario triggers survivable ground bounce");
    assert.ok(p1.alive && p1.y > 0 && p1.vy > 20);

    // 4. Crash scenario triggers fatal slide and destroys spawned target in path
    assert.equal(spawnPlayerP47Test(state, "p1", "crash"), true);
    const startTargets = state.targets.filter((t) => t.hp > 0).length;
    let crashStarted = false;
    for (let t = 0; t < 120; t++) {
      stepSimulation(state, { p1: {} });
      if (state.events.some((e) => e.type === "crash_slide_start")) crashStarted = true;
    }
    assert.equal(crashStarted, true, "Crash scenario enters fatal crash slide");
    const remainingTargets = state.targets.filter((t) => t.hp > 0 && !t.respawnTimer).length;
    assert.ok(remainingTargets < startTargets || state.targets.some((t) => t.hp === 0), "Crash slide hits target ahead");

    // 5. Changing sineOmega mid-flight accumulates wavePhase incrementally with zero jump
    assert.equal(spawnPlayerP47Test(state, "p1", "air"), true);
    for (let t = 0; t < 60; t++) stepSimulation(state, { p1: { right: true } });
    const phaseBefore = p1.wavePhase;
    updateP47Config({ sineOmega: 2.4 });
    stepSimulation(state, { p1: { right: true } });
    const deltaPhase = p1.wavePhase - phaseBefore;
    assert.ok(Math.abs(deltaPhase - 2.4 / 60) < 1e-6, "wavePhase advances smoothly without teleporting on live sineOmega edit");
  } finally {
    updateP47Config({ reset: true });
  }
});

test("Phase 2: Shared Team War Funds income, bunker neutralization, HQ victory & rematch reset", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const p1 = addPlayer(state, "p1", "allied", "heli");

  // 1. Passive income tick at 60 ticks: $10 base with 0 bunkers
  const startAllied = state.teamFunds.allied;
  for (let t = 0; t < 60; t++) stepSimulation(state, { p1: {} });
  assert.equal(state.teamFunds.allied, startAllied + BASE_INCOME_PER_SEC);

  // Controlling 2 bunkers adds $6 each -> $22/sec
  state.bunkers[0].owner = "allied";
  state.bunkers[1].owner = "allied";
  const before2Bunkers = state.teamFunds.allied;
  for (let t = 0; t < 60; t++) stepSimulation(state, { p1: {} });
  assert.equal(state.teamFunds.allied, before2Bunkers + BASE_INCOME_PER_SEC + 2 * BUNKER_INCOME_PER_SEC);

  // 2. Enemy bunker neutralization (owner -> neutral when HP reaches 0)
  state.bunkers[2].owner = "enemy";
  state.bunkers[2].hp = 120;
  p1.x = state.bunkers[2].x - 300;
  p1.y = 35;
  p1.dir = 1;
  p1.pitch = 0;
  p1.vx = 0;
  p1.vy = 0;
  stepSimulation(state, { p1: { fireSecondary: true } });
  let neutralized = false;
  for (let t = 0; t < 45; t++) {
    stepSimulation(state, { p1: {} });
    if (state.events.some((e) => e.type === "bunker_neutralized")) neutralized = true;
  }
  assert.equal(neutralized, true, "Destroying enemy bunker emits bunker_neutralized");
  assert.equal(state.bunkers[2].owner, "neutral");
  assert.equal(state.bunkers[2].hp, 0);

  // 3. Home Base HQ is immune to aircraft damage; ground units destroy Enemy HQ and declare victory
  state.hqs.enemy.hp = 100;
  p1.x = BASES.enemy.hqX - 350;
  p1.y = 45;
  p1.pitch = 0;
  p1.secondaryCooldown = 0;
  stepSimulation(state, { p1: { fireSecondary: true } });
  for (let t = 0; t < 40; t++) {
    stepSimulation(state, { p1: {} });
  }
  assert.equal(state.hqs.enemy.hp, 100, "Home base is immune from aircraft damage");

  spawnGroundUnit(state, "allied", "mbt", BASES.enemy.hqX - 250);
  for (let t = 0; t < 90; t++) {
    stepSimulation(state, { p1: {} });
    if (state.winner) break;
  }
  assert.equal(state.hqs.enemy.hp, 0);
  assert.equal(state.winner, "allied", "Destroying Enemy HQ sets state.winner = 'allied'");
  assert.equal(handlePlayerRequisition(state, "p1", "1"), false, "Cannot requisition after match ends");

  resetMatch(state);
  assert.equal(state.winner, null);
  assert.equal(state.hqs.enemy.hp, BASES.enemy.maxHp);
  assert.equal(state.teamFunds.allied, 500);
});

test("Phase 2: Requisition [1] Infantry captures bunkers & fights; Armored APC is removed", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const p1 = addPlayer(state, "p1", "allied", "heli");
  state.teamFunds.allied = 1000;

  // Armored APC has been removed from requisitions and spawner
  assert.equal(handlePlayerRequisition(state, "p1", "apc"), false);
  assert.equal(spawnGroundUnit(state, "allied", "armored_apc"), null);

  // Tank [3] rolls past neutral bunker without capturing it
  const tank = handlePlayerRequisition(state, "p1", "3");
  assert.ok(tank);
  assert.equal(tank.kind, "main_battle_tank");
  assert.equal(state.teamFunds.allied, 600);
  tank.x = state.bunkers[0].x - 30;
  for (let t = 0; t < 90; t++) stepSimulation(state, { p1: {} });
  assert.equal(state.bunkers[0].owner, "neutral", "MBT cannot capture neutral bunkers");

  // Infantry [1] captures neutral/0-HP bunker and restores 1,000 HP
  state.bunkers[0].hp = 0;
  const inf = handlePlayerRequisition(state, "p1", "1");
  assert.ok(inf);
  inf.x = state.bunkers[0].x - 40;
  for (let t = 0; t < 90; t++) stepSimulation(state, { p1: {} });
  assert.equal(state.bunkers[0].owner, "allied", "Infantry [1] captures neutralized bunker");
  assert.equal(state.bunkers[0].hp, 1000);
});

test("Phase 2: [2] AA Flak/SAM Truck fires unguided predictive SAMs while Bases and Bunkers never fire AA", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const allied = addPlayer(state, "p1", "allied", "p47");
  allied.x = 500;
  allied.y = 320;
  allied.speed = 420;
  allied.vx = 420;

  const aa = spawnGroundUnit(state, "enemy", "2", 950);
  assert.ok(aa);

  // Step until enemy AA launches unguided SAM + triggers incoming AA warning
  let aaSam = null;
  for (let t = 0; t < 20; t++) {
    stepSimulation(state, { p1: { right: true } });
    aaSam = state.projectiles.find((pr) => pr.kind === "sam_missile" && pr.guided === false);
    if (aaSam) break;
  }
  assert.ok(aaSam, "Enemy AA truck fires unguided straight-line SAM missile at airborne aircraft");
  assert.ok(allied.aaWarningTicks > 0, "Targeted aircraft receives incoming AA SAM warning");
  assert.equal(state.flares.length, 0, "Flares are removed");

  // Bases and Bunkers must NOT fire AA flak or SAMs at approaching enemy aircraft
  const noAaState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  noAaState.bunkers[2].owner = "enemy";
  noAaState.bunkers[2].hp = 1000;
  const lowPlane = addPlayer(noAaState, "p2", "allied", "heli");
  lowPlane.x = noAaState.bunkers[2].x + 120; // well within bunker AA envelope previously
  lowPlane.y = 140;
  for (let t = 0; t < 60; t++) {
    lowPlane.y = 140;
    stepSimulation(noAaState, { p2: {} });
  }
  assert.equal(noAaState.projectiles.length, 0, "Enemy bunkers do not fire AA flak at aircraft");

  const baseApproach = addPlayer(noAaState, "p3", "allied", "heli");
  baseApproach.x = BASES.enemy.hqX - 450;
  baseApproach.y = 240;
  for (let t = 0; t < 60; t++) {
    baseApproach.y = 240;
    stepSimulation(noAaState, { p2: {}, p3: {} });
  }
  assert.equal(noAaState.projectiles.length, 0, "Enemy Base HQ never fires AA flak or SAM missiles at aircraft");
});

test("Phase 2: [3] MBT, [4] Howitzer rear-hit 1.75x & standoff, [6] Supply Truck +25 HP/s aura, Bunker ground defense", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const p1 = addPlayer(state, "p1", "allied", "heli");
  state.teamFunds.allied = 2000;

  // Howitzer [4] outranges MBT [3] and fires splash shells
  const howitzer = handlePlayerRequisition(state, "p1", "4");
  howitzer.x = 0;
  const enemyTank = spawnGroundUnit(state, "enemy", "3", 650);
  const enemyHpBefore = enemyTank.hp;
  for (let t = 0; t < 160; t++) stepSimulation(state, { p1: {} });
  assert.ok(enemyTank.hp < enemyHpBefore, "Howitzer engages enemy MBT from standoff range (650m)");

  // Rear-hit 1.75x damage on MBT in state.units (enemy tank facing -X, P-47 sweeps -X from behind dropping dumb bomb)
  const rearTank = spawnGroundUnit(state, "enemy", "3", -1200);
  const bomber = addPlayer(state, "bomber", "allied", "p47");
  bomber.x = -1057;
  bomber.y = 140;
  bomber.dir = -1;
  bomber.speed = 230;
  bomber.vx = -230; // moving -X -> dumb bomb hits enemy tank (dir = -1) from behind!
  stepSimulation(state, { bomber: { left: true, fireSecondary: true } });
  let sawRearHit = false;
  for (let t = 0; t < 90; t++) {
    stepSimulation(state, { bomber: { left: true } });
    if (state.events.some((e) => e.type === "explosion" && e.rearHit)) sawRearHit = true;
  }
  assert.equal(sawRearHit, true, "Bombing ground MBT from behind triggers 1.75x rearHit");
  assert.equal(rearTank.hp, rearTank.maxHp - Math.round(AIRCRAFT_CONFIG.p47.bombDamage * 1.75));
  removePlayer(state, "bomber");

  // Supply Truck [6] heals damaged friendly MBT at +25 HP/s
  const damagedMbt = spawnGroundUnit(state, "allied", "3", -3000);
  damagedMbt.hp = 300;
  const supply = handlePlayerRequisition(state, "p1", "6");
  assert.equal(supply.kind, "supply_truck");
  supply.x = -3100;
  for (let t = 0; t < 120; t++) stepSimulation(state, { p1: {} }); // 2s = +50 HP
  assert.ok(damagedMbt.hp >= 348 && damagedMbt.hp <= 360, "Supply truck heals nearby friendly armor at +25 HP/s");

  // Captured bunker fires defensive ground shots at approaching enemy infantry
  state.bunkers[2].owner = "allied";
  state.bunkers[2].hp = 1000;
  const intruderInf = spawnGroundUnit(state, "enemy", "1", state.bunkers[2].x + 250);
  for (let t = 0; t < 120; t++) stepSimulation(state, { p1: {} });
  assert.ok(intruderInf.hp < 40, "Captured bunker shoots approaching enemy ground units");
});

test("Phase 2: Civilian distress, Helicopter & [5] Ambulance rescue payout ($40N + $15N^2) & -$100 kill penalty", () => {
  assert.equal(calculateCivilianPayout(1), 55);
  assert.equal(calculateCivilianPayout(4), 400);
  assert.equal(calculateCivilianPayout(8), 1280);

  // 1. Helicopter low hover rescue + E doesn't drop civilians + pad unload payout
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const heli = addPlayer(state, "p1", "allied", "heli");
  heli.passengers = ["infantry"];
  heli.x = -900;
  heli.y = 4;
  heli.vx = 0;

  spawnCivilian(state, -830);
  spawnCivilian(state, -810);
  assert.equal(state.civilians[0].state, "wave");

  let sawTurn = false;
  let sawRun = false;
  for (let t = 0; t < 180; t++) {
    stepSimulation(state, { p1: {} });
    if (state.civilians.some((c) => c.state === "turn")) sawTurn = true;
    if (state.civilians.some((c) => c.state === "run")) sawRun = true;
    if (state.civilians.length === 0) break;
  }
  assert.ok(sawTurn && sawRun, "Civilian plays turn -> run transition before boarding");
  assert.equal(heli.passengers.filter((p) => p === "civilian").length, 2);

  // Dropping paratrooper airborne drops infantry, never rescued civilians
  heli.y = 120;
  assert.equal(handlePlayerUtility(state, "p1"), true);
  assert.equal(handlePlayerUtility(state, "p1"), false, "E key cannot drop rescued civilians as paratroopers");

  // Land on friendly pad -> civilians offboard in a line toward base HQ and pay out on touching HQ
  const fundsBeforeUnload = state.teamFunds.allied;
  heli.x = BASES.allied.padCenterX;
  heli.y = 0;
  heli.vx = 0;
  stepSimulation(state, { p1: {} });
  assert.equal(heli.passengers.length, 0);
  assert.equal(state.offboardingCivilians.length, 2, "Touching down on pad offboards civilians onto base tarmac");
  let heliRescueEv = null;
  for (let t = 0; t < 300; t++) {
    stepSimulation(state, { p1: {} });
    const ev = state.events.find((e) => e.type === "civilians_rescued" && e.by === "heli");
    if (ev) {
      heliRescueEv = ev;
      break;
    }
  }
  assert.ok(heliRescueEv, "Offboarded civilians reach HQ and trigger payout");
  assert.equal(heliRescueEv.payout, calculateCivilianPayout(2));
  assert.ok(state.teamFunds.allied >= fundsBeforeUnload + calculateCivilianPayout(2));

  // 2. Field Ambulance [5] drives to civilian, boards, and returns to HQ for payout
  const ambState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  addPlayer(ambState, "p1", "allied", "p47");
  ambState.teamFunds.allied = 500;
  const amb = handlePlayerRequisition(ambState, "p1", "5");
  assert.ok(amb);
  assert.equal(amb.kind, "ambulance");
  amb.x = BASES.allied.hqX + 1200;
  spawnCivilian(ambState, BASES.allied.hqX + 1600);
  const fundsAfterBuy = ambState.teamFunds.allied;

  let rescuedByAmb = false;
  for (let t = 0; t < 1800; t++) {
    stepSimulation(ambState, { p1: {} });
    if (ambState.events.some((e) => e.type === "civilians_rescued" && e.by === "ambulance")) {
      rescuedByAmb = true;
      break;
    }
  }
  assert.equal(rescuedByAmb, true, "Ambulance drives to civilian, boards, and returns to HQ for payout");
  assert.ok(ambState.teamFunds.allied >= fundsAfterBuy + calculateCivilianPayout(1));

  // 3. Friendly-fire civilian kill deducts $100
  const penState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const shooter = addPlayer(penState, "p1", "allied", "heli");
  shooter.x = -980;
  shooter.y = 12;
  shooter.dir = 1;
  penState.teamFunds.allied = 400;
  spawnCivilian(penState, -900);
  for (let t = 0; t < 20; t++) {
    stepSimulation(penState, { p1: { firePrimary: true } });
    if (penState.civilians.length === 0) break;
  }
  assert.equal(penState.civilians.length, 0);
  assert.equal(penState.teamFunds.allied, 400 - CIVILIAN_KILL_PENALTY);
});

test("Phase 2: Special Weapons [Z] B-52 Carpet Raid drops 24 bombs & [X] V2 Missile steers via arrows & deals AoE", () => {
  // 1. Q-menu [8] and [9] no longer buy B-52 / V2
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  addPlayer(state, "p1", "allied", "p47");
  state.teamFunds.allied = 1500;
  assert.equal(handlePlayerRequisition(state, "p1", "8", { targetX: 1200 }), false, "Q->8 no longer launches B-52");
  assert.equal(handlePlayerRequisition(state, "p1", "9"), false, "Q->9 no longer launches V2");
  assert.equal(launchSpecialWeapon(state, "p1", "b52", { targetX: 1200 }), false, "B-52 locked until special weapon earned");

  // Unlock 2 charges to exercise B-52 launch + mid-air interception
  state.specialWeapons.allied.available = 2;
  const b52 = launchSpecialWeapon(state, "p1", "b52", { targetX: 1200 });
  assert.ok(b52);
  assert.equal(state.teamFunds.allied, 1500, "Special weapon B-52 launch costs zero war funds");
  b52.x = 380; // start just ahead of strip [450 .. 1950]

  let bombsDropped = 0;
  for (let t = 0; t < 320; t++) {
    stepSimulation(state, { p1: {} });
    bombsDropped += state.events.filter((e) => e.type === "b52_bomb_dropped").length;
  }
  assert.equal(bombsDropped, 24, "B-52 drops exact 24 carpet bombs across target zone");

  // Enemy P-47 can intercept and shoot down a B-52 mid-flight with wing cannons
  const b52Target = launchSpecialWeapon(state, "p1", "b52", { targetX: 0 });
  b52Target.x = 0;
  b52Target.hp = 30;
  const interceptor = addPlayer(state, "e1", "enemy", "p47");
  interceptor.x = 260;
  interceptor.y = b52Target.y;
  interceptor.dir = -1;
  interceptor.vx = -420;
  interceptor.speed = 420;
  let shotDown = false;
  for (let t = 0; t < 45; t++) {
    stepSimulation(state, { e1: { firePrimary: true } });
    if (state.events.some((e) => e.type === "b52_destroyed")) shotDown = true;
  }
  assert.equal(shotDown, true, "Climbing P-47 can intercept and destroy B-52 mid-flight");

  // 2. Steerable V2 Cruise Missile transfers steering control & deals massive AoE
  const v2State = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const launcher = addPlayer(v2State, "p1", "allied", "heli");
  v2State.teamFunds.allied = 1000;
  v2State.specialWeapons.allied.available = 2;
  const targetTank = spawnGroundUnit(v2State, "enemy", "3", 1200);
  targetTank.vx = 0;

  const v2 = launchSpecialWeapon(v2State, "p1", "v2");
  assert.ok(v2);
  assert.equal(launcher.controllingV2Id, v2.id);
  assert.equal(v2State.teamFunds.allied, 1000, "Special weapon V2 launch costs zero war funds");

  // Climb slightly then pitch down via ArrowDown to verify steering control
  for (let t = 0; t < 25; t++) stepSimulation(v2State, { p1: {} });
  const pitchBeforeSteer = v2.pitch;
  for (let t = 0; t < 18; t++) stepSimulation(v2State, { p1: { down: true, right: true } });
  assert.ok(v2.pitch < pitchBeforeSteer, "ArrowDown pitches V2 nose downward");
  assert.ok(v2.speed > STRATEGIC_CONFIG.v2_missile.speed, "ArrowRight accelerates V2 missile");

  // Place V2 above enemy tank diving down -> detonates and destroys tank with AoE
  v2.x = 1140;
  v2.y = 75;
  v2.pitch = -0.7;
  let detonated = false;
  for (let t = 0; t < 40; t++) {
    stepSimulation(v2State, { p1: { down: true } });
    if (v2State.events.some((e) => e.type === "v2_detonated")) {
      detonated = true;
      break;
    }
  }
  assert.equal(detonated, true, "Steerable V2 detonates on enemy armor");
  assert.equal(launcher.controllingV2Id, null, "Camera/control returns to player after V2 detonation");
  assert.equal(v2State.units.filter((u) => u.id === targetTank.id && u.hp > 0).length, 0);

  // V2 Cruise Missile is interceptable in mid-air by Helicopter missile
  const v2Victim = launchSpecialWeapon(v2State, "p1", "v2");
  v2Victim.x = 0;
  v2Victim.y = 400;
  v2Victim.pitch = 0;
  const defender = addPlayer(v2State, "e1", "enemy", "heli");
  defender.x = 420;
  defender.y = 417;
  defender.dir = -1;
  defender.vx = 0;
  defender.pitch = 0;
  stepSimulation(v2State, { e1: { fireSecondary: true } });
  let intercepted = false;
  for (let t = 0; t < 45; t++) {
    stepSimulation(v2State, {});
    if (v2State.events.some((e) => e.type === "v2_intercepted")) intercepted = true;
  }
  assert.equal(intercepted, true, "Enemy aircraft can intercept launched V2 missile mid-flight");
});

test("Phase 3: Match modes (1v1, 2v2, 3v3) & dynamic bot slot auto-fill", () => {
  const state = createInitialState({ includePracticeTargets: false, matchMode: "1v1", botsEnabled: true });
  addPlayer(state, "h1", "allied", "heli", { isBot: false, callsign: "H1" });
  syncBotPlayers(state);

  const countTeam = (team) => Object.values(state.players).filter((p) => p.team === team).length;
  assert.equal(countTeam("allied"), 1);
  assert.equal(countTeam("enemy"), 1);
  assert.equal(Object.values(state.players).filter((p) => p.team === "enemy" && p.isBot).length, 1);

  configureMatch(state, { matchMode: "2v2" });
  assert.equal(countTeam("allied"), 2);
  assert.equal(countTeam("enemy"), 2);

  configureMatch(state, { matchMode: "3v3" });
  assert.equal(countTeam("allied"), 3);
  assert.equal(countTeam("enemy"), 3);

  // Adding a second human on allied replaces one allied bot slot cleanly
  addPlayer(state, "h2", "allied", "p47", { isBot: false, callsign: "H2" });
  syncBotPlayers(state);
  assert.equal(countTeam("allied"), 3);
  assert.equal(Object.values(state.players).filter((p) => p.team === "allied" && p.isBot).length, 1);

  // Removing h2 restores the bot slot; disabling bots removes all bots
  removePlayer(state, "h2");
  syncBotPlayers(state);
  assert.equal(countTeam("allied"), 3);
  assert.equal(Object.values(state.players).filter((p) => p.team === "allied" && p.isBot).length, 2);

  configureMatch(state, { botsEnabled: false });
  assert.equal(Object.values(state.players).filter((p) => p.isBot).length, 0);
});

test("Phase 3: AI Bot Commanders spend funds & AI pilots take off and fly sorties", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false, matchMode: "2v2", botsEnabled: true });
  addPlayer(state, "h1", "allied", "heli", { isBot: false });
  syncBotPlayers(state);

  state.teamFunds.allied = 1000;
  state.teamFunds.enemy = 1000;

  // Step 120 ticks (2 seconds): bots should requisition units and take off from pads
  for (let t = 0; t < 120; t++) {
    stepSimulation(state, { h1: {} });
  }

  assert.ok(state.units.some((u) => u.team === "allied"), "Allied AI commander buys ground units");
  assert.ok(state.units.some((u) => u.team === "enemy"), "Enemy AI commander buys ground units");

  const bots = Object.values(state.players).filter((p) => p.isBot);
  assert.ok(bots.length >= 2);
  assert.ok(bots.some((b) => b.y > 20), "AI pilots lift off and fly airborne sorties");
});

test("Phase 3: 20 Hz compact network snapshots and client-side prediction reconciliation", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const p1 = addPlayer(state, "p1", "allied", "p47");
  p1.x = -1234.56789;
  p1.y = 321.98765;
  p1.vx = 412.3456;

  const snap = createNetworkSnapshot(state, [{ type: "income_tick", team: "allied", income: 10, tick: 1 }]);
  assert.equal(snap.players.p1.x, -1234.57);
  assert.equal(snap.players.p1.y, 321.99);
  assert.equal(snap.players.p1.vx, 412.35);
  assert.equal(snap.events.length, 1);

  // Small discrepancy (< 180m) blends smoothly instead of hard snapping
  const localState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const localP = addPlayer(localState, "p1", "allied", "p47");
  localP.x = 100;
  localP.y = 200;
  localP.vx = 400;

  const serverState = createNetworkSnapshot(localState);
  serverState.players.p1.x = 140;
  serverState.players.p1.y = 220;

  const reconciled = reconcileClientState(localState, serverState, "p1");
  assert.ok(reconciled.players.p1.x > 100 && reconciled.players.p1.x < 140, "Blends small horizontal prediction drift");
  assert.ok(reconciled.players.p1.y > 200 && reconciled.players.p1.y < 220, "Blends small vertical prediction drift");

  // Large discrepancy (>= 180m) snaps directly to authoritative server state
  serverState.players.p1.x = 500;
  const snapped = reconcileClientState(localState, serverState, "p1");
  assert.equal(snapped.players.p1.x, 500, "Large discrepancy snaps cleanly to server position");
});

test("Phase 3 Lobby: holds match clock in lobby, applies team/aircraft/callsign choices, launches and returns cleanly", () => {
  const state = createInitialState({ phase: "lobby", roomId: "BRAVO", matchMode: "2v2", botsEnabled: true });
  addPlayer(state, "p1", "allied", "heli", { isBot: false, callsign: "P1" });
  syncBotPlayers(state);

  assert.equal(state.phase, "lobby");
  assert.equal(state.roomId, "BRAVO");

  // Stepping simulation in lobby phase must hold tick, funds, and units frozen
  for (let t = 0; t < 120; t++) {
    stepSimulation(state, { p1: { firePrimary: true, right: true } });
  }
  assert.equal(state.tick, 0, "Simulation tick stays paused at 0 during pre-match lobby");
  assert.equal(state.teamFunds.allied, 500);
  assert.equal(state.units.length, 0);

  // Player switches to Enemy team, P-47 Thunderbolt, callsign "ACE", and marks Ready
  const updated = setPlayerLobbyChoice(state, "p1", {
    team: "enemy",
    aircraftType: "p47",
    callsign: "ACE",
    ready: true
  });
  assert.equal(updated.team, "enemy");
  assert.equal(updated.aircraftType, "p47");
  assert.equal(updated.callsign, "ACE");
  assert.equal(updated.ready, true);
  assert.equal(updated.x, BASES.enemy.stripSpawnX);

  const alliedCount = Object.values(state.players).filter((p) => p.team === "allied").length;
  const enemyCount = Object.values(state.players).filter((p) => p.team === "enemy").length;
  assert.equal(alliedCount, 2, "Allied bots rebalance to 2 when p1 switches to Enemy");
  assert.equal(enemyCount, 2, "Enemy roster stays 2 total (1 human + 1 bot)");

  // Start match -> enters playing phase preserving choices and resumes simulation
  startMatch(state);
  assert.equal(state.phase, "playing");
  assert.equal(state.players.p1.team, "enemy");
  assert.equal(state.players.p1.aircraftType, "p47");
  assert.equal(state.players.p1.callsign, "ACE");

  stepSimulation(state, { p1: { left: true } });
  assert.equal(state.tick, 1, "Simulation advances normally once match starts");

  // Return to lobby -> resets match back to lobby phase
  returnToLobby(state);
  assert.equal(state.phase, "lobby");
  assert.equal(state.tick, 0);
  assert.equal(state.players.p1.ready, false);
});

test("No synthetic takeoff assists: P-47 and Helicopter obey exact user inputs plus liftoff reconciliation", () => {
  // 1. Holding Up alone on grounded P-47 does NOT inject thrust or lift off
  const sUp = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const pUp = addPlayer(sUp, "p1", "allied", "p47");
  for (let i = 0; i < 90; i++) {
    stepSimulation(sUp, { p1: { up: true } });
  }
  assert.equal(pUp.speed, 0, "Holding Up alone on runway without thrust builds zero speed");
  assert.equal(pUp.y, 0, "Holding Up alone on runway without thrust does not lift off");
  assert.equal(pUp.x, BASES.allied.stripSpawnX, "Plane remains parked when holding Up alone");

  // 2. Holding Right alone rolls past takeoffSpeed without lifting off; Right + Up lifts off cleanly
  const sRight = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const pRight = addPlayer(sRight, "p1", "allied", "p47");
  for (let i = 0; i < 120; i++) {
    stepSimulation(sRight, { p1: { right: true } });
  }
  assert.ok(pRight.speed >= AIRCRAFT_CONFIG.p47.takeoffSpeed, "P-47 accelerates past takeoffSpeed on runway with thrust");
  assert.equal(pRight.y, 0, "P-47 stays on runway when holding Right alone without Up");
  for (let i = 0; i < 10; i++) {
    stepSimulation(sRight, { p1: { right: true, up: true } });
  }
  assert.ok(pRight.y > 4, "P-47 lifts off once Right + Up are held at >= takeoffSpeed");

  // 3. Holding Right alone on grounded Helicopter does NOT inject Up; Up + Right lifts off and moves forward
  const sHeli = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const pHeli = addPlayer(sHeli, "p1", "allied", "heli");
  for (let i = 0; i < 30; i++) {
    stepSimulation(sHeli, { p1: { right: true } });
  }
  assert.equal(pHeli.y, 0, "Helicopter does not lift off pad when pressing Right alone");
  for (let i = 0; i < 30; i++) {
    stepSimulation(sHeli, { p1: { right: true, up: true } });
  }
  assert.ok(pHeli.y > 4, "Helicopter lifts off pad when pressing Up + Right");
  assert.ok(pHeli.x > BASES.allied.padCenterX + 10, "Helicopter moves forward when pressing Up + Right");

  // 4. Stale grounded server snapshot does not pull just-launched local client back to y = 0
  const localSt = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const lp = addPlayer(localSt, "p1", "allied", "p47");
  lp.y = 8;
  lp.vy = 60;
  lp.speed = 290;
  lp.throttle = 1;
  lp.turnHoldProgress = 0.4;
  const srvSt = createNetworkSnapshot(localSt);
  srvSt.players.p1.y = 0;
  srvSt.players.p1.vy = 0;
  srvSt.players.p1.throttle = 0;
  srvSt.players.p1.turnHoldProgress = 0;
  const rec = reconcileClientState(localSt, srvSt, "p1");
  assert.equal(rec.players.p1.y, 8, "Just-launched client altitude is preserved against grounded server snapshot");
  assert.equal(rec.players.p1.throttle, 1, "Local throttle is preserved during reconciliation");
  assert.equal(rec.players.p1.turnHoldProgress, 0.4, "Local turnHoldProgress is preserved during reconciliation");
});

test("Network snapshots carry all state stepSimulation needs so client-side prediction never throws", () => {
  const server = createInitialState({ phase: "lobby", roomId: "ALPHA", matchMode: "1v1", botsEnabled: true });
  addPlayer(server, "p1", "allied", "heli", { isBot: false, callsign: "P1" });
  syncBotPlayers(server);
  startMatch(server);

  const wire = () => JSON.parse(JSON.stringify(createNetworkSnapshot(server)));
  let client = wire();
  for (const key of ["baseAa", "nextEntityId", "botThinkCooldown", "autoProduction", "autoProdCooldown", "autoProdCounter", "autoProdState", "specialWeapons"]) {
    assert.ok(key in client, `snapshot includes ${key}`);
  }

  const inp = { right: true, up: true };
  for (let t = 0; t < 120; t++) {
    stepSimulation(server, { p1: inp });
    assert.doesNotThrow(() => stepSimulation(client, { p1: inp }), `client prediction tick ${t} must not throw`);
    if (t % 3 === 0) client = reconcileClientState(client, wire(), "p1");
  }
  assert.ok(client.players.p1.y > 20, "Predicted helicopter climbs on client");
  assert.ok(client.players.p1.x > BASES.allied.padCenterX + 50, "Predicted helicopter moves forward on client");
});

test("Auto troop production deploys infantry/AA/tanks, spaces gate exits, pauses after 5-unit column, and ignores manual spawns", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: false });
  addPlayer(state, "p1", "allied", "heli");
  state.teamFunds.allied = 10000;

  // Off by default -> zero auto spawns
  for (let t = 0; t < 120; t++) stepSimulation(state, { p1: {} });
  assert.equal(state.units.length, 0, "No auto-produced units spawn when autoProduction is off");

  assert.equal(setAutoProduction(state, "allied", true), true);
  assert.ok(state.events.some((e) => e.type === "auto_production_toggled" && e.team === "allied" && e.enabled === true));

  const gateX = BASES.allied.hqX + 120;
  const autoSpawns = [];
  let prevAutoUnit = null;

  // Step through 1st column (5 units) plus pause ticks
  for (let t = 0; t < 1250; t++) {
    // At tick 20, player manually deploys 3 tanks at the gate -> must NOT interrupt auto pacing or count toward the 5-unit cap
    if (t === 20) {
      for (let m = 0; m < 3; m++) {
        const man = handlePlayerRequisition(state, "p1", "3");
        assert.ok(man);
        man.vx = 0;
      }
    }

    const prevXBeforeTick = prevAutoUnit ? prevAutoUnit.x : null;
    stepSimulation(state, { p1: {} });

    for (const ev of state.events) {
      if (ev.type === "unit_requisitioned" && ev.auto && ev.team === "allied") {
        if (prevXBeforeTick !== null) {
          assert.ok(
            prevXBeforeTick - gateX >= AUTO_PRODUCTION_GATE_CLEARANCE - 2,
            `Auto unit #${autoSpawns.length + 1} waits until previous auto unit clears ${AUTO_PRODUCTION_GATE_CLEARANCE}m past gate`
          );
        }
        autoSpawns.push(ev);
        prevAutoUnit = state.units.find((u) => u.id === ev.unitId);
      }
    }
    if (autoSpawns.length === AUTO_PRODUCTION_COLUMN_SIZE) break;
  }

  assert.equal(autoSpawns.length, AUTO_PRODUCTION_COLUMN_SIZE, "First column spawns 5 auto-purchased troops cleanly");
  const kinds = autoSpawns.map((s) => s.unitKind);
  assert.deepEqual(kinds, ["main_battle_tank", "infantry", "main_battle_tank", "aa_flak_truck", "main_battle_tank"]);
  assert.ok(kinds.includes("infantry"), "Auto mode deploys infantry");
  assert.ok(kinds.includes("aa_flak_truck"), "Auto mode deploys AA flak");
  assert.equal(kinds.filter((k) => k === "main_battle_tank").length, 3, "Auto mode deploys primarily tanks");

  // Immediately after 5th unit, column pause must hold for AUTO_PRODUCTION_COLUMN_PAUSE_TICKS despite ample funds
  assert.ok(
    state.autoProdState.allied.pauseTicks === AUTO_PRODUCTION_COLUMN_PAUSE_TICKS,
    "Column pause starts right after 5 auto units"
  );
  for (let t = 0; t < AUTO_PRODUCTION_COLUMN_PAUSE_TICKS - 5; t++) {
    stepSimulation(state, { p1: {} });
    assert.equal(
      state.events.some((e) => e.type === "unit_requisitioned" && e.auto && e.team === "allied"),
      false,
      `Tick ${t}: no auto spawn during 5-unit column break even with abundant funds`
    );
  }

  // Right after the pause finishes, column #2 begins deploying
  let secondColFirst = null;
  for (let t = 0; t < 20; t++) {
    stepSimulation(state, { p1: {} });
    secondColFirst = state.events.find((e) => e.type === "unit_requisitioned" && e.auto && e.team === "allied");
    if (secondColFirst) break;
  }
  assert.ok(secondColFirst, "Auto mode resumes next column cleanly after break pause");
  assert.equal(secondColFirst.unitKind, "main_battle_tank");

  // Disable auto production -> stops spawning even with remaining funds
  const totalBeforeOff = state.units.length;
  assert.equal(setAutoProduction(state, "allied", false), false);
  for (let t = 0; t < 180; t++) stepSimulation(state, { p1: {} });
  assert.equal(state.units.length, totalBeforeOff, "Stopping auto production halts automatic spawning");
});

test("AA Flak Truck SAMs respect visual range, travel in strict straight lines, predict intercepts, and select 3 speed profiles", () => {
  // 1. Visual range cutoff (> 750m -> no launch)
  const outState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const outHeli = addPlayer(outState, "p1", "allied", "heli");
  outHeli.x = -500;
  outHeli.y = 300;
  spawnGroundUnit(outState, "enemy", "2", 500); // dist > 1000m > 750m
  for (let t = 0; t < 90; t++) stepSimulation(outState, { p1: {} });
  assert.equal(outState.projectiles.filter((p) => p.kind === "sam_missile").length, 0, "No SAM launched outside visual LOS range");

  // 2. Profile selection across slow / medium / fast targets
  const slowTarget = { x: -300, y: 220, vx: 60, vy: 0, ref: { turnTimer: 0 } };
  const slowPlan = planSamInterception(0, 34, slowTarget, null, { damaged: false });
  assert.ok(slowPlan);
  assert.equal(slowPlan.profile, "slow");
  assert.equal(slowPlan.speed, UNIT_CONFIG.aa_truck.samSpeeds.slow);

  const medTarget = { x: -350, y: 260, vx: 280, vy: 0, ref: { turnTimer: 0 } };
  const medPlan = planSamInterception(0, 34, medTarget, null, { damaged: false });
  assert.ok(medPlan);
  assert.equal(medPlan.profile, "medium");
  assert.equal(medPlan.speed, UNIT_CONFIG.aa_truck.samSpeeds.medium);

  const fastTarget = { x: -450, y: 300, vx: 520, vy: 0, ref: { turnTimer: 0 } };
  const fastPlan = planSamInterception(0, 34, fastTarget, null, { damaged: false });
  assert.ok(fastPlan);
  assert.equal(fastPlan.profile, "fast");
  assert.equal(fastPlan.speed, UNIT_CONFIG.aa_truck.samSpeeds.fast);

  // 3. Straight-line trajectory & predictive intercept hit on moving helicopter
  const hitState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const movingHeli = addPlayer(hitState, "p1", "allied", "heli");
  movingHeli.x = -420;
  movingHeli.y = 220;
  movingHeli.vx = 95;
  movingHeli.vy = 0;
  const enemyAa = spawnGroundUnit(hitState, "enemy", "2", 120);
  enemyAa.speed = 0; // hold position to test pure intercept geometry

  stepSimulation(hitState, { p1: {} });
  const sam = hitState.projectiles.find((p) => p.kind === "sam_missile");
  assert.ok(sam, "AA truck launches predictive SAM inside visual range");
  assert.equal(sam.guided, false);
  const initVx = sam.vx;
  const initVy = sam.vy;
  const startX = sam.x;
  const startY = sam.y;
  const hpStart = movingHeli.hp;

  // Keep helicopter moving steadily at vx=95, vy=0 (bypass idle sink by tiny collective) and confirm straight line & hit
  let hitHeli = false;
  for (let t = 0; t < 150; t++) {
    movingHeli.vx = 95;
    movingHeli.vy = 0;
    movingHeli.y = 220;
    stepSimulation(hitState, { p1: {} });
    if (movingHeli.hp < hpStart) {
      hitHeli = true;
      break;
    }
    if (hitState.projectiles.includes(sam)) {
      assert.equal(sam.vx, initVx, "Unguided SAM keeps constant vx (straight line)");
      assert.equal(sam.vy, initVy, "Unguided SAM keeps constant vy (straight line)");
      const cross = (sam.x - startX) * initVy - (sam.y - startY) * initVx;
      assert.ok(Math.abs(cross) < 1e-4, "Unguided SAM moves along exact straight ray");
    }
  }
  assert.equal(hitHeli, true, "Predictive straight-line SAM intercepts steadily moving aircraft");
});

test("All ground troops except ambulances progress strictly forward toward enemy base without ever retreating", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  // Place enemy unit BEHIND allied spawn position and keep neutral bunkers behind
  spawnGroundUnit(state, "enemy", "1", -450);

  const alliedUnits = [
    spawnGroundUnit(state, "allied", "1", 100),
    spawnGroundUnit(state, "allied", "2", 100),
    spawnGroundUnit(state, "allied", "3", 100),
    spawnGroundUnit(state, "allied", "4", 100),
    spawnGroundUnit(state, "allied", "6", 100)
  ];
  // Landed allied paratrooper at x=100 (with neutral bunker_2 at 0 and bunker_1 at -1800 behind it!)
  state.paratroopers.push({
    id: "para_test_1",
    team: "allied",
    kind: "infantry",
    x: 100,
    y: 0,
    vx: 0,
    vy: 0,
    dir: 1,
    phase: "march",
    collapseTimer: 0,
    walkPhase: 0,
    hp: 40,
    maxHp: 40,
    fireCooldown: 0
  });

  const prevX = new Map(alliedUnits.map((u) => [u.id, u.x]));
  let prevParaX = 100;

  for (let t = 0; t < 180; t++) {
    stepSimulation(state, {});
    for (const u of alliedUnits) {
      if (u.hp <= 0 || !state.units.includes(u)) continue;
      assert.ok(u.x >= prevX.get(u.id) - 1e-9, `${u.kind} never moves backwards`);
      assert.ok(u.vx >= 0, `${u.kind} velocity is never negative`);
      assert.equal(u.dir, 1, `${u.kind} always faces toward enemy base`);
      prevX.set(u.id, u.x);
    }
    const para = state.paratroopers.find((p) => p.id === "para_test_1");
    if (para) {
      assert.ok(para.x >= prevParaX - 1e-9, "Marching paratrooper never retreats toward behind bunker");
      assert.equal(para.dir, 1);
      prevParaX = para.x;
    }
  }
  assert.ok(alliedUnits.every((u) => u.x > 150), "All allied non-ambulance units advance forward toward enemy HQ");

  // Ambulance CAN move in both directions (west to pick up civilian, east/west to return to HQ)
  const ambState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const amb = spawnGroundUnit(ambState, "allied", "5", -1000);
  spawnCivilian(ambState, -1200);
  for (let t = 0; t < 90; t++) stepSimulation(ambState, {});
  assert.ok(amb.x < -1050, "Ambulance is permitted to drive backwards (-X) to rescue stranded civilians");
});

test("Ambulances pass obstacles without AI targeting, take friendly/enemy fire and crossfire, and incur civilian penalty when destroyed", () => {
  // 1. Obstacle-free movement & non-targeting by enemy tanks, bunkers, infantry, and AI bots
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const bx = state.bunkers[2].x;
  state.bunkers[2].owner = "enemy";
  state.bunkers[2].hp = 1000;
  spawnGroundUnit(state, "enemy", "3", bx - 120);
  spawnGroundUnit(state, "enemy", "1", bx - 60);
  const amb = spawnGroundUnit(state, "allied", "5", bx - 240);
  spawnCivilian(state, bx + 350);

  let maxAmbX = amb.x;
  for (let t = 0; t < 300; t++) {
    stepSimulation(state, {});
    maxAmbX = Math.max(maxAmbX, amb.x);
  }
  assert.ok(maxAmbX > bx + 100, "Ambulance drives right past enemy tank, enemy infantry, and enemy bunker without stopping");
  assert.equal(amb.hp, amb.maxHp, "Enemy tanks, infantry, and bunkers do not deliberately target or damage lone ambulance");

  // AI bot aircraft does not deliberately target or fire at lone enemy ambulance
  const botHeli = addPlayer(state, "bot1", "enemy", "heli", { isBot: true });
  botHeli.x = bx + 150;
  botHeli.y = 125;
  botHeli.dir = -1;
  const botState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  spawnGroundUnit(botState, "allied", "5", 0);
  const botInput = computeBotPilotInput(botState, botHeli);
  assert.equal(botInput.firePrimary, false);
  assert.equal(botInput.fireSecondary, false);

  // 2. Direct enemy & friendly aircraft fire damages and destroys ambulances with civilian penalty
  const ffState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  ffState.teamFunds.allied = 600;
  ffState.teamFunds.enemy = 600;
  const friendlyAmb = spawnGroundUnit(ffState, "allied", "5", 0);
  friendlyAmb.passengers = ["civilian", "civilian"]; // 2 rescued civilians onboard -> $100 * 3 = $300 penalty
  const enemyHeli = addPlayer(ffState, "e1", "enemy", "heli");
  enemyHeli.x = 120;
  enemyHeli.y = 16;
  enemyHeli.dir = -1;
  enemyHeli.vx = 0;

  for (let t = 0; t < 15; t++) {
    friendlyAmb.x = 0;
    enemyHeli.x = 120;
    enemyHeli.y = 16;
    stepSimulation(ffState, { e1: { firePrimary: true } });
  }
  assert.ok(friendlyAmb.hp < friendlyAmb.maxHp, "Enemy gunfire directly hits and damages ambulance");

  // Finish off with a friendly heli missile -> friendly fire destroys own ambulance and incurs passenger-scaled penalty
  const alliedHeli = addPlayer(ffState, "p1", "allied", "heli");
  alliedHeli.x = -260;
  alliedHeli.y = 45;
  alliedHeli.dir = 1;
  alliedHeli.vx = 0;
  stepSimulation(ffState, { p1: { fireSecondary: true } });
  for (let t = 0; t < 35; t++) {
    if (friendlyAmb.hp > 0) friendlyAmb.x = 0;
    alliedHeli.y = 45;
    stepSimulation(ffState, { p1: {}, e1: {} });
  }
  assert.equal(friendlyAmb.hp, 0, "Friendly aircraft weapon directly destroys friendly ambulance");
  assert.equal(
    ffState.teamFunds.allied,
    600 - CIVILIAN_KILL_PENALTY * 3,
    "Destroying an ambulance with 2 onboard civilians deducts $300 civilian penalty from attacker's team"
  );

  // Destroying an empty ambulance also incurs base $100 civilian penalty
  const emptyState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  emptyState.teamFunds.enemy = 500;
  const targetAmb = spawnGroundUnit(emptyState, "allied", "5", 0);
  targetAmb.hp = 30;
  const enemyBomber = addPlayer(emptyState, "e1", "enemy", "heli");
  enemyBomber.x = 260;
  enemyBomber.y = 45;
  enemyBomber.dir = -1;
  enemyBomber.vx = 0;
  stepSimulation(emptyState, { e1: { fireSecondary: true } });
  let penaltyEv = null;
  for (let t = 0; t < 35; t++) {
    if (targetAmb.hp > 0) targetAmb.x = 0;
    enemyBomber.y = 45;
    stepSimulation(emptyState, { e1: {} });
    penaltyEv = penaltyEv || emptyState.events.find((e) => e.type === "civilian_killed" && e.cause === "ambulance_destroyed");
  }
  assert.ok(penaltyEv, "Destroying empty ambulance emits civilian_killed event with ambulance_destroyed cause");
  assert.equal(penaltyEv.penalty, CIVILIAN_KILL_PENALTY);
  assert.equal(emptyState.teamFunds.enemy, 500 - CIVILIAN_KILL_PENALTY, "Empty ambulance destruction deducts $100 civilian penalty");

  // 3. Tank duel crossfire: ambulance inside enemy tank's hitbox gets 50% shared damage; outside takes 0; lethal crossfire incurs penalty
  const duelState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  duelState.teamFunds.allied = 500;
  spawnGroundUnit(duelState, "allied", "3", -150);
  const rivalTank = spawnGroundUnit(duelState, "enemy", "3", 150);
  const ambInside = spawnGroundUnit(duelState, "allied", "5", 165); // within 52m hitbox of rivalTank at 150
  ambInside.hp = Math.round(UNIT_CONFIG.mbt.damage * 0.5); // lethal in 1 crossfire hit
  const ambOutside = spawnGroundUnit(duelState, "allied", "5", 300); // outside hitbox

  let sawCrossfire = false;
  let sawCrossfirePenalty = false;
  for (let t = 0; t < 80; t++) {
    if (ambInside.hp > 0) ambInside.x = rivalTank.x + 15; // keep inside enemy tank hitbox during duel
    ambOutside.x = rivalTank.x + 150;
    stepSimulation(duelState, {});
    if (duelState.events.some((e) => e.type === "ambulance_crossfire" && e.unitId === ambInside.id)) {
      sawCrossfire = true;
    }
    if (duelState.events.some((e) => e.type === "civilian_killed" && e.cause === "ambulance_destroyed" && e.unitId === ambInside.id)) {
      sawCrossfirePenalty = true;
      break;
    }
  }
  assert.equal(sawCrossfire, true, "Ambulance inside tank hitbox receives crossfire damage event");
  assert.equal(ambInside.hp, 0, "Ambulance inside tank hitbox takes lethal 50% shared crossfire damage");
  assert.equal(sawCrossfirePenalty, true, "Lethal crossfire ambulance destruction emits civilian penalty event");
  assert.equal(duelState.teamFunds.allied, 500 - CIVILIAN_KILL_PENALTY, "Lethal crossfire deducts civilian penalty from shooting team");
  assert.equal(ambOutside.hp, ambOutside.maxHp, "Ambulance outside tank hitbox takes zero crossfire damage");
});

test("Ground units stop to shoot enemy troops/bunkers and AA flak trucks deal infantry damage to ground targets", () => {
  // 1. Infantry vs infantry encounter -> stop & shoot each other, survivor resumes
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const infA = spawnGroundUnit(state, "allied", "1", -160);
  const infE = spawnGroundUnit(state, "enemy", "1", 160);
  infE.hp = 18; // allied infantry wins in 2 hits

  let stoppedDuringFight = false;
  for (let t = 0; t < 180; t++) {
    stepSimulation(state, {});
    if (infA.hp > 0 && infE.hp > 0 && infA.vx === 0 && infE.vx === 0 && Math.abs(infE.x - infA.x) <= UNIT_CONFIG.infantry.range) {
      stoppedDuringFight = true;
    }
  }
  assert.equal(stoppedDuringFight, true, "Opposing infantry stop and shoot each other upon encountering");
  assert.equal(infE.hp, 0, "Enemy infantry destroyed in firefight");
  assert.ok(infA.hp > 0 && infA.vx > 0, "Surviving infantry resumes forward progression");

  // 2. AA Flak Truck engaging ground target deals exact infantry damage with light guns
  const aaState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const aa = spawnGroundUnit(aaState, "allied", "2", 0);
  aaState.bunkers[2].owner = "neutral";
  const enemyTargetTank = spawnGroundUnit(aaState, "enemy", "3", 160);
  const hpBefore = enemyTargetTank.hp;

  stepSimulation(aaState, {});
  const aaBullet = aaState.projectiles.find((p) => p.ownerId === aa.id && p.kind === "bullet");
  assert.ok(aaBullet, "AA truck fires light gun bullet at ground enemy");
  assert.equal(aaBullet.damage, UNIT_CONFIG.infantry.damage, "AA truck ground light gun deals exact infantry damage (9)");
  assert.equal(aa.fireCooldown, UNIT_CONFIG.infantry.fireCooldownTicks, "AA truck uses infantry fire cooldown on ground guns");

  for (let t = 0; t < 25; t++) stepSimulation(aaState, {});
  assert.equal(enemyTargetTank.hp, hpBefore - UNIT_CONFIG.infantry.damage, "AA light gun inflicts exact infantry damage on impact");
});

test("Damaged ground units move slower, fire slower, and damaged AA fires only slow SAMs until repaired", () => {
  // 1. Damaged MBT moves slower and fires slower than healthy MBT
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const healthyMbt = spawnGroundUnit(state, "allied", "3", -3000);
  const damagedMbt = spawnGroundUnit(state, "allied", "3", -3000);
  damagedMbt.hp = Math.round(damagedMbt.maxHp * 0.2); // 20% HP

  assert.ok(getGroundUnitSpeedMultiplier(damagedMbt) < 1);
  assert.ok(getGroundUnitFireCooldown(UNIT_CONFIG.mbt.fireCooldownTicks, damagedMbt) > UNIT_CONFIG.mbt.fireCooldownTicks);

  for (let t = 0; t < 60; t++) stepSimulation(state, {});
  const healthyDist = healthyMbt.x - -3000;
  const damagedDist = damagedMbt.x - -3000;
  assert.ok(damagedDist > 0 && damagedDist < healthyDist * 0.75, "Damaged MBT advances noticeably slower than healthy MBT");

  // Fire rate comparison against enemy bunkers
  const fireState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  fireState.bunkers[1].owner = "enemy";
  fireState.bunkers[1].hp = 5000;
  const hTank = spawnGroundUnit(fireState, "allied", "3", fireState.bunkers[1].x - 250);
  const dTank = spawnGroundUnit(fireState, "allied", "3", fireState.bunkers[1].x - 250);
  dTank.hp = Math.round(dTank.maxHp * 0.25);
  stepSimulation(fireState, {});
  assert.ok(dTank.fireCooldown > hTank.fireCooldown, "Damaged MBT has longer fire cooldown (slower rate of fire)");

  // 2. Damaged AA Flak Truck fires ONLY slow SAMs even vs fast P-47, and restores fast SAMs when repaired by Supply Truck
  const aaState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const fastJet = addPlayer(aaState, "p1", "allied", "p47");
  fastJet.x = -550;
  fastJet.y = 300;
  fastJet.speed = 520;
  fastJet.vx = 520;

  const damagedAa = spawnGroundUnit(aaState, "enemy", "2", 0);
  damagedAa.hp = 60; // damaged (< 140 maxHp)

  stepSimulation(aaState, { p1: { right: true } });
  const slowSam = aaState.projectiles.find((p) => p.kind === "sam_missile");
  assert.ok(slowSam, "Damaged AA still launches SAM within visual range");
  assert.equal(slowSam.samProfile, "slow", "Damaged AA fires ONLY slow SAM missiles even at fast P-47");
  assert.equal(slowSam.speed, UNIT_CONFIG.aa_truck.samSpeeds.slow);
  assert.ok(damagedAa.samCooldown > UNIT_CONFIG.aa_truck.samCooldownTicks, "Damaged AA reloads SAMs more slowly");

  // Repair AA back to full HP with Supply Truck aura -> fast SAM capability returns
  const supply = spawnGroundUnit(aaState, "enemy", "6", 50);
  assert.ok(supply);
  for (let t = 0; t < 240; t++) {
    fastJet.x = -550;
    fastJet.y = 300;
    fastJet.vx = 520;
    fastJet.speed = 520;
    damagedAa.x = 0;
    stepSimulation(aaState, { p1: { right: true } });
    if (damagedAa.hp >= damagedAa.maxHp) break;
  }
  assert.equal(damagedAa.hp, damagedAa.maxHp, "Supply truck heals damaged AA back to full HP");
  aaState.projectiles = [];
  damagedAa.samCooldown = 0;
  fastJet.x = -550;
  fastJet.y = 300;
  fastJet.vx = 520;
  fastJet.speed = 520;
  stepSimulation(aaState, { p1: { right: true } });
  const restoredSam = aaState.projectiles.find((p) => p.kind === "sam_missile");
  assert.ok(restoredSam, "Repaired AA fires SAM");
  assert.equal(restoredSam.samProfile, "fast", "Repaired AA regains fast SAM capability against fast targets");
});

test("Aircraft take zero friendly fire from friendly aircraft or ground troops and projectiles pass straight through", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const alliedShooter = addPlayer(state, "p1", "allied", "heli");
  alliedShooter.x = 0;
  alliedShooter.y = 200;
  alliedShooter.dir = 1;

  const alliedWingman = addPlayer(state, "p2", "allied", "p47");
  alliedWingman.x = 120;
  alliedWingman.y = 190;
  alliedWingman.vx = 0;
  alliedWingman.speed = 0;
  alliedWingman.dir = 1;

  const enemyTarget = addPlayer(state, "e1", "enemy", "heli");
  enemyTarget.x = 300;
  enemyTarget.y = 190;
  enemyTarget.vx = 0;
  enemyTarget.dir = -1;

  const wingmanStartHp = alliedWingman.hp;
  const enemyStartHp = enemyTarget.hp;

  // 1. Allied primary gun bullet & heli_missile pass straight through friendly wingman to hit enemy behind
  stepSimulation(state, { p1: { firePrimary: true, fireSecondary: true } });
  for (let t = 0; t < 40; t++) {
    alliedWingman.x = 120;
    alliedWingman.y = 190;
    alliedWingman.vx = 0;
    enemyTarget.x = 300;
    enemyTarget.y = 190;
    enemyTarget.vx = 0;
    stepSimulation(state, { p1: {}, p2: {}, e1: {} });
  }
  assert.equal(alliedWingman.hp, wingmanStartHp, "Friendly bullets and missiles pass straight through friendly aircraft");
  assert.ok(enemyTarget.hp < enemyStartHp, "Projectiles continue past friendly aircraft and strike enemy behind");

  // 2. Friendly ground projectiles (tank_shell & sam_missile) also pass through friendly aircraft without damage
  state.projectiles.push(
    {
      id: "ff_tank_shell",
      kind: "tank_shell",
      team: "allied",
      x: 100,
      y: 212,
      vx: 680,
      vy: 0,
      damage: 65,
      lifeTicks: 60
    },
    {
      id: "ff_sam",
      kind: "sam_missile",
      guided: false,
      samProfile: "fast",
      team: "allied",
      x: 100,
      y: 212,
      vx: 760,
      vy: 0,
      speed: 760,
      damage: 65,
      lifeTicks: 60
    }
  );
  for (let t = 0; t < 5; t++) {
    alliedWingman.x = 120;
    alliedWingman.y = 190;
    stepSimulation(state, { p1: {}, p2: {}, e1: {} });
  }
  assert.equal(alliedWingman.hp, wingmanStartHp, "Friendly tank shells and SAMs pass straight through friendly aircraft");
  assert.ok(state.projectiles.some((p) => p.id === "ff_tank_shell" && p.x > 130), "Friendly tank shell stays alive after passing through friendly plane");
  assert.ok(state.projectiles.some((p) => p.id === "ff_sam" && p.x > 130), "Friendly SAM stays alive after passing through friendly plane");
});

test("Non-AA ground units have strictly horizontal line of fire and never shoot overhead or at angles, while AA trucks shoot angled SAMs", () => {
  // 1. Low-flying enemy helicopter directly inside horizontal line of fire -> tank, infantry, and howitzer advance and fire horizontally (vy === 0)
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const lowHeli = addPlayer(state, "p1", "allied", "heli");
  lowHeli.x = -220;
  lowHeli.y = 18;
  lowHeli.vx = 0;

  const enemyTank = spawnGroundUnit(state, "enemy", "3", -40);
  const enemyInf = spawnGroundUnit(state, "enemy", "1", -30);
  const enemyHowi = spawnGroundUnit(state, "enemy", "4", 120);
  const heliStartHp = lowHeli.hp;

  let sawTankShot = false;
  let sawInfShot = false;
  let sawHowiShot = false;
  for (let t = 0; t < 45; t++) {
    lowHeli.x = -220;
    lowHeli.y = 18;
    lowHeli.vx = 0;
    stepSimulation(state, { p1: {} });
    for (const pr of state.projectiles) {
      if (pr.kind !== "sam_missile") {
        assert.equal(pr.vy, 0, `${pr.kind} travels strictly horizontally (vy === 0)`);
      }
      if (pr.ownerId === enemyTank.id) sawTankShot = true;
      if (pr.ownerId === enemyInf.id) sawInfShot = true;
      if (pr.ownerId === enemyHowi.id) sawHowiShot = true;
    }
    assert.ok(enemyTank.vx < 0, "Enemy tank continues marching toward enemy HQ without halting for low aircraft");
    assert.ok(enemyInf.vx < 0, "Enemy infantry continues marching without halting for low aircraft");
    assert.ok(enemyHowi.vx < 0, "Enemy howitzer continues marching without halting for low aircraft");
  }
  assert.ok(sawTankShot && sawInfShot && sawHowiShot, "Tank, infantry, and howitzer all open fire on aircraft inside their horizontal line of fire");
  assert.ok(lowHeli.hp < heliStartHp, "Horizontal fire from marching ground units hits low-flying aircraft");

  // 2. Aircraft at an upward angle or directly overhead -> tank, infantry, howitzer, and bunkers do NOT fire
  const angledState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const angledHeli = addPlayer(angledState, "p1", "allied", "heli");
  angledHeli.x = -220;
  angledHeli.y = 75; // above horizontal swath (targetCenterY = 97 > originY + 32 = 60), within old maxAlt=115
  spawnGroundUnit(angledState, "enemy", "3", -40);
  spawnGroundUnit(angledState, "enemy", "1", -30);
  spawnGroundUnit(angledState, "enemy", "4", 80);

  for (let t = 0; t < 20; t++) {
    angledHeli.x = -220;
    angledHeli.y = 75;
    stepSimulation(angledState, { p1: {} });
  }
  assert.equal(angledState.projectiles.length, 0, "Non-AA ground troops do not fire upward at an angle");

  // Directly overhead (dxForward < 10) even at low altitude -> must NOT fire overhead
  const overheadState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const overHeli = addPlayer(overheadState, "p1", "allied", "heli");
  overHeli.x = -40;
  overHeli.y = 25;
  const oTank = spawnGroundUnit(overheadState, "enemy", "3", -40);
  const oInf = spawnGroundUnit(overheadState, "enemy", "1", -40);
  stepSimulation(overheadState, { p1: {} });
  assert.equal(overheadState.projectiles.length, 0, "Ground troops do not fire overhead when aircraft is directly above them");
  assert.ok(oTank.x < -40 && oInf.x < -40);

  // 3. AA Flak Truck CAN fire SAM missiles upward at angles toward overhead/angled aircraft
  const aaState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const highHeli = addPlayer(aaState, "p1", "allied", "heli");
  highHeli.x = -120;
  highHeli.y = 280;
  spawnGroundUnit(aaState, "enemy", "2", 0);
  stepSimulation(aaState, { p1: {} });
  const sam = aaState.projectiles.find((p) => p.kind === "sam_missile");
  assert.ok(sam, "AA Flak Truck still engages elevated aircraft with SAM");
  assert.ok(sam.vy > 0, "AA Flak Truck SAM fires upward at an intercept angle");

  // 4. Howitzer shells vs ground targets also travel strictly horizontally (vy === 0)
  const groundState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const howi = spawnGroundUnit(groundState, "allied", "4", 0);
  spawnGroundUnit(groundState, "enemy", "3", 450);
  stepSimulation(groundState, {});
  const shell = groundState.projectiles.find((p) => p.ownerId === howi.id && p.kind === "howitzer_shell");
  assert.ok(shell, "Howitzer fires shell at ground enemy");
  assert.equal(shell.vy, 0, "Howitzer shell fires along strictly horizontal trajectory");
  const startY = shell.y;
  stepSimulation(groundState, {});
  assert.equal(shell.y, startY, "Howitzer shell maintains constant altitude along straight line of fire");
});

test("Helicopter picks up approaching infantry via Down or E and supports unlimited drop/parachute/re-pickup cycles", () => {
  // 1. Holding ArrowDown while landed picks up approaching friendly infantry upon contact
  const downState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const heli = addPlayer(downState, "p1", "allied", "heli");
  heli.passengers = [];
  heli.x = 400;
  heli.y = 0;
  const inf1 = spawnGroundUnit(downState, "allied", "1", 320);

  for (let t = 0; t < 90; t++) {
    stepSimulation(downState, { p1: { down: true } });
    assert.equal(heli.alive, true, "Holding ArrowDown on ground never crashes helicopter");
    if (heli.passengers.length === 1) break;
  }
  assert.equal(heli.passengers.length, 1, "Holding ArrowDown boards approaching infantry upon contact");
  assert.equal(downState.units.includes(inf1), false, "Boarded infantry is removed from ground units");

  // 2. Pressing E while approaching does not accidentally drop carried troop, and holding E boards upon contact
  const eState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const eHeli = addPlayer(eState, "p1", "allied", "heli");
  eHeli.passengers = ["infantry"];
  eHeli.x = 400;
  eHeli.y = 0;
  spawnGroundUnit(eState, "allied", "1", 290); // 110m behind, approaching

  assert.equal(handlePlayerUtility(eState, "p1"), false, "Pressing E while friendly infantry is approaching waits instead of dropping carried infantry");
  assert.equal(eHeli.passengers.length, 1);

  for (let t = 0; t < 90; t++) {
    stepSimulation(eState, { p1: { utility: true } });
    if (eHeli.passengers.length === 2) break;
  }
  assert.equal(eHeli.passengers.length, 2, "Holding E boards approaching infantry upon contact");

  // 3. Unlimited drop-off / parachute / re-pickup cycles (5 consecutive cycles)
  const loopState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const shuttle = addPlayer(loopState, "p1", "allied", "heli");
  shuttle.passengers = ["infantry"];
  shuttle.x = 300;
  shuttle.y = 0;

  for (let cycle = 0; cycle < 5; cycle++) {
    // Alternate ground drop-off and airborne parachute drop-off
    if (cycle % 2 === 0) {
      shuttle.y = 0;
      shuttle.vx = 0;
      assert.equal(handlePlayerUtility(loopState, "p1"), true, `Cycle ${cycle}: drops infantry on ground`);
      assert.equal(shuttle.passengers.length, 0);
      // Let grace period pass and infantry walk ahead, then fly ahead & hold Down to pick back up
      for (let t = 0; t < 70; t++) stepSimulation(loopState, { p1: {} });
      const dropped = loopState.units.find((u) => u.kind === "infantry");
      assert.ok(dropped, "Dropped ground infantry exists");
      shuttle.x = dropped.x + 20;
      shuttle.y = 0;
      stepSimulation(loopState, { p1: { down: true } });
    } else {
      shuttle.y = 90;
      shuttle.vx = 0;
      assert.equal(handlePlayerUtility(loopState, "p1"), true, `Cycle ${cycle}: drops paratrooper from air`);
      assert.equal(shuttle.passengers.length, 0);
      for (let t = 0; t < 150; t++) stepSimulation(loopState, { p1: {} });
      const landedPara = loopState.paratroopers.find((p) => p.team === "allied" && p.phase === "march");
      assert.ok(landedPara, "Paratrooper landed and entered march phase");
      shuttle.x = landedPara.x + 15;
      shuttle.y = 0;
      stepSimulation(loopState, { p1: { utility: true } });
    }
    assert.equal(shuttle.passengers.length, 1, `Cycle ${cycle}: successfully picks dropped/parachuted infantry back up`);
  }
});

test("Renderer hides ground troop health bars, keeps aircraft health bars, and draws dumb bombs using v2_missile sprite without smoke trail", () => {
  const fillRectCalls = [];
  const drawImageCalls = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    globalAlpha: 1,
    setTransform() {},
    createLinearGradient() { return { addColorStop() {} }; },
    fillRect(x, y, w, h) { fillRectCalls.push({ x, y, w, h, fillStyle: this.fillStyle }); },
    strokeRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    ellipse() {},
    arc() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    setLineDash() {},
    fillText() {},
    drawImage(img, x, y, w, h) { drawImageCalls.push({ imgName: img.name, x, y, w, h }); }
  };

  const renderer = new SpriteBattlefieldRenderer({
    width: 1280,
    height: 720,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ width: 1280, height: 720 })
  });
  for (const name of ["v2_missile", "main_battle_tank", "infantry", "inf_run_1", "heli_fly_1", "b52_bomber", "bunker", "base_hq", "v2_silo"]) {
    renderer.sprites.set(name, { name, naturalWidth: 64, naturalHeight: 32 });
    renderer.enemyTinted.set(name, { name: `${name}_enemy`, naturalWidth: 64, naturalHeight: 32 });
  }

  const state = createInitialState({ includePracticeTargets: true, includeCivilians: false });
  state.tick = 1; // avoid periodic tick%4 random vehicle damage smoke during trail assertion
  const localP = addPlayer(state, "p1", "allied", "p47");
  localP.x = 0;
  localP.y = 300;
  const allyP = addPlayer(state, "p2", "allied", "heli");
  allyP.x = 120;
  allyP.y = 260;
  allyP.hp = 175;
  state.b52s.push({ id: "b52_1", team: "allied", x: 200, y: 400, vx: 340, dir: 1, hp: 450, maxHp: 900, alive: true });
  const tank = spawnGroundUnit(state, "allied", "3", 60);
  tank.hp = 325;
  state.targets[0].x = -80;
  state.targets[0].hp = 300;

  state.projectiles.push(
    { id: "b1", kind: "p47_bomb", team: "allied", x: 30, y: 200, vx: 380, vy: -80, fuelBurnedOut: true },
    { id: "b2", kind: "b52_bomb", team: "allied", x: 180, y: 240, vx: 120, vy: -90, fuelBurnedOut: true }
  );

  renderer.camX = 0;
  renderer.camY = 200;
  renderer.camZoom = 1;

  const hadWindow = "window" in globalThis;
  const prevWindow = globalThis.window;
  globalThis.window = { devicePixelRatio: 1 };
  try {
    renderer.render(state, "p1", 1 / 60);

    // Ground troop health bars (48px target bar, 46px vehicle bar, 24px infantry bar) must NOT be drawn
    assert.equal(fillRectCalls.some((c) => c.w === 48 && c.h === 5), false, "Practice target health bar is hidden");
    assert.equal(fillRectCalls.some((c) => (c.w === 46 || c.w === 24) && c.h === 4), false, "Ground unit health bar is hidden");

    // Aircraft health bars (44px non-local player bar, 80px B-52 bar) MUST remain visible
    assert.equal(fillRectCalls.some((c) => c.w === 44 && c.h === 4), true, "Non-local aircraft health bar remains visible");
    assert.equal(fillRectCalls.some((c) => c.w === 80 && c.h === 5), true, "B-52 aircraft health bar remains visible");

    // Dumb bombs use v2_missile sprite without adding smokeTrail
    const bombDraws = drawImageCalls.filter((c) => c.imgName === "v2_missile");
    assert.equal(bombDraws.length, 2, "Both dumb bombs draw v2_missile sprite");
    assert.equal(renderer.smokeTrail.length, 0, "Dumb bombs produce zero missile smoke/propulsion trail");

    // Powered heli_missile draws v2_missile sprite AND emits smokeTrail
    state.projectiles.push({ id: "m1", kind: "heli_missile", team: "allied", x: 40, y: 220, vx: 820, vy: 0, fuelBurnedOut: false });
    renderer.render(state, "p1", 1 / 60);
    assert.equal(renderer.smokeTrail.length, 1, "Powered heli_missile emits propulsion smoke trail");
  } finally {
    if (hadWindow) globalThis.window = prevWindow;
    else delete globalThis.window;
  }
});

test("Friendly aircraft damage their own ground units, paratroopers, and bunkers, while friendly ground fire does not hit friendly combat troops", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });

  // 1. Allied Helicopter cannon & missile hit allied tank, paratrooper, and allied bunker
  const shooter = addPlayer(state, "p1", "allied", "heli");
  const alliedTank = spawnGroundUnit(state, "allied", "3", 150);
  const tankStartHp = alliedTank.hp;

  shooter.x = -120;
  shooter.y = 45;
  shooter.dir = 1;
  shooter.vx = 0;
  stepSimulation(state, { p1: { firePrimary: true, fireSecondary: true } });
  for (let t = 0; t < 40; t++) {
    shooter.y = 45;
    stepSimulation(state, { p1: {} });
  }
  assert.ok(alliedTank.hp <= tankStartHp - AIRCRAFT_CONFIG.heli.missileDamage, "Friendly heli cannon & missile damage own ground tank");

  // Friendly airborne heli bullet hits friendly paratrooper
  const alliedPara = {
    id: "para_ff",
    team: "allied",
    kind: "infantry",
    x: 400,
    y: 220,
    vx: 0,
    vy: 0,
    dir: 1,
    phase: "descent",
    collapseTimer: 0,
    walkPhase: 0,
    hp: 40,
    maxHp: 40,
    fireCooldown: 0,
    pickupGraceTicks: 0
  };
  state.paratroopers.push(alliedPara);
  shooter.x = 300;
  shooter.y = 224;
  shooter.dir = 1;
  shooter.vx = 0;
  stepSimulation(state, { p1: { firePrimary: true } });
  for (let t = 0; t < 20; t++) {
    alliedPara.y = 232;
    stepSimulation(state, { p1: {} });
  }
  assert.ok(alliedPara.hp < 40, "Friendly aircraft gunfire damages own paratrooper");

  // Friendly P-47 dumb bomb damages own allied bunker
  state.bunkers[1].owner = "allied";
  state.bunkers[1].hp = 1000;
  const bomber = addPlayer(state, "p2", "allied", "p47");
  bomber.x = state.bunkers[1].x - 140;
  bomber.y = 140;
  bomber.dir = 1;
  bomber.speed = 230;
  bomber.vx = 230;
  stepSimulation(state, { p2: { right: true, fireSecondary: true } });
  for (let t = 0; t < 80; t++) stepSimulation(state, { p2: { right: true } });
  assert.ok(state.bunkers[1].hp < 1000, "Friendly P-47 dumb bomb damages own team's bunker");

  // Friendly B-52 carpet bomb damages own team's ground tank
  state.specialWeapons.allied.available = 1;
  const bombVictimTank = spawnGroundUnit(state, "allied", "3", 1200);
  const victimStartHp = bombVictimTank.hp;
  const b52 = launchSpecialWeapon(state, "p2", "b52", { targetX: 1200 });
  b52.x = 420; // start just before [450..1950] drop strip so sequential bombs hit across [724..2224]
  for (let t = 0; t < 260; t++) {
    bombVictimTank.x = 1200;
    stepSimulation(state, {});
  }
  assert.ok(bombVictimTank.hp < victimStartHp, "Friendly B-52 carpet bombs damage own team's ground units");

  // 2. Ground-to-ground friendly fire still passes safely through friendly combat units & bunkers
  const gState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const gBx = gState.bunkers[2].x;
  gState.bunkers[2].owner = "allied";
  gState.bunkers[2].hp = 1000;
  spawnGroundUnit(gState, "allied", "3", gBx - 250);
  const alliedInfScreen = spawnGroundUnit(gState, "allied", "1", gBx - 120);
  const enemyTarget = spawnGroundUnit(gState, "enemy", "6", gBx + 120); // unarmed supply truck doesn't fire back at bunker
  const enemyStart = enemyTarget.hp;

  for (let t = 0; t < 60; t++) {
    alliedInfScreen.x = gBx - 120; // keep between allied shooter and enemy target
    stepSimulation(gState, {});
  }
  assert.equal(alliedInfScreen.hp, alliedInfScreen.maxHp, "Friendly tank shells pass through friendly infantry without friendly fire");
  assert.equal(gState.bunkers[2].hp, 1000, "Friendly tank shells pass through friendly bunkers without friendly fire");
  assert.ok(enemyTarget.hp < enemyStart, "Friendly tank still hits enemy unit beyond friendly troops/bunker");
});

test("Ambulances deploy from Main Base HQ and return civilians strictly to Main Base HQ past friendly bunkers", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  addPlayer(state, "p1", "allied", "heli");
  state.teamFunds.allied = 500;

  // Give allied team ownership of ALL bunkers
  for (const b of state.bunkers) {
    b.owner = "allied";
    b.hp = 1000;
  }

  // 1. Requisitioning an ambulance spawns it at Main Base HQ, never at a forward bunker
  const amb = handlePlayerRequisition(state, "p1", "5");
  assert.ok(amb);
  assert.equal(amb.x, BASES.allied.hqX + 120, "Ambulance deploys strictly from allied Main Base HQ");

  // Place ambulance east of bunker 1 with a civilian further east
  amb.x = state.bunkers[1].x + 400;
  spawnCivilian(state, state.bunkers[1].x + 800);

  let passedBunker1 = false;
  let passedBunker0 = false;
  let rescuedAtHq = false;

  for (let t = 0; t < 6000; t++) {
    stepSimulation(state, { p1: {} });
    if (amb.passengers.length > 0) {
      if (amb.x <= state.bunkers[1].x) {
        passedBunker1 = true;
        assert.equal(
          state.events.some((e) => e.type === "civilians_rescued"),
          false,
          "Ambulance does NOT unload civilians at friendly Bunker 1 (-1800)"
        );
        assert.equal(amb.passengers.length, 1, "Civilian remains onboard passing Bunker 1");
      }
      if (amb.x <= state.bunkers[0].x) {
        passedBunker0 = true;
        assert.equal(
          state.events.some((e) => e.type === "civilians_rescued"),
          false,
          "Ambulance does NOT unload civilians at friendly Bunker 0 (-3600)"
        );
        assert.equal(amb.passengers.length, 1, "Civilian remains onboard passing Bunker 0");
      }
    }
    const rescueEv = state.events.find((e) => e.type === "civilians_rescued" && e.by === "ambulance");
    if (rescueEv) {
      rescuedAtHq = true;
      assert.ok(
        Math.abs(amb.x - BASES.allied.hqX) <= 145,
        "Ambulance only unloads civilians upon reaching Main Base HQ"
      );
      break;
    }
  }

  assert.equal(passedBunker1, true, "Ambulance drove past friendly Bunker 1 on return trip");
  assert.equal(passedBunker0, true, "Ambulance drove past friendly Bunker 0 on return trip");
  assert.equal(rescuedAtHq, true, "Ambulance unloaded civilians at Main Base HQ");

  // 2. Empty idle ambulance with no remaining civilians stages back to Main Base HQ instead of stopping at bunkers
  const idleAmb = spawnGroundUnit(state, "allied", "5", state.bunkers[1].x + 20);
  for (let t = 0; t < 20; t++) stepSimulation(state, { p1: {} });
  assert.ok(idleAmb.x < state.bunkers[1].x && idleAmb.vx < 0, "Idle ambulance returns west toward Main Base HQ instead of holding at bunker");
});

test("Special weapon bonus unlocks from 10 civilian rescues (20 with >1 heli), once per game, and is shared by teammates", () => {
  // 1. Single helicopter on team -> goal is 10 civilians
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const heli = addPlayer(state, "p1", "allied", "heli");
  const wingman = addPlayer(state, "p2", "allied", "p47");
  assert.equal(getCivilianSpecialGoal(state, "allied"), SPECIAL_WEAPON_CIV_GOAL_BASE);
  assert.equal(state.specialWeapons.allied.available, 0);

  const runOffboard = (st) => {
    for (let t = 0; t < 300; t++) {
      stepSimulation(st, {});
      if ((st.offboardingCivilians || []).length === 0) break;
    }
  };

  // Rescue 6 civilians + 3 via ambulance = 9 -> still locked
  heli.passengers = ["civilian", "civilian", "civilian", "civilian", "civilian", "civilian"];
  heli.x = BASES.allied.padCenterX;
  heli.y = 0;
  runOffboard(state);
  assert.equal(state.stats.allied.civiliansRescued, 6);
  assert.equal(state.specialWeapons.allied.available, 0);

  const amb1 = spawnGroundUnit(state, "allied", "5", BASES.allied.hqX + 40);
  amb1.passengers = ["civilian", "civilian", "civilian"];
  amb1.returningToBase = true;
  runOffboard(state);
  assert.equal(state.stats.allied.civiliansRescued, 9);
  assert.equal(state.specialWeapons.allied.available, 0, "9 rescued civilians is one short of the 10-rescue unlock goal");

  // 10th rescued civilian unlocks 1 team special weapon
  const amb2 = spawnGroundUnit(state, "allied", "5", BASES.allied.hqX + 40);
  amb2.passengers = ["civilian"];
  amb2.returningToBase = true;
  let unlockedEv = false;
  for (let t = 0; t < 300; t++) {
    stepSimulation(state, {});
    if (state.events.some((e) => e.type === "special_weapon_unlocked" && e.team === "allied" && e.reason === "civilians")) {
      unlockedEv = true;
    }
    if ((state.offboardingCivilians || []).length === 0 && !state.units.includes(amb2)) break;
  }
  assert.equal(state.stats.allied.civiliansRescued, 10);
  assert.equal(state.specialWeapons.allied.available, 1);
  assert.equal(state.specialWeapons.allied.civilianEarned, true);
  assert.ok(unlockedEv, "10th rescued civilian emits special_weapon_unlocked event");

  // Teammate P-47 (who did not rescue civilians) chooses V2 ('x'), using up the shared special weapon so B-52 cannot also launch
  const v2 = launchSpecialWeapon(state, "p2", "x");
  assert.ok(v2, "Teammate can launch the team's unlocked special weapon (X -> V2)");
  assert.equal(wingman.controllingV2Id, v2.id);
  assert.equal(state.specialWeapons.allied.available, 0, "Choosing V2 consumes the earned special weapon");
  assert.equal(launchSpecialWeapon(state, "p1", "z"), false, "Cannot also launch B-52 after choosing V2");

  // Rescuing 10+ more civilians never grants civilian bonus a second time in the same match
  const amb3 = spawnGroundUnit(state, "allied", "5", BASES.allied.hqX + 40);
  amb3.passengers = Array(6).fill("civilian");
  amb3.returningToBase = true;
  runOffboard(state);
  const amb4 = spawnGroundUnit(state, "allied", "5", BASES.allied.hqX + 40);
  amb4.passengers = Array(5).fill("civilian");
  amb4.returningToBase = true;
  runOffboard(state);
  assert.equal(state.stats.allied.civiliansRescued, 21);
  assert.equal(state.specialWeapons.allied.available, 0, "Civilian rescue special weapon bonus is awarded only once per game");

  // 2. More than 1 helicopter on team -> civilian goal increases to 20
  const multiState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const h1 = addPlayer(multiState, "p1", "allied", "heli");
  addPlayer(multiState, "p2", "allied", "heli");
  assert.equal(getCivilianSpecialGoal(multiState, "allied"), SPECIAL_WEAPON_CIV_GOAL_MULTI_HELI);

  const mAmb1 = spawnGroundUnit(multiState, "allied", "5", BASES.allied.hqX + 40);
  mAmb1.passengers = Array(8).fill("civilian");
  mAmb1.returningToBase = true;
  runOffboard(multiState);
  const mAmb2 = spawnGroundUnit(multiState, "allied", "5", BASES.allied.hqX + 40);
  mAmb2.passengers = Array(2).fill("civilian");
  mAmb2.returningToBase = true;
  runOffboard(multiState);
  assert.equal(multiState.stats.allied.civiliansRescued, 10);
  assert.equal(multiState.specialWeapons.allied.available, 0, "With >1 heli on team, 10 rescues does NOT unlock yet");

  const mAmb3 = spawnGroundUnit(multiState, "allied", "5", BASES.allied.hqX + 40);
  mAmb3.passengers = Array(9).fill("civilian");
  mAmb3.returningToBase = true;
  runOffboard(multiState);
  assert.equal(multiState.specialWeapons.allied.available, 0, "19 rescues still locked when goal is 20");

  h1.passengers = ["civilian"];
  h1.x = BASES.allied.padCenterX;
  h1.y = 0;
  runOffboard(multiState);
  assert.equal(multiState.stats.allied.civiliansRescued, 20);
  assert.equal(multiState.specialWeapons.allied.available, 1, "20th rescued civilian unlocks special weapon with 2 helis on team");
});

test("Special weapon accuracy bonus unlocks on 100% single-raid enemy ground hits (no rearming/missing) and caps total bonuses at 2 per game", () => {
  // Helper: place bomber directly above stationary enemy tanks & drop all 12 dumb bombs without landing
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const p47 = addPlayer(state, "p1", "allied", "p47");

  for (let shot = 0; shot < AIRCRAFT_CONFIG.p47.maxSecondary; shot++) {
    const enemyTank = spawnGroundUnit(state, "enemy", "3", 200);
    enemyTank.hp = 145; // destroyed cleanly in 1 direct bomb hit
    enemyTank.vx = 0;
    p47.x = 145; // lead distance ~55m for y=60 ballistic drop onto enemyTank at 200
    p47.y = 60;
    p47.pitch = 0;
    p47.vx = 230;
    p47.vy = 0;
    p47.speed = 230;
    p47.secondaryCooldown = 0;
    stepSimulation(state, { p1: { fireSecondary: true } });
    // Let bomb fall and strike enemy tank before dropping next bomb
    for (let t = 0; t < 50; t++) {
      p47.y = 140;
      p47.speed = 250;
      p47.vx = 250;
      enemyTank.x = 200;
      stepSimulation(state, { p1: { right: true } });
      if (state.projectiles.length === 0) break;
    }
    if (shot < AIRCRAFT_CONFIG.p47.maxSecondary - 1) {
      assert.equal(state.specialWeapons.allied.available, 0, `Before bomb ${shot + 1}/${AIRCRAFT_CONFIG.p47.maxSecondary} completes raid, special weapon stays locked`);
    }
  }
  assert.equal(state.specialWeapons.allied.accuracyEarned, true, "12/12 P-47 bombs hitting enemy ground units in 1 raid unlocks accuracy bonus");
  assert.equal(state.specialWeapons.allied.available, 1);

  // Doing another 100% raid on same team NEVER grants accuracy bonus a second time; civilian bonus + accuracy bonus caps at 2 total
  const teammate = addPlayer(state, "p2", "allied", "heli");
  for (let shot = 0; shot < AIRCRAFT_CONFIG.heli.maxSecondary; shot++) {
    const t2 = spawnGroundUnit(state, "enemy", "3", 200);
    teammate.x = 120;
    teammate.y = 16;
    teammate.dir = 1;
    teammate.vx = 0;
    teammate.pitch = 0;
    teammate.secondaryCooldown = 0;
    stepSimulation(state, { p2: { fireSecondary: true } });
    for (let t = 0; t < 20; t++) {
      teammate.y = 16;
      t2.x = 200;
      stepSimulation(state, { p2: {} });
      if (state.projectiles.length === 0) break;
    }
  }
  assert.equal(state.specialWeapons.allied.earnedCount, 1, "Accuracy bonus is awarded at most once per game");

  // Combine with the 10-civilian rescue bonus -> max 2 special weapons earned in a single game
  const amb = spawnGroundUnit(state, "allied", "5", BASES.allied.hqX + 40);
  amb.passengers = Array(10).fill("civilian");
  amb.returningToBase = true;
  for (let t = 0; t < 300; t++) {
    stepSimulation(state, {});
    if ((state.offboardingCivilians || []).length === 0) break;
  }
  assert.equal(state.specialWeapons.allied.available, 2);
  assert.equal(state.specialWeapons.allied.earnedCount, 2, "Total special weapons earned per game caps at 2 (1 civilian + 1 accuracy)");

  // Helicopter 8/8 single-raid accuracy unlock & negative cases (missing 1, hitting bunker, landing to rearm mid-raid)
  const heliState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const heli = addPlayer(heliState, "h1", "allied", "heli");
  for (let shot = 0; shot < AIRCRAFT_CONFIG.heli.maxSecondary; shot++) {
    const tUnit = spawnGroundUnit(heliState, "enemy", "3", 200);
    tUnit.hp = 160; // destroyed in 1 direct missile hit
    tUnit.fireCooldown = 60; // hold fire during synthetic point-blank missile volley
    heli.x = 120;
    heli.y = 16;
    heli.dir = 1;
    heli.vx = 0;
    heli.pitch = 0;
    heli.secondaryCooldown = 0;
    stepSimulation(heliState, { h1: { fireSecondary: true } });
    for (let t = 0; t < 20; t++) {
      heli.y = 16;
      tUnit.x = 200;
      stepSimulation(heliState, { h1: {} });
      if (heliState.projectiles.length === 0) break;
    }
  }
  assert.equal(heliState.specialWeapons.allied.accuracyEarned, true, "8/8 heli missiles hitting enemy ground units unlocks accuracy bonus");

  // Negative case A: landing & rearming between shot 6 and shot 7 prevents single-raid unlock
  const rearmState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const rJet = addPlayer(rearmState, "p1", "allied", "p47");
  for (let shot = 0; shot < 6; shot++) {
    const et = spawnGroundUnit(rearmState, "enemy", "3", 200);
    et.hp = 145;
    rJet.x = 145; rJet.y = 60; rJet.pitch = 0; rJet.vx = 230; rJet.vy = 0; rJet.speed = 230; rJet.secondaryCooldown = 0;
    stepSimulation(rearmState, { p1: { fireSecondary: true } });
    for (let t = 0; t < 40; t++) {
      rJet.y = 140; rJet.speed = 250; et.x = 200;
      stepSimulation(rearmState, { p1: { right: true } });
      if (rearmState.projectiles.length === 0) break;
    }
  }
  // Land at base & rearm 1 bomb -> breaks raid streak!
  rJet.x = BASES.allied.stripCenterX;
  rJet.y = 0;
  rJet.vx = 0;
  rJet.speed = 0;
  for (let t = 0; t < 35; t++) stepSimulation(rearmState, { p1: {} });
  assert.equal(rJet.raidHits, 0, "Rearming at base resets current single-raid accuracy progress");
  for (let shot = 0; shot < 6; shot++) {
    const et = spawnGroundUnit(rearmState, "enemy", "3", 200);
    et.hp = 145;
    rJet.x = 145; rJet.y = 60; rJet.pitch = 0; rJet.vx = 230; rJet.vy = 0; rJet.speed = 230; rJet.secondaryCooldown = 0;
    stepSimulation(rearmState, { p1: { fireSecondary: true } });
    for (let t = 0; t < 40; t++) {
      rJet.y = 140; rJet.speed = 250; et.x = 200;
      stepSimulation(rearmState, { p1: { right: true } });
      if (rearmState.projectiles.length === 0) break;
    }
  }
  assert.equal(rearmState.specialWeapons.allied.accuracyEarned, false, "6 hits + rearm + 6 hits does NOT unlock single-raid bonus");

  // Negative case B: hitting an enemy bunker (not a ground unit) fails the 100% raid check
  const missState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const mHeli = addPlayer(missState, "p1", "allied", "heli");
  const missBunker = missState.bunkers[2];
  missBunker.owner = "enemy";
  missBunker.hp = 5000;
  // First shot hits enemy bunker instead of enemy ground unit
  mHeli.x = missBunker.x - 120; mHeli.y = 20; mHeli.dir = 1; mHeli.vx = 0; mHeli.pitch = 0;
  stepSimulation(missState, { p1: { fireSecondary: true } });
  for (let t = 0; t < 25; t++) { mHeli.y = 20; stepSimulation(missState, { p1: {} }); }
  for (let shot = 1; shot < AIRCRAFT_CONFIG.heli.maxSecondary; shot++) {
    const et = spawnGroundUnit(missState, "enemy", "3", missBunker.x + 400);
    et.hp = 160;
    et.fireCooldown = 60;
    mHeli.x = missBunker.x + 320; mHeli.y = 16; mHeli.dir = 1; mHeli.vx = 0; mHeli.secondaryCooldown = 0;
    stepSimulation(missState, { p1: { fireSecondary: true } });
    for (let t = 0; t < 20; t++) { mHeli.y = 16; et.x = missBunker.x + 400; stepSimulation(missState, { p1: {} }); }
  }
  assert.equal(missState.specialWeapons.allied.accuracyEarned, false, "Hitting bunker instead of ground unit fails 100% accuracy raid");
});

test("Ground Troops Lab config patching (updateGroundConfig), HP/range sync, and selective resets work cleanly", () => {
  try {
    const updated = updateGroundConfig({
      units: {
        infantry: { maxHp: 85, damage: 15, canCaptureBunker: false, bogusKey: 999 },
        aa_truck: { visualRange: 920, samSpeeds: { slow: 350, fast: 900 } },
        howitzer: { splashRadius: 95 }
      },
      behavior: {
        damageDegradationEnabled: false,
        ambulanceTargetable: true,
        rearHitMultiplier: 2.25,
        unknownRule: true
      },
      bunker: {
        maxHp: 1400,
        damage: 22
      }
    });

    assert.equal(updated.units.infantry.maxHp, 85);
    assert.equal(updated.units.infantry.hp, 85, "maxHp syncs hp");
    assert.equal(updated.units.infantry.damage, 15);
    assert.equal(updated.units.infantry.canCaptureBunker, false);
    assert.equal("bogusKey" in updated.units.infantry, false);

    assert.equal(updated.units.aa_truck.visualRange, 920);
    assert.equal(updated.units.aa_truck.samRange, 920, "visualRange syncs samRange");
    assert.equal(updated.units.aa_truck.samSpeeds.slow, 350);
    assert.equal(updated.units.aa_truck.samSpeeds.medium, DEFAULT_UNIT_CONFIG.aa_truck.samSpeeds.medium);
    assert.equal(updated.units.aa_truck.samSpeeds.fast, 900);

    assert.equal(updated.units.howitzer.splashRadius, 95);
    assert.equal(updated.behavior.damageDegradationEnabled, false);
    assert.equal(updated.behavior.ambulanceTargetable, true);
    assert.equal(updated.behavior.rearHitMultiplier, 2.25);
    assert.equal("unknownRule" in updated.behavior, false);
    assert.equal(updated.bunker.maxHp, 1400);
    assert.equal(updated.bunker.damage, 22);

    // resetUnit restores only that unit
    const afterUnitReset = updateGroundConfig({ resetUnit: "infantry" });
    assert.equal(afterUnitReset.units.infantry.maxHp, DEFAULT_UNIT_CONFIG.infantry.maxHp);
    assert.equal(afterUnitReset.units.infantry.canCaptureBunker, true);
    assert.equal(afterUnitReset.units.aa_truck.visualRange, 920, "resetUnit keeps other unit overrides intact");

    // Full reset restores everything
    const afterFullReset = updateGroundConfig({ reset: true });
    assert.equal(afterFullReset.units.aa_truck.visualRange, DEFAULT_UNIT_CONFIG.aa_truck.visualRange);
    assert.equal(afterFullReset.units.aa_truck.samSpeeds.fast, DEFAULT_UNIT_CONFIG.aa_truck.samSpeeds.fast);
    assert.equal(afterFullReset.units.howitzer.splashRadius, DEFAULT_UNIT_CONFIG.howitzer.splashRadius);
    assert.equal(afterFullReset.behavior.damageDegradationEnabled, DEFAULT_GROUND_BEHAVIOR_CONFIG.damageDegradationEnabled);
    assert.equal(afterFullReset.behavior.ambulanceTargetable, DEFAULT_GROUND_BEHAVIOR_CONFIG.ambulanceTargetable);
    assert.equal(afterFullReset.bunker.maxHp, DEFAULT_BUNKER_CONFIG.maxHp);
  } finally {
    updateGroundConfig({ reset: true });
  }
});

test("Ground Troops Lab tunable rules, compact arena bounds, and dummy flags control ground unit behavior", () => {
  try {
    // 1. Disabling infantry bunker capture keeps neutral bunker neutral
    updateGroundConfig({ units: { infantry: { canCaptureBunker: false } } });
    const capState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const inf = spawnGroundUnit(capState, "allied", "1", capState.bunkers[2].x - 10);
    for (let t = 0; t < 30; t++) stepSimulation(capState, {});
    assert.equal(capState.bunkers[2].owner, "neutral", "Infantry does not capture bunker when canCaptureBunker=false");
    assert.ok(inf.x > capState.bunkers[2].x, "Infantry marches past neutral bunker when capture is disabled");

    // 2. Disabling damageDegradationEnabled removes speed & cooldown penalties on damaged units
    updateGroundConfig({ behavior: { damageDegradationEnabled: false } });
    const degState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const damagedTank = spawnGroundUnit(degState, "allied", "mbt", 0);
    damagedTank.hp = 100;
    assert.equal(getGroundUnitSpeedMultiplier(damagedTank), 1);
    assert.equal(getGroundUnitFireCooldown(UNIT_CONFIG.mbt.fireCooldownTicks, damagedTank), UNIT_CONFIG.mbt.fireCooldownTicks);

    // 3. Enabling ambulanceTargetable lets enemy troops target and damage ambulances
    updateGroundConfig({ behavior: { ambulanceTargetable: true } });
    const ambTargetState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const amb = spawnGroundUnit(ambTargetState, "allied", "ambulance", -100);
    amb.holdPosition = true;
    const enemyInf = spawnGroundUnit(ambTargetState, "enemy", "infantry", 40);
    enemyInf.holdPosition = true;
    for (let t = 0; t < 40; t++) stepSimulation(ambTargetState, {});
    assert.ok(amb.hp < amb.maxHp, "Enemy unit targets and damages ambulance when ambulanceTargetable=true");

    // 4. Compact arena bounds & compact HQ position allow quick ambulance rescue & unit clamping
    updateGroundConfig({ reset: true });
    const compactState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    compactState.worldBounds = { minX: -1000, maxX: 1000 };
    compactState.bunkers = [];
    compactState.hqs.allied.x = -860;
    compactState.hqs.enemy.x = 860;

    const rescueAmb = spawnGroundUnit(compactState, "allied", "ambulance", -600);
    spawnCivilian(compactState, 0, 0);
    const runner = spawnGroundUnit(compactState, "allied", "aa_truck", 850);
    let rescued = false;
    for (let t = 0; t < 1600; t++) {
      stepSimulation(compactState, {});
      assert.ok(runner.x <= 1000 - 60 + 1e-6, "Units clamp inside compact arena maxX");
      if (compactState.events.some((e) => e.type === "civilians_rescued" && e.by === "ambulance")) {
        rescued = true;
        break;
      }
    }
    assert.equal(rescued, true, "Ambulance rescues midfield civilian and delivers to compact Allied HQ");
    assert.ok(rescueAmb.x <= -600, "Ambulance returned near compact Allied HQ");

    // 5. holdPosition and passiveDummy keep enemy dummy stationary and non-firing
    const dummyState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    dummyState.bunkers = [];
    const dummy = spawnGroundUnit(dummyState, "enemy", "mbt", 200);
    dummy.holdPosition = true;
    dummy.passiveDummy = true;
    const alliedScout = spawnGroundUnit(dummyState, "allied", "1", 0);
    alliedScout.holdPosition = true;
    for (let t = 0; t < 90; t++) stepSimulation(dummyState, {});
    assert.equal(dummy.x, 200, "holdPosition dummy remains stationary");
    assert.equal(alliedScout.hp, alliedScout.maxHp, "passiveDummy never fires at opposing units");
  } finally {
    updateGroundConfig({ reset: true });
  }
});

test("Heli Bot AI: aggressive frontline gunship strafes MBT/bunker, ignores deep bunker, and captures neutralized bunker", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const frontBunker = state.bunkers[2];
  frontBunker.owner = "enemy";
  frontBunker.passiveDummy = true;
  const deepBunker = state.bunkers[5];
  deepBunker.owner = "enemy";
  deepBunker.passiveDummy = true;

  const heli = addPlayer(state, "bot_allied_1", "allied", "heli", { isBot: true });
  heli.x = frontBunker.x - 900;
  heli.y = 110;
  heli.landedAtBase = false;

  const frontMbt = spawnGroundUnit(state, "enemy", "mbt", frontBunker.x - 200);

  let mbtDestroyed = false;
  let bunkerCaptured = false;
  for (let t = 0; t < 1300; t++) {
    stepSimulation(state, {});
    if (frontMbt.hp <= 0) mbtDestroyed = true;
    if (frontBunker.owner === "allied") bunkerCaptured = true;
    if (mbtDestroyed && bunkerCaptured) break;
  }

  assert.equal(mbtDestroyed, true, "Heli bot aligns pitch and destroys frontline MBT via gunship strafing");
  assert.equal(bunkerCaptured, true, "Heli bot breaks frontline bunker and drops paratrooper to capture it");
  assert.equal(deepBunker.hp, deepBunker.maxHp, "Deep rear bunker stays untouched while frontline targets exist");
});

test("Heli Bot AI: shifts to air combat within visual range, respects frontline leash, and only chases <=20% HP targets nearby", () => {
  // 1. Visual range focus shift away from ground MBT onto nearby enemy aircraft
  const s1 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const h1 = addPlayer(s1, "bot_allied_1", "allied", "heli", { isBot: true });
  h1.x = -400;
  h1.y = 120;
  h1.landedAtBase = false;
  h1.passengers = [];
  const frontMbt = spawnGroundUnit(s1, "enemy", "mbt", 0);
  frontMbt.holdPosition = true;
  frontMbt.passiveDummy = true;

  const enemyAir = addPlayer(s1, "enemy_p1", "enemy", "p47", { isBot: false });
  enemyAir.x = 300;
  enemyAir.y = 180;
  enemyAir.vx = -280;
  enemyAir.speed = 280;
  enemyAir.landedAtBase = false;

  let airShots = 0;
  for (let t = 0; t < 70; t++) {
    stepSimulation(s1, { enemy_p1: { left: true } });
    if (s1.events.some((e) => e.type === "primary_fired" && e.playerId === h1.id)) airShots += 1;
  }
  assert.equal(h1.botAi?.mode, "air_combat", "Heli shifts focus from ground MBT to airborne enemy within visual range");
  assert.ok(airShots > 0, "Heli fires on incoming enemy aircraft");

  // 2. Healthy enemy heli far behind frontline (x=1800 vs frontline=0) is NOT chased
  const s2 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const h2 = addPlayer(s2, "bot_allied_1", "allied", "heli", { isBot: true });
  h2.x = -200;
  h2.y = 120;
  h2.landedAtBase = false;
  h2.passengers = [];
  const fMbt2 = spawnGroundUnit(s2, "enemy", "mbt", 0);
  fMbt2.holdPosition = true;
  fMbt2.passiveDummy = true;

  const healthyEnemyHeli = addPlayer(s2, "enemy_h", "enemy", "heli", { isBot: false });
  healthyEnemyHeli.x = 1800;
  healthyEnemyHeli.y = 140;
  healthyEnemyHeli.landedAtBase = false;
  computeBotPilotInput(s2, h2);
  assert.notEqual(h2.botAi?.mode, "air_combat", "Does not chase healthy enemy aircraft far behind enemy frontline");

  // 3. <= 20% HP enemy heli close behind frontline IS pursued for the kill
  healthyEnemyHeli.hp = healthyEnemyHeli.maxHp * 0.15;
  healthyEnemyHeli.x = 1000;
  h2.x = 650;
  computeBotPilotInput(s2, h2);
  assert.equal(h2.botAi?.mode, "air_combat", "Pursues <=20% HP enemy aircraft when reasonably close behind frontline");

  // 4. <= 20% HP enemy too far behind (horizGap > maxGap) or near enemy HQ is NOT chased
  healthyEnemyHeli.x = 1600;
  h2.x = 650;
  computeBotPilotInput(s2, h2);
  assert.notEqual(h2.botAi?.mode, "air_combat", "Aborts <=20% HP pursuit when horizontal gap is too large");

  healthyEnemyHeli.x = 4600;
  h2.x = 4200;
  computeBotPilotInput(s2, h2);
  assert.notEqual(h2.botAi?.mode, "air_combat", "Never chases enemy aircraft into enemy HQ defenses");
});

test("Heli Bot AI: strategic RTB waits for full missile reload when safe, fights through aerial battle if empty, and retreats on low HP", () => {
  // 1. Out of missiles with no air threats -> returns to base, lands, reloads to maxSecondary, then lifts off
  const s1 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const h1 = addPlayer(s1, "bot_allied_1", "allied", "heli", { isBot: true });
  h1.x = BASES.allied.padCenterX + 350;
  h1.y = 95;
  h1.secondaryAmmo = 0;
  h1.landedAtBase = false;
  h1.passengers = [];

  let sawRtb = false;
  let sawFullReloadOnPad = false;
  let liftedOffAfterReload = false;
  for (let t = 0; t < 600; t++) {
    stepSimulation(s1, {});
    if (h1.botAi?.mode === "rtb") sawRtb = true;
    if (h1.landedAtBase && h1.secondaryAmmo === h1.maxSecondary) sawFullReloadOnPad = true;
    if (sawFullReloadOnPad && !h1.landedAtBase && h1.y > 10) {
      liftedOffAfterReload = true;
      break;
    }
  }
  assert.equal(sawRtb, true, "Heli enters RTB when missiles are depleted and airspace is safe");
  assert.equal(sawFullReloadOnPad, true, "Heli waits on base pad until secondary missiles finish reloading");
  assert.equal(liftedOffAfterReload, true, "Heli lifts off once fully rearmed");

  // 2. Out of missiles DURING an aerial battle -> stays fighting with primary cannon instead of fleeing
  const s2 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const h2 = addPlayer(s2, "bot_allied_1", "allied", "heli", { isBot: true });
  h2.x = -200;
  h2.y = 140;
  h2.secondaryAmmo = 0;
  h2.landedAtBase = false;
  h2.passengers = [];
  const enemyHeli = addPlayer(s2, "enemy_h", "enemy", "heli", { isBot: false });
  enemyHeli.x = 250;
  enemyHeli.y = 140;
  enemyHeli.landedAtBase = false;

  computeBotPilotInput(s2, h2);
  assert.equal(h2.botAi?.mode, "air_combat", "Does not turn tail for ammo reload in the middle of an aerial battle");

  // 3. Low HP (<= 35%) overrides combat and retreats to base even with enemy aircraft nearby
  h2.hp = h2.maxHp * 0.25;
  const rtbInp = computeBotPilotInput(s2, h2);
  assert.equal(h2.botAi?.mode, "rtb", "Retreats immediately when HP drops below 35% threshold");
  assert.equal(h2.botAi?.rtbReason, "hp");
  assert.equal(rtbInp.left, true, "Allied heli flies left toward home pad during low-HP retreat");
});

test("Heli Bot AI: detects incoming SAM threats, executes valid evasive patterns, and avoids ground impact", () => {
  // 1. Mid-altitude incoming SAM triggers evasion and misses
  const s1 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const h1 = addPlayer(s1, "bot_allied_1", "allied", "heli", { isBot: true });
  h1.x = -500;
  h1.y = 140;
  h1.vx = 180;
  h1.landedAtBase = false;
  h1.passengers = [];

  s1.projectiles.push({
    id: "proj_test_sam",
    kind: "sam_missile",
    guided: false,
    team: "enemy",
    x: -100,
    y: 40,
    vx: -520,
    vy: 190,
    speed: 554,
    damage: 65,
    lifeTicks: 150
  });

  let sawEvade = false;
  let pattern = "none";
  let minY = h1.y;
  for (let t = 0; t < 90; t++) {
    stepSimulation(s1, {});
    if (h1.botAi?.mode === "evade") {
      sawEvade = true;
      if (h1.botAi.evadePattern !== "none") pattern = h1.botAi.evadePattern;
    }
    if (h1.y < minY) minY = h1.y;
  }
  assert.equal(sawEvade, true, "Heli enters evade mode when threatened by incoming SAM");
  assert.ok(["drop", "climb", "break_turn"].includes(pattern), `Executed valid evade pattern (${pattern})`);
  assert.ok(minY >= 38, `Heli stays safely above ground during evasion (minY=${minY.toFixed(1)})`);
  assert.equal(h1.hp, h1.maxHp, "Evasive maneuver causes unguided SAM to miss");

  // 2. Low-altitude threat (y=70) never selects 'drop'
  const s2 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const h2 = addPlayer(s2, "bot_allied_1", "allied", "heli", { isBot: true });
  h2.x = -500;
  h2.y = 70;
  h2.vx = 140;
  h2.landedAtBase = false;
  h2.passengers = [];
  s2.projectiles.push({
    id: "proj_test_sam_low",
    kind: "sam_missile",
    guided: false,
    team: "enemy",
    x: -140,
    y: 34,
    vx: -480,
    vy: 80,
    speed: 486,
    damage: 65,
    lifeTicks: 150
  });
  computeBotPilotInput(s2, h2);
  assert.equal(h2.botAi?.mode, "evade");
  assert.notEqual(h2.botAi?.evadePattern, "drop", "Low-altitude heli climbs or break-turns instead of diving into ground");
});

test("Heli Bot AI: holds fire when civilian blocks line of fire and rescues safe civilians opportunistically", () => {
  // 1. Civilian directly between heli and enemy MBT -> holds fire until clear
  const s1 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const h1 = addPlayer(s1, "bot_allied_1", "allied", "heli", { isBot: true });
  h1.x = -650;
  h1.y = 95;
  h1.vx = 220;
  h1.pitch = -0.18;
  h1.landedAtBase = false;
  h1.passengers = [];

  const mbt = spawnGroundUnit(s1, "enemy", "mbt", -150);
  mbt.holdPosition = true;
  mbt.passiveDummy = true;
  spawnCivilian(s1, -180, -180);

  const inp = computeBotPilotInput(s1, h1);
  assert.equal(inp.firePrimary, false, "Holds primary fire when a civilian is in the line of fire");
  assert.equal(inp.fireSecondary, false, "Holds secondary missile when a civilian is in the line of fire");

  // 2. Opportunistic rescue of a safe nearby civilian when no urgent threat is present
  const s2 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const h2 = addPlayer(s2, "bot_allied_1", "allied", "heli", { isBot: true });
  h2.x = -1200;
  h2.y = 110;
  h2.landedAtBase = false;
  h2.passengers = [];
  spawnCivilian(s2, -800, -800);

  let boarded = false;
  for (let t = 0; t < 360; t++) {
    stepSimulation(s2, {});
    if (s2.events.some((e) => e.type === "civilian_boarded" && e.extractorId === h2.id)) {
      boarded = true;
      break;
    }
  }
  assert.equal(boarded, true, "Heli opportunistically descends to rescue safe nearby civilian");
});

test("Heli Bot AI: against oncoming P-47, avoids deer-in-headlights hover, executes offset pass-through, and turns onto tail", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const heli = addPlayer(state, "bot_allied_1", "allied", "heli", { isBot: true });
  heli.x = -500;
  heli.y = 160;
  heli.vx = 200;
  heli.landedAtBase = false;
  heli.passengers = [];

  const p47 = addPlayer(state, "enemy_p47", "enemy", "p47", { isBot: false });
  p47.x = 250;
  p47.y = 160;
  p47.vx = -380;
  p47.speed = 380;
  p47.dir = -1;
  p47.landedAtBase = false;

  const tactics = new Set();
  let maxMergeVx = 0;
  let maxVertOffset = 0;
  let passedEnemy = false;
  let turnedOntoTail = false;

  for (let t = 0; t < 180; t++) {
    stepSimulation(state, { enemy_p47: { left: true } });
    if (heli.botAi?.airTactic && heli.botAi.airTactic !== "none") {
      tactics.add(heli.botAi.airTactic);
    }
    if (heli.x < p47.x) {
      maxMergeVx = Math.max(maxMergeVx, Math.abs(heli.vx));
      maxVertOffset = Math.max(maxVertOffset, Math.abs(heli.y - p47.y));
    } else {
      passedEnemy = true;
      if (heli.dir === -1) turnedOntoTail = true;
    }
  }

  assert.ok(
    tactics.has("slash_pass") || tactics.has("under_cut"),
    `Expected pass-through tactic against oncoming P-47, saw [${[...tactics].join(",")}]`
  );
  assert.ok(maxMergeVx > 140, `Expected high-speed merge instead of hovering (maxMergeVx=${maxMergeVx.toFixed(1)})`);
  assert.ok(maxVertOffset >= 35, `Expected vertical offset off P-47 nose during merge (maxVertOffset=${maxVertOffset.toFixed(1)})`);
  assert.equal(passedEnemy, true, "Heli flew past oncoming P-47 instead of stopping in front of it");
  assert.equal(turnedOntoTail, true, "Heli reversed after pass-through to re-engage P-47 tail");
});

test("Heli Bot AI: heli-vs-heli engagement uses active maneuvering rather than static standoff hover", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const a = addPlayer(state, "bot_allied_1", "allied", "heli", { isBot: true });
  const e = addPlayer(state, "bot_enemy_1", "enemy", "heli", { isBot: true });
  a.x = -450;
  a.y = 150;
  a.vx = 220;
  a.landedAtBase = false;
  a.passengers = [];
  e.x = 450;
  e.y = 150;
  e.vx = -220;
  e.landedAtBase = false;
  e.passengers = [];

  const tactics = new Set();
  let minHorizDist = Infinity;
  let airCombatTicks = 0;
  let speedSum = 0;

  for (let t = 0; t < 240; t++) {
    stepSimulation(state, {});
    if (a.alive && e.alive) {
      minHorizDist = Math.min(minHorizDist, Math.abs(a.x - e.x));
    }
    if (a.alive && a.botAi?.mode === "air_combat") {
      airCombatTicks += 1;
      speedSum += Math.abs(a.vx);
      if (a.botAi.airTactic && a.botAi.airTactic !== "none") tactics.add(a.botAi.airTactic);
    }
  }

  const avgSpeed = speedSum / Math.max(1, airCombatTicks);
  assert.ok(tactics.size > 0, "Selected dynamic air-combat tactics");
  assert.ok(minHorizDist < 260, `Expected helis to close/cross dynamically instead of camping at arm's length (minHorizDist=${minHorizDist.toFixed(1)})`);
  assert.ok(avgSpeed > 90, `Expected active horizontal maneuvering in air_combat (avgSpeed=${avgSpeed.toFixed(1)})`);
});

test("Heli Bot AI: exhibits human-like reaction delay and tracking variance instead of instant elevation mirroring", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const bot = addPlayer(state, "bot_allied_1", "allied", "heli", { isBot: true });
  bot.x = -500;
  bot.y = 150;
  bot.landedAtBase = false;
  bot.passengers = [];

  const human = addPlayer(state, "enemy_human", "enemy", "heli", { isBot: false });
  human.x = 180;
  human.y = 150;
  human.hp = 5000;
  human.maxHp = 5000;
  human.landedAtBase = false;

  // Let perception stabilize on steady enemy
  for (let t = 0; t < 45; t++) {
    stepSimulation(state, { enemy_human: {} });
  }
  const trackedBefore = bot.botAi.trackedAirY;

  // Human snaps upward for 45 ticks
  let trackedAt5 = trackedBefore;
  for (let t = 0; t < 45; t++) {
    stepSimulation(state, { enemy_human: { up: true } });
    if (t === 4) trackedAt5 = bot.botAi.trackedAirY;
  }

  assert.ok(
    Math.abs(trackedAt5 - trackedBefore) < 12,
    `Expected delayed perception at 5 ticks after climb start (delta=${(trackedAt5 - trackedBefore).toFixed(1)})`
  );
  assert.ok(
    bot.botAi.trackedAirY - trackedBefore > 35,
    `Expected tracked elevation to catch up by tick 45 (delta=${(bot.botAi.trackedAirY - trackedBefore).toFixed(1)})`
  );
  assert.notEqual(bot.botAi.aimWanderY, 0, "Tracking variance (aimWanderY) is active");
});

test("Home bases are immune to aircraft weapons/bombs, ignored by bot aircraft, and heli bot fires looser air-to-air bursts", () => {
  // 1. Home base is immune to aircraft bullets, heli missiles, P-47 dumb bombs, and B-52 carpet bombs
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  for (const b of state.bunkers) b.owner = "allied";
  const hqX = state.hqs.enemy.x;
  const startHp = state.hqs.enemy.hp;

  const heli = addPlayer(state, "bot_allied_1", "allied", "heli", { isBot: true });
  heli.x = hqX - 350;
  heli.y = 50;
  heli.vx = 0;
  heli.pitch = 0;
  heli.landedAtBase = false;
  heli.passengers = [];

  // Bot aircraft should NOT target enemy HQ when no enemy ground units/bunkers exist
  const heliBotInp = computeBotPilotInput(state, heli);
  assert.notEqual(heli.botAi?.mode, "ground_attack", "Heli bot does not target enemy home base");
  assert.equal(heliBotInp.firePrimary, false);
  assert.equal(heliBotInp.fireSecondary, false);

  const p47Bot = addPlayer(state, "bot_allied_2", "allied", "p47", { isBot: true });
  p47Bot.x = hqX - 450;
  p47Bot.y = 220;
  p47Bot.vx = 380;
  p47Bot.speed = 380;
  p47Bot.dir = 1;
  p47Bot.landedAtBase = false;
  const p47BotInp = computeBotPilotInput(state, p47Bot);
  assert.equal(p47BotInp.firePrimary, false, "P-47 bot does not strafe enemy home base");
  assert.equal(p47BotInp.fireSecondary, false, "P-47 bot does not bomb enemy home base");

  // Force aircraft projectiles (bullet, heli_missile, p47_bomb, b52_bomb) directly onto Enemy HQ
  state.projectiles.push(
    { id: "p_air_b", kind: "bullet", fromAircraft: true, team: "allied", x: hqX, y: 40, vx: 800, vy: 0, damage: 50, lifeTicks: 20 },
    { id: "p_air_m", kind: "heli_missile", fromAircraft: true, team: "allied", x: hqX, y: 50, vx: 800, vy: 0, damage: 160, distanceTraveled: 0, maxFuelDistance: 4000, fuelBurnedOut: false, lifeTicks: 20 },
    { id: "p_air_pb", kind: "p47_bomb", fromAircraft: true, team: "allied", x: hqX, y: 20, vx: 0, vy: -120, damage: 145, fuelBurnedOut: true, lifeTicks: 20 },
    { id: "p_air_b52", kind: "b52_bomb", fromAircraft: true, team: "allied", x: hqX, y: 5, vx: 0, vy: -120, damage: 185, splashRadius: 95, fuelBurnedOut: true, lifeTicks: 20 }
  );
  for (let t = 0; t < 15; t++) stepSimulation(state, {});
  assert.equal(state.hqs.enemy.hp, startHp, "Aircraft bullets, missiles, and bombs deal zero damage to home base");

  // Ground unit (Howitzer splash + direct hit) DOES damage Enemy HQ
  state.teamFunds.enemy = 0;
  state.players = {};
  state.units = [];
  spawnGroundUnit(state, "allied", "howitzer", hqX - 250);
  for (let t = 0; t < 45; t++) stepSimulation(state, {});
  assert.ok(state.hqs.enemy.hp < startHp, "Ground units can still attack and damage the home base");

  // 2. Heli bot fires looser air-to-air primary bursts and secondary missiles without waiting for surgical alignment
  const airState = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const aHeli = addPlayer(airState, "bot_allied_1", "allied", "heli", { isBot: true });
  aHeli.x = -350;
  aHeli.y = 150;
  aHeli.vx = 0;
  aHeli.pitch = 0;
  aHeli.landedAtBase = false;
  aHeli.passengers = [];

  const eHeli = addPlayer(airState, "enemy_h", "enemy", "heli", { isBot: false });
  eHeli.x = 50;
  eHeli.y = 200; // 50px vertical separation (outside the old 28-36px exact hitbox tolerance)
  eHeli.vx = 0;
  eHeli.landedAtBase = false;

  let primaryShots = 0;
  let missileShots = 0;
  for (let t = 0; t < 45; t++) {
    stepSimulation(airState, { enemy_h: {} });
    for (const ev of airState.events) {
      if (ev.type === "primary_fired" && ev.playerId === aHeli.id) primaryShots += 1;
      if (ev.type === "secondary_fired" && ev.playerId === aHeli.id) missileShots += 1;
    }
  }
  assert.ok(primaryShots >= 2, `Expected spammy primary burst on offset air target (primaryShots=${primaryShots})`);
  assert.ok(missileShots >= 1, `Expected secondary missile fired on offset air target (missileShots=${missileShots})`);
});

test("P-47 Bot AI: dive-strafes and bombs frontline MBT/bunker, ignores deep bunker and enemy HQ, and holds bombs near civilians", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const frontBunker = state.bunkers[2];
  frontBunker.owner = "enemy";
  frontBunker.passiveDummy = true;
  const deepBunker = state.bunkers[5];
  deepBunker.owner = "enemy";
  deepBunker.passiveDummy = true;

  const p47 = addPlayer(state, "bot_allied_2", "allied", "p47", { isBot: true });
  p47.x = frontBunker.x - 1200;
  p47.y = 245;
  p47.vx = 380;
  p47.speed = 380;
  p47.dir = 1;
  p47.landedAtBase = false;

  const frontMbt = spawnGroundUnit(state, "enemy", "mbt", frontBunker.x);
  frontMbt.holdPosition = true;
  frontMbt.passiveDummy = true;
  const startHqHp = state.hqs.enemy.hp;

  let shots = 0;
  let bombs = 0;
  for (let t = 0; t < 500; t++) {
    stepSimulation(state, {});
    for (const ev of state.events) {
      if (ev.type === "primary_fired" && ev.playerId === p47.id) shots += 1;
      if (ev.type === "secondary_fired" && ev.playerId === p47.id) bombs += 1;
    }
  }

  assert.ok(shots > 0, `Expected P-47 dive-strafe primary bursts (shots=${shots})`);
  assert.ok(bombs > 0, `Expected P-47 ballistic dumb bomb releases (bombs=${bombs})`);
  assert.ok(frontMbt.hp < frontMbt.maxHp || frontBunker.hp < frontBunker.maxHp, "Frontline MBT/bunker took real damage from P-47 pass");
  assert.equal(deepBunker.hp, deepBunker.maxHp, "Deep rear bunker stays untouched while frontline exists");
  assert.equal(state.hqs.enemy.hp, startHqHp, "Enemy HQ stays untouched");

  // Civilian standing directly at predicted bomb impact point -> bot holds fire
  const civState = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const bomber = addPlayer(civState, "bot_allied_2", "allied", "p47", { isBot: true });
  bomber.x = -500;
  bomber.y = 180;
  bomber.vx = 380;
  bomber.vy = 0;
  bomber.speed = 380;
  bomber.dir = 1;
  bomber.landedAtBase = false;
  const mbt2 = spawnGroundUnit(civState, "enemy", "mbt", -140);
  mbt2.holdPosition = true;
  mbt2.passiveDummy = true;
  const tFall = Math.sqrt((2 * (184 - 20)) / GRAVITY);
  const impactX = bomber.x + bomber.vx * tFall;
  spawnCivilian(civState, impactX, impactX);
  const civInp = computeBotPilotInput(civState, bomber);
  assert.equal(civInp.fireSecondary, false, "P-47 holds bomb release when a civilian is at the impact point");
});

test("P-47 Bot AI: intercepts high-altitude B-52, shifts to air combat with frontline leash, and fires spammy cannon bursts", () => {
  // 1. High-altitude B-52 interception
  const s1 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const enemyCmd = addPlayer(s1, "enemy_cmd", "enemy", "heli", { isBot: false });
  enemyCmd.alive = false;
  s1.specialWeapons.enemy.available = 1;
  const b52 = launchSpecialWeapon(s1, "enemy_cmd", "b52", { targetX: 0 });
  b52.x = 400;

  const p47 = addPlayer(s1, "bot_allied_2", "allied", "p47", { isBot: true });
  p47.x = -600;
  p47.y = 300;
  p47.vx = 420;
  p47.speed = 420;
  p47.dir = 1;
  p47.landedAtBase = false;

  let b52Shots = 0;
  for (let t = 0; t < 160; t++) {
    stepSimulation(s1, {});
    if (s1.events.some((e) => e.type === "primary_fired" && e.playerId === p47.id)) b52Shots += 1;
  }
  assert.equal(p47.botAi?.mode, "air_combat", "P-47 shifts into air_combat to intercept enemy B-52");
  assert.ok(p47.y > 460, `Expected P-47 to climb toward B-52 altitude (y=${p47.y.toFixed(1)})`);
  assert.ok(b52Shots > 0 || b52.hp < b52.maxHp, "P-47 fires on enemy B-52");

  // 2. Frontline leash on healthy distant enemy vs <= 20% HP pursuit when close
  const s2 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const f47 = addPlayer(s2, "bot_allied_2", "allied", "p47", { isBot: true });
  f47.x = -200;
  f47.y = 240;
  f47.vx = 380;
  f47.speed = 380;
  f47.dir = 1;
  f47.landedAtBase = false;
  const frontMbt = spawnGroundUnit(s2, "enemy", "mbt", 0);
  frontMbt.holdPosition = true;
  frontMbt.passiveDummy = true;

  const enemyHeli = addPlayer(s2, "enemy_h", "enemy", "heli", { isBot: false });
  enemyHeli.x = 2200;
  enemyHeli.y = 200;
  enemyHeli.landedAtBase = false;
  computeBotPilotInput(s2, f47);
  assert.notEqual(f47.botAi?.mode, "air_combat", "Does not chase healthy enemy aircraft far behind enemy frontline");

  enemyHeli.hp = enemyHeli.maxHp * 0.15;
  enemyHeli.x = 1200;
  f47.x = 600;
  computeBotPilotInput(s2, f47);
  assert.equal(f47.botAi?.mode, "air_combat", "Pursues <=20% HP enemy aircraft when reasonably close behind frontline");

  // 3. Spammy wing cannon bursts on vertically offset air target
  const s3 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const a47 = addPlayer(s3, "bot_allied_2", "allied", "p47", { isBot: true });
  a47.x = -400;
  a47.y = 240;
  a47.vx = 380;
  a47.speed = 380;
  a47.dir = 1;
  a47.landedAtBase = false;

  const targetHeli = addPlayer(s3, "enemy_h2", "enemy", "heli", { isBot: false });
  targetHeli.x = 50;
  targetHeli.y = 290; // 50px vertical separation
  targetHeli.landedAtBase = false;

  let airBurstShots = 0;
  for (let t = 0; t < 25; t++) {
    stepSimulation(s3, { enemy_h2: {} });
    if (s3.events.some((e) => e.type === "primary_fired" && e.playerId === a47.id)) airBurstShots += 1;
  }
  assert.ok(airBurstShots >= 2, `Expected looser spammy air-to-air wing cannon bursts (airBurstShots=${airBurstShots})`);
});

test("P-47 Bot AI: strategic RTB executes safe airstrip landing, waits for bomb reload, takes off, and fights through aerial battle when empty", () => {
  // 1. Out of bombs with safe airspace -> flies home, lands safely without hard landing, reloads all 12 bombs, takes off
  const s1 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const p = addPlayer(s1, "bot_allied_2", "allied", "p47", { isBot: true });
  p.x = BASES.allied.stripCenterX + 3540;
  p.y = 240;
  p.vx = -380;
  p.speed = 380;
  p.dir = -1;
  p.secondaryAmmo = 0;
  p.landedAtBase = false;

  let sawRtb = false;
  let sawSafeLanding = false;
  let hardLandings = 0;
  let sawFullReloadOnPad = false;
  let tookOffAfterReload = false;

  for (let t = 0; t < 1100; t++) {
    stepSimulation(s1, {});
    if (p.botAi?.mode === "rtb") sawRtb = true;
    if (p.landedAtBase) sawSafeLanding = true;
    if (p.landedAtBase && p.secondaryAmmo === p.maxSecondary) sawFullReloadOnPad = true;
    if (sawFullReloadOnPad && !p.landedAtBase && p.y > 15) {
      tookOffAfterReload = true;
      break;
    }
    if (s1.events.some((e) => e.type === "hard_landing" && e.playerId === p.id)) hardLandings += 1;
  }

  assert.equal(sawRtb, true, "P-47 enters RTB when bombs are depleted and airspace is safe");
  assert.equal(sawSafeLanding, true, "P-47 touches down safely on friendly airstrip");
  assert.equal(hardLandings, 0, "P-47 lands cleanly without hard-landing damage");
  assert.equal(p.hp, p.maxHp, "P-47 preserves full HP through airstrip landing");
  assert.equal(sawFullReloadOnPad, true, "P-47 waits on airstrip until all bombs reload");
  assert.equal(tookOffAfterReload, true, "P-47 rolls and takes off after reload completes");

  // 2. Out of bombs DURING active aerial battle -> fights with wing cannons instead of fleeing
  const s2 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const p2 = addPlayer(s2, "bot_allied_2", "allied", "p47", { isBot: true });
  p2.x = -200;
  p2.y = 260;
  p2.vx = 380;
  p2.speed = 380;
  p2.dir = 1;
  p2.secondaryAmmo = 0;
  p2.landedAtBase = false;

  const enemyP47 = addPlayer(s2, "enemy_p", "enemy", "p47", { isBot: false });
  enemyP47.x = 350;
  enemyP47.y = 260;
  enemyP47.landedAtBase = false;

  computeBotPilotInput(s2, p2);
  assert.equal(p2.botAi?.mode, "air_combat", "P-47 stays fighting in aerial battle with cannons even when out of bombs");

  // 3. Low HP (<= 35%) overrides combat and retreats to base
  p2.hp = p2.maxHp * 0.25;
  computeBotPilotInput(s2, p2);
  assert.equal(p2.botAi?.mode, "rtb", "P-47 retreats immediately when HP drops below 35%");
  assert.equal(p2.botAi?.rtbReason, "hp");
});

test("P-47 Bot AI: evades incoming SAMs without ground impact and exhibits humanized elevation tracking lag", () => {
  // 1. SAM evasion
  const s1 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const p47 = addPlayer(s1, "bot_allied_2", "allied", "p47", { isBot: true });
  p47.x = -500;
  p47.y = 200;
  p47.vx = 380;
  p47.speed = 380;
  p47.dir = 1;
  p47.landedAtBase = false;

  s1.projectiles.push({
    id: "proj_test_p47_sam",
    kind: "sam_missile",
    guided: false,
    team: "enemy",
    x: 40,
    y: 40,
    vx: -520,
    vy: 230,
    speed: 568,
    damage: 65,
    lifeTicks: 150
  });

  let sawEvade = false;
  let pattern = "none";
  let minY = p47.y;
  for (let t = 0; t < 90; t++) {
    stepSimulation(s1, {});
    if (p47.botAi?.mode === "evade") {
      sawEvade = true;
      if (p47.botAi.evadePattern !== "none") pattern = p47.botAi.evadePattern;
    }
    if (p47.y < minY) minY = p47.y;
  }
  assert.equal(sawEvade, true, "P-47 enters evade mode when threatened by incoming SAM");
  assert.ok(["climb_break", "dive_break", "turn_break"].includes(pattern), `Executed valid evade pattern (${pattern})`);
  assert.ok(minY >= 60, `P-47 stays safely above ground during evasion (minY=${minY.toFixed(1)})`);
  assert.equal(p47.hp, p47.maxHp, "Evasive maneuver causes unguided SAM to miss P-47");

  // 2. Humanized elevation tracking lag & variance
  const s2 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const bot = addPlayer(s2, "bot_allied_2", "allied", "p47", { isBot: true });
  bot.x = -700;
  bot.y = 220;
  bot.vx = 380;
  bot.speed = 380;
  bot.dir = 1;
  bot.landedAtBase = false;

  const human = addPlayer(s2, "enemy_human", "enemy", "heli", { isBot: false });
  human.x = 200;
  human.y = 180;
  human.hp = 5000;
  human.maxHp = 5000;
  human.landedAtBase = false;

  for (let t = 0; t < 45; t++) {
    stepSimulation(s2, { enemy_human: {} });
  }
  const trackedBefore = bot.botAi.trackedAirY;

  let trackedAt5 = trackedBefore;
  for (let t = 0; t < 45; t++) {
    stepSimulation(s2, { enemy_human: { up: true } });
    if (t === 4) trackedAt5 = bot.botAi.trackedAirY;
  }

  assert.ok(
    Math.abs(trackedAt5 - trackedBefore) < 12,
    `Expected delayed P-47 perception at 5 ticks after climb start (delta=${(trackedAt5 - trackedBefore).toFixed(1)})`
  );
  assert.ok(
    bot.botAi.trackedAirY - trackedBefore > 35,
    `Expected P-47 tracked elevation to catch up by tick 45 (delta=${(bot.botAi.trackedAirY - trackedBefore).toFixed(1)})`
  );
  assert.notEqual(bot.botAi.aimWanderY, 0, "P-47 tracking variance (aimWanderY) is active");
});

test("Chopper Flight Lab config patching (updateHeliConfig), schema completeness, and reset work cleanly", () => {
  try {
    // 1. Verify every HELI_TUNING_SCHEMA key exists as a finite number in DEFAULT_HELI_CONFIG
    let schemaKeyCount = 0;
    for (const group of HELI_TUNING_SCHEMA) {
      for (const item of group.items) {
        schemaKeyCount += 1;
        assert.equal(typeof DEFAULT_HELI_CONFIG[item.key], "number", `Schema key ${item.key} exists as number in DEFAULT_HELI_CONFIG`);
        assert.ok(Number.isFinite(DEFAULT_HELI_CONFIG[item.key]), `Schema key ${item.key} is finite`);
      }
    }
    assert.equal(schemaKeyCount, 30);

    // 2. Patching updates fields, syncs missileDamage <-> secondaryDamage, and ignores unknown keys
    const updated = updateHeliConfig({
      idleSinkSpeed: 0,
      maxSpeedX: 340,
      missileDamage: 210,
      bogusHeliKey: 999
    });
    assert.equal(updated.idleSinkSpeed, 0);
    assert.equal(updated.maxSpeedX, 340);
    assert.equal(updated.missileDamage, 210);
    assert.equal(updated.secondaryDamage, 210, "missileDamage syncs secondaryDamage");
    assert.equal("bogusHeliKey" in updated, false);

    const syncedBack = updateHeliConfig({ secondaryDamage: 185 });
    assert.equal(syncedBack.missileDamage, 185, "secondaryDamage syncs missileDamage");

    // 3. Reset restores defaults
    const resetCfg = updateHeliConfig({ reset: true });
    assert.equal(resetCfg.idleSinkSpeed, DEFAULT_HELI_CONFIG.idleSinkSpeed);
    assert.equal(resetCfg.maxSpeedX, DEFAULT_HELI_CONFIG.maxSpeedX);
    assert.equal(resetCfg.missileDamage, DEFAULT_HELI_CONFIG.missileDamage);
    assert.equal(resetCfg.secondaryDamage, DEFAULT_HELI_CONFIG.secondaryDamage);
  } finally {
    updateHeliConfig({ reset: true });
  }
});

test("Chopper Flight Lab tuned updateHeli physics (sink, drag, tilt, turnaround, crash threshold) respond accurately", () => {
  try {
    // 1. idleSinkSpeed = 0 produces zero-sink hover; higher idleSinkSpeed sinks faster
    updateHeliConfig({ idleSinkSpeed: 0 });
    const sHover = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const hZero = addPlayer(sHover, "p1", "allied", "heli");
    hZero.x = 0;
    hZero.y = 240;
    for (let t = 0; t < 60; t++) stepSimulation(sHover, { p1: {} });
    assert.equal(hZero.y, 240, "idleSinkSpeed = 0 hovers with zero sink");

    updateHeliConfig({ idleSinkSpeed: 80, verticalDamping: 8 });
    const yBeforeSink = hZero.y;
    for (let t = 0; t < 60; t++) stepSimulation(sHover, { p1: {} });
    assert.ok(hZero.y < yBeforeSink - 50, "Higher idleSinkSpeed pulls helicopter down rapidly");

    // 2. crashLandingVy controls off-pad crash vs safe landing threshold
    updateHeliConfig({ reset: true, crashLandingVy: 90 });
    const sCrash = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const hCrash = addPlayer(sCrash, "p1", "allied", "heli");
    hCrash.x = 0;
    hCrash.y = 1.5;
    hCrash.vy = -110; // Exceeds tuned 90 px/s crash threshold (safe under default 185)
    stepSimulation(sCrash, { p1: { down: true } });
    assert.equal(hCrash.alive, false, "Off-pad impact exceeding tuned crashLandingVy crashes chopper");

    updateHeliConfig({ crashLandingVy: 220 });
    const hSafe = addPlayer(sCrash, "p2", "allied", "heli");
    hSafe.x = 100;
    hSafe.y = 1.5;
    hSafe.vy = -150;
    stepSimulation(sCrash, { p2: {} });
    assert.equal(hSafe.alive, true, "Impact slower than raised crashLandingVy lands safely");
    assert.equal(hSafe.y, 0);

    // 3. maxTiltPitch scales nose tilt & horizDragRate controls off-input coasting deceleration
    updateHeliConfig({ reset: true, maxTiltPitch: 0.42, tiltResponse: 15, horizDragRate: 0.5 });
    const sTilt = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const hTilt = addPlayer(sTilt, "p1", "allied", "heli");
    hTilt.x = -500;
    hTilt.y = 220;
    hTilt.vx = DEFAULT_HELI_CONFIG.maxSpeedX;
    for (let t = 0; t < 30; t++) updateHeli(hTilt, { right: true }, 1 / 60);
    assert.ok(hTilt.pitch < -0.35, "maxTiltPitch governs full-speed nose tilt angle");

    const vxStartLowDrag = hTilt.vx;
    for (let t = 0; t < 30; t++) updateHeli(hTilt, {}, 1 / 60);
    const vxAfterLowDrag = hTilt.vx;

    updateHeliConfig({ horizDragRate: 6.0 });
    const hHighDrag = addPlayer(sTilt, "p2", "allied", "heli");
    hHighDrag.x = -500;
    hHighDrag.y = 220;
    hHighDrag.vx = vxStartLowDrag;
    for (let t = 0; t < 30; t++) updateHeli(hHighDrag, {}, 1 / 60);
    assert.ok(hHighDrag.vx < vxAfterLowDrag * 0.4, "Higher horizDragRate decelerates chopper faster off-input");

    // 4. turnDuration & turnSpeedThreshold control turnaround trigger & timing
    updateHeliConfig({ reset: true, turnDuration: 0.25, turnSpeedThreshold: 180 });
    const sTurn = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const hTurn = addPlayer(sTurn, "p1", "allied", "heli");
    hTurn.x = 0;
    hTurn.y = 240;
    hTurn.dir = 1;
    hTurn.vx = 140; // Below tuned threshold 180 (would NOT flip under default 35)
    stepSimulation(sTurn, { p1: { left: true } });
    assert.ok(hTurn.turnTimer > 0, "turnSpeedThreshold allows reversing at higher forward speed");
    assert.equal(hTurn.turnDuration, 0.25, "turnDuration syncs onto player during turnaround");
    for (let t = 0; t < 18; t++) stepSimulation(sTurn, { p1: {} });
    assert.equal(hTurn.turnTimer, 0, "Shorter turnDuration completes turnaround faster");
    assert.equal(hTurn.dir, -1);
  } finally {
    updateHeliConfig({ reset: true });
  }
});

test("Chopper Flight Lab tuned weapons, boarding/rescue envelopes, paratroopers, and spawnPlayerHeliTest scenarios work", () => {
  try {
    // 1. primaryAngleDeg changes bullet angle & missileFuelDistance controls burnout range
    updateHeliConfig({ primaryAngleDeg: -15, missileFuelDistance: 600 });
    const wState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const hWep = addPlayer(wState, "p1", "allied", "heli");
    hWep.x = -2000;
    hWep.y = 400;
    hWep.vx = 0;
    hWep.pitch = 0;
    stepSimulation(wState, { p1: { firePrimary: true, fireSecondary: true } });

    const bullet = wState.projectiles.find((p) => p.kind === "bullet");
    assert.ok(bullet && bullet.vy < -200, "Negative primaryAngleDeg aims primary autocannon downward");

    const missile = wState.projectiles.find((p) => p.kind === "heli_missile");
    assert.equal(missile.maxFuelDistance, 600, "missileFuelDistance overrides missile fuel cutoff");
    for (let t = 0; t < 60; t++) stepSimulation(wState, { p1: {} });
    assert.equal(missile.fuelBurnedOut, true, "Missile burns out early at tuned missileFuelDistance");

    // 2. pickupMaxAlt, pickupMaxSpeed, and civAttractRadius govern civilian attraction without altering Ambulance 180m cap
    updateHeliConfig({ reset: true, pickupMaxAlt: 35, pickupMaxSpeed: 150, civAttractRadius: 320 });
    const rState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const hResc = addPlayer(rState, "p1", "allied", "heli");
    hResc.x = 0;
    hResc.y = 28; // Above default 15m, inside tuned 35m
    hResc.vx = 120; // Above default 95, inside tuned 150
    hResc.passengers = [];
    const civ = spawnCivilian(rState, 280, 280); // Outside default 180m, inside tuned 320m
    const ambTestState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const amb = spawnGroundUnit(ambTestState, "allied", "ambulance", 0);
    amb.holdPosition = true;
    const ambCiv = spawnCivilian(ambTestState, 280, 280);
    stepSimulation(rState, { p1: {} });
    stepSimulation(ambTestState, {});
    assert.notEqual(civ.state, "wave", "Civilian spots helicopter within tuned civAttractRadius");
    assert.equal(ambCiv.state, "wave", "Ambulance attract radius stays strictly at 180m");

    // 3. paraDropVxFactor and paraDescentSpeed govern paratrooper drop physics
    updateHeliConfig({ paraDropVxFactor: 0.8, paraDescentSpeed: 120 });
    hResc.x = 0;
    hResc.y = 200;
    hResc.vx = 200;
    hResc.passengers = ["infantry"];
    assert.equal(handlePlayerUtility(rState, "p1"), true);
    const para = rState.paratroopers[0];
    assert.ok(para, "Paratrooper spawned");
    assert.equal(para.vx, 160, "paraDropVxFactor scales inherited horizontal velocity");
    assert.equal(para.vy, -120, "paraDescentSpeed sets vertical descent velocity");

    // 4. spawnPlayerHeliTest creates expected chopper setups for all 7 modes
    updateHeliConfig({ reset: true });
    for (const mode of ["hover", "turn", "weapons", "paratroop", "rescue", "hard_landing", "helipad"]) {
      const s = createInitialState({ includePracticeTargets: false, includeCivilians: false });
      const p = addPlayer(s, "p1", "allied", "p47");
      assert.equal(spawnPlayerHeliTest(s, "p1", mode), true, `spawnPlayerHeliTest(${mode}) succeeds`);
      assert.equal(p.aircraftType, "heli");
      assert.equal(p.alive, true);
      if (mode === "turn") assert.ok(p.vx > 200);
      if (mode === "weapons") {
        assert.ok(s.units.length >= 4 && s.units.every((u) => u.passiveDummy && u.holdPosition));
        assert.equal(s.bunkers[2].owner, "enemy");
        assert.equal(s.bunkers[2].passiveDummy, true);
      }
      if (mode === "paratroop") {
        assert.equal(s.bunkers[2].owner, "neutral");
        assert.equal(s.units.filter((u) => u.team === "allied" && u.kind === "infantry").length, 3);
        assert.ok(p.passengers.length >= 1);
      }
      if (mode === "rescue") assert.equal(s.civilians.length, 4);
      if (mode === "hard_landing") assert.ok(p.vy < -50);
      if (mode === "helipad") {
        assert.equal(p.landedAtBase, true);
        assert.equal(p.y, 0);
        assert.ok(p.hp < p.maxHp);
      }
    }
  } finally {
    updateHeliConfig({ reset: true });
  }
});

test("Aircraft balance: Helicopter is tankier and faster than before while Plane maintains clear speed superiority", () => {
  assert.ok(AIRCRAFT_CONFIG.heli.maxHp > AIRCRAFT_CONFIG.p47.maxHp, "Helicopter has more HP than Plane");
  assert.equal(AIRCRAFT_CONFIG.heli.maxHp, 350);
  assert.equal(AIRCRAFT_CONFIG.p47.maxHp, 200);

  assert.ok(AIRCRAFT_CONFIG.heli.maxSpeedX > 280, "Helicopter is faster than original 280 px/s");
  assert.ok(AIRCRAFT_CONFIG.p47.cruiseSpeed > AIRCRAFT_CONFIG.heli.maxSpeedX, "Plane cruise speed exceeds Helicopter top horizontal speed");
  assert.ok(AIRCRAFT_CONFIG.p47.maxSpeed > AIRCRAFT_CONFIG.p47.cruiseSpeed, "Plane top speed exceeds cruise speed");

  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const heli = addPlayer(state, "h1", "allied", "heli");
  heli.x = -3000;
  heli.y = 260;
  const p47 = addPlayer(state, "p1", "allied", "p47");
  p47.x = -3000;
  p47.y = 320;
  p47.speed = AIRCRAFT_CONFIG.p47.cruiseSpeed;
  p47.vx = AIRCRAFT_CONFIG.p47.cruiseSpeed;

  for (let t = 0; t < 180; t++) {
    stepSimulation(state, { h1: { right: true, up: true }, p1: { right: true } });
    if (heli.y > 260) heli.vy = 0;
  }
  assert.ok(heli.vx > AIRCRAFT_CONFIG.heli.maxSpeedX - 10, "Helicopter accelerates near its faster maxSpeedX");
  assert.ok(p47.vx > heli.vx * 1.8, "Plane maintains strong relative speed superiority over faster Helicopter");
  assert.ok(p47.x > heli.x, "Plane pulls decisively ahead of Helicopter");
});

test("AA Truck SAM (55 dmg), Base AA, full-speed Heli Missile, and P-47 Dive Bomb (100 air dmg) deal expected air damage", () => {
  assert.equal(UNIT_CONFIG.aa_truck.samDamage, 55);
  assert.equal(DEFENSE_CONFIG.baseAa.samDamage, AIRCRAFT_ORDNANCE_DAMAGE);
  assert.equal(AIRCRAFT_CONFIG.heli.missileAirDamage, AIRCRAFT_ORDNANCE_DAMAGE);
  assert.equal(AIRCRAFT_CONFIG.p47.bombAirDamage, AIRCRAFT_ORDNANCE_DAMAGE);
  const p47SamHitsToKill = Math.ceil(AIRCRAFT_CONFIG.p47.maxHp / UNIT_CONFIG.aa_truck.samDamage);
  const heliSamHitsToKill = Math.ceil(AIRCRAFT_CONFIG.heli.maxHp / UNIT_CONFIG.aa_truck.samDamage);
  const heliHitsToKill = Math.ceil(AIRCRAFT_CONFIG.heli.maxHp / AIRCRAFT_ORDNANCE_DAMAGE);

  // 1. Direct AA Truck SAM hits deal 55 dmg each (200-HP P-47 survives 3 hits and dies on 4th)
  const samPlaneState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const targetP47 = addPlayer(samPlaneState, "p1", "allied", "p47");
  const aaPlane = spawnGroundUnit(samPlaneState, "enemy", "2", 350);
  aaPlane.holdPosition = true;

  for (let hitNum = 1; hitNum <= p47SamHitsToKill; hitNum++) {
    targetP47.x = 0;
    targetP47.y = 240;
    targetP47.speed = AIRCRAFT_CONFIG.p47.cruiseSpeed;
    targetP47.vx = AIRCRAFT_CONFIG.p47.cruiseSpeed;
    targetP47.vy = 0;
    targetP47.pitch = 0;
    aaPlane.samCooldown = 0;
    const hpBefore = targetP47.hp;
    for (let t = 0; t < 45; t++) {
      stepSimulation(samPlaneState, { p1: { right: true } });
      if (targetP47.hp < hpBefore || !targetP47.alive) break;
    }
    if (hitNum < p47SamHitsToKill) {
      assert.equal(targetP47.alive, true, `P-47 survives ${hitNum} direct AA Truck SAM hit(s)`);
      assert.equal(targetP47.hp, AIRCRAFT_CONFIG.p47.maxHp - hitNum * UNIT_CONFIG.aa_truck.samDamage, `AA Truck SAM hit #${hitNum} deals 55 damage to P-47`);
    } else {
      assert.equal(targetP47.alive, false, `${p47SamHitsToKill} direct AA Truck SAM hits kill P-47`);
      assert.equal(targetP47.hp, 0);
    }
  }

  // 2. Direct AA Truck SAM hits kill Helicopter (55 damage each; 350 HP survives 6 hits and dies on 7th)
  const samHeliState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const targetHeli = addPlayer(samHeliState, "h1", "allied", "heli");
  const aaHeli = spawnGroundUnit(samHeliState, "enemy", "2", 180);
  aaHeli.holdPosition = true;

  for (let hitNum = 1; hitNum <= heliSamHitsToKill; hitNum++) {
    targetHeli.x = 0;
    targetHeli.y = 220;
    targetHeli.vx = 0;
    targetHeli.vy = 0;
    aaHeli.samCooldown = 0;
    const hpBefore = targetHeli.hp;
    for (let t = 0; t < 60; t++) {
      targetHeli.x = 0;
      targetHeli.y = 220;
      targetHeli.vx = 0;
      targetHeli.vy = 0;
      stepSimulation(samHeliState, { h1: {} });
      if (targetHeli.hp < hpBefore || !targetHeli.alive) break;
    }
    if (hitNum < heliSamHitsToKill) {
      assert.equal(targetHeli.alive, true, `Heli survives ${hitNum} direct AA Truck SAM hit(s)`);
      assert.equal(targetHeli.hp, AIRCRAFT_CONFIG.heli.maxHp - hitNum * UNIT_CONFIG.aa_truck.samDamage);
    } else {
      assert.equal(targetHeli.alive, false, `${heliSamHitsToKill} direct AA Truck SAM hits kill Helicopter`);
      assert.equal(targetHeli.hp, 0);
    }
  }

  // 3. Full-speed Heli Missile deals 100 air damage to enemy aircraft (kills 350-HP Heli in 4 hits)
  const heliAirState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const shooterHeli = addPlayer(heliAirState, "h1", "allied", "heli");
  const enemyHeli = addPlayer(heliAirState, "e1", "enemy", "heli");
  for (let shot = 1; shot <= heliHitsToKill; shot++) {
    shooterHeli.x = -500;
    shooterHeli.y = 260;
    shooterHeli.dir = 1;
    shooterHeli.vx = 0;
    shooterHeli.pitch = 0;
    shooterHeli.secondaryCooldown = 0;
    enemyHeli.x = 200;
    enemyHeli.y = 212;
    enemyHeli.vx = 0;
    enemyHeli.vy = 0;
    stepSimulation(heliAirState, { h1: { fireSecondary: true } });
    const hpBefore = enemyHeli.hp;
    for (let t = 0; t < 60; t++) {
      shooterHeli.y = 260;
      enemyHeli.x = 200;
      enemyHeli.y = 212;
      stepSimulation(heliAirState, { h1: {}, e1: {} });
      if (enemyHeli.hp < hpBefore || !enemyHeli.alive) break;
    }
    assert.equal(hpBefore - enemyHeli.hp, Math.min(hpBefore, AIRCRAFT_ORDNANCE_DAMAGE), `Full-speed heli missile shot #${shot} deals exact 100 air damage`);
  }
  assert.equal(enemyHeli.alive, false, `${heliHitsToKill} full-speed heli missiles kill enemy Helicopter`);

  // 4. P-47 Dive Bomb deals exact 100 air damage to enemy aircraft & ignores friendly aircraft
  const bombAirState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const bomber = addPlayer(bombAirState, "p1", "allied", "p47");
  const friendlyWing = addPlayer(bombAirState, "p2", "allied", "heli");
  const enemyTargetHeli = addPlayer(bombAirState, "e1", "enemy", "heli");
  const enemyTargetP47 = addPlayer(bombAirState, "e2", "enemy", "p47");

  bomber.x = -1000;
  bomber.y = 400;
  bomber.vx = 510;
  bomber.speed = 510;
  bomber.vy = 0;
  stepSimulation(bombAirState, { p1: { right: true, fireSecondary: true } });
  const bomb = bombAirState.projectiles.find((p) => p.kind === "p47_bomb");
  assert.ok(bomb);

  // Place friendly wingman directly in bomb path -> passes harmlessly through
  for (let t = 0; t < 8; t++) stepSimulation(bombAirState, { p1: { right: true } });
  friendlyWing.x = bomb.x;
  friendlyWing.y = bomb.y - 22;
  friendlyWing.vx = 0;
  stepSimulation(bombAirState, { p1: { right: true } });
  assert.equal(friendlyWing.hp, friendlyWing.maxHp, "Friendly P-47 dive bomb passes through friendly aircraft without damage");
  assert.ok(bombAirState.projectiles.includes(bomb));

  // Place enemy Heli directly in bomb path -> deals exact 100 air damage
  enemyTargetHeli.x = bomb.x + bomb.vx / 60;
  enemyTargetHeli.y = bomb.y + (bomb.vy - 380 / 60) / 60 - 22;
  enemyTargetHeli.vx = 0;
  stepSimulation(bombAirState, { p1: { right: true } });
  assert.equal(enemyTargetHeli.hp, AIRCRAFT_CONFIG.heli.maxHp - AIRCRAFT_ORDNANCE_DAMAGE, "P-47 dive bomb deals exact 100 air damage to enemy Helicopter");

  // 2 P-47 dive bombs kill enemy P-47 (move earlier heli target out of the drop corridor)
  enemyTargetHeli.x = -5000;
  for (let bNum = 1; bNum <= 2; bNum++) {
    bomber.x = -1000;
    bomber.y = 420;
    bomber.vx = 510;
    bomber.speed = 510;
    bomber.vy = 0;
    bomber.secondaryCooldown = 0;
    stepSimulation(bombAirState, { p1: { right: true, fireSecondary: true } });
    const b2 = bombAirState.projectiles.find((p) => p.kind === "p47_bomb");
    for (let t = 0; t < 10; t++) stepSimulation(bombAirState, { p1: { right: true } });
    enemyTargetP47.x = b2.x + b2.vx / 60;
    enemyTargetP47.y = b2.y + (b2.vy - 380 / 60) / 60 - 22;
    enemyTargetP47.vx = 0;
    enemyTargetP47.vy = 0;
    stepSimulation(bombAirState, { p1: { right: true } });
  }
  assert.equal(enemyTargetP47.alive, false, "2 P-47 dive bombs kill enemy P-47");
});

test("Heli missile deals 70% damage & reduced blast when hitting before full booster speed vs 100% from elevated standoff", () => {
  // 1. Low hover hits ground before completing drop -> reducedImpact explosion & no booster ignition
  const lowGroundState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const lowHeli = addPlayer(lowGroundState, "h1", "allied", "heli");
  lowHeli.x = 0;
  lowHeli.y = 12;
  lowHeli.vx = 0;
  lowHeli.pitch = 0;
  stepSimulation(lowGroundState, { h1: { fireSecondary: true } });
  let groundExp = null;
  let ignited = false;
  for (let t = 0; t < 20; t++) {
    lowHeli.y = 12;
    stepSimulation(lowGroundState, { h1: {} });
    if (lowGroundState.events.some((e) => e.type === "missile_booster_ignited")) ignited = true;
    const ex = lowGroundState.events.find((e) => e.type === "explosion");
    if (ex) {
      groundExp = ex;
      break;
    }
  }
  assert.equal(ignited, false, "Low hover missile hits ground during drop before booster ignites");
  assert.ok(groundExp, "Ground impact emits explosion");
  assert.equal(groundExp.reducedImpact, true, "Premature ground impact marks reducedImpact");
  assert.ok(Math.abs(groundExp.size - 1.0 * HELI_MISSILE_UNBOOSTED_DAMAGE_MULT) < 1e-6, "Premature impact blast size scales to 70%");

  // 2. Close/low shot hitting ground tank during drop/boost deals 70% damage (112) & reduced blast
  const closeTankState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const closeHeli = addPlayer(closeTankState, "h1", "allied", "heli");
  closeHeli.x = 0;
  closeHeli.y = 40;
  closeHeli.vx = 0;
  closeHeli.pitch = 0;
  const closeTank = spawnGroundUnit(closeTankState, "enemy", "3", 120);
  closeTank.holdPosition = true;
  closeTank.passiveDummy = true;
  stepSimulation(closeTankState, { h1: { fireSecondary: true } });
  let closeExp = null;
  for (let t = 0; t < 25; t++) {
    closeHeli.y = 40;
    stepSimulation(closeTankState, { h1: {} });
    const ex = closeTankState.events.find((e) => e.type === "explosion");
    if (ex) {
      closeExp = ex;
      break;
    }
  }
  assert.equal(closeTank.hp, closeTank.maxHp - Math.round(AIRCRAFT_CONFIG.heli.missileDamage * 0.7), "Unboosted heli missile deals exact 70% damage (112) to ground tank");
  assert.equal(closeExp?.reducedImpact, true);
  assert.ok(Math.abs(closeExp.size - 1.25 * 0.7) < 1e-6, "Unboosted tank hit blast size scales to 70%");

  // 3. Close shot hitting enemy aircraft during drop/boost deals 70% air damage (70)
  const closeAirState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const airShooter = addPlayer(closeAirState, "h1", "allied", "heli");
  airShooter.x = 0;
  airShooter.y = 200;
  airShooter.vx = 0;
  airShooter.pitch = 0;
  const closeEnemy = addPlayer(closeAirState, "e1", "enemy", "heli");
  closeEnemy.x = 80;
  closeEnemy.y = 165;
  stepSimulation(closeAirState, { h1: { fireSecondary: true } });
  let airExp = null;
  for (let t = 0; t < 20; t++) {
    airShooter.y = 200;
    closeEnemy.x = 80;
    closeEnemy.y = 165;
    stepSimulation(closeAirState, { h1: {}, e1: {} });
    const ex = closeAirState.events.find((e) => e.type === "explosion");
    if (ex) {
      airExp = ex;
      break;
    }
  }
  assert.equal(closeEnemy.hp, AIRCRAFT_CONFIG.heli.maxHp - 70, "Unboosted heli missile deals exact 70% air damage (70)");
  assert.equal(airExp?.reducedImpact, true);

  // 4. Elevated standoff shot completes drop + rapid boost and deals full 100% damage (160)
  const highState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const highHeli = addPlayer(highState, "h1", "allied", "heli");
  highHeli.x = 0;
  highHeli.y = 65;
  highHeli.vx = 0;
  highHeli.pitch = 0;
  const farTank = spawnGroundUnit(highState, "enemy", "3", 500);
  farTank.holdPosition = true;
  farTank.passiveDummy = true;
  stepSimulation(highState, { h1: { fireSecondary: true } });
  let highExp = null;
  let highBoosted = false;
  for (let t = 0; t < 60; t++) {
    highHeli.y = 65;
    stepSimulation(highState, { h1: {} });
    if (highState.events.some((e) => e.type === "missile_booster_ignited")) highBoosted = true;
    const ex = highState.events.find((e) => e.type === "explosion");
    if (ex) {
      highExp = ex;
      break;
    }
  }
  assert.equal(highBoosted, true, "Elevated missile ignites booster before impact");
  assert.equal(farTank.hp, farTank.maxHp - AIRCRAFT_CONFIG.heli.missileDamage, "Full-speed heli missile deals 100% ground damage (160)");
  assert.equal(Boolean(highExp?.reducedImpact), false, "Full-speed impact does not have reducedImpact");
  assert.ok(Math.abs(highExp.size - 1.25) < 1e-6, "Full-speed impact keeps full explosion size");

  // 5. Renderer emits no smoke during drop phase and emits booster smoke during boost phase
  const noopCtx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textAlign: "left", globalAlpha: 1,
    setTransform() {}, createLinearGradient() { return { addColorStop() {} }; },
    fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    fill() {}, stroke() {}, ellipse() {}, arc() {}, save() {}, restore() {},
    translate() {}, rotate() {}, scale() {}, setLineDash() {}, fillText() {}, drawImage() {}
  };
  const renderer = new SpriteBattlefieldRenderer({
    width: 1280, height: 720,
    getContext: () => noopCtx,
    getBoundingClientRect: () => ({ width: 1280, height: 720 })
  });
  for (const name of ["v2_missile", "heli_fly_1", "base_hq", "v2_silo", "bunker"]) {
    renderer.sprites.set(name, { name, naturalWidth: 64, naturalHeight: 32 });
    renderer.enemyTinted.set(name, { name: `${name}_e`, naturalWidth: 64, naturalHeight: 32 });
  }
  renderer.camX = 0; renderer.camY = 200; renderer.camZoom = 1;
  const hadWindow = "window" in globalThis;
  const prevWindow = globalThis.window;
  globalThis.window = { devicePixelRatio: 1 };
  try {
    const rState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    rState.tick = 1;
    const rh = addPlayer(rState, "h1", "allied", "heli");
    rh.x = 0; rh.y = 200;
    rState.projectiles.push({
      id: "drop_m", kind: "heli_missile", team: "allied", x: 30, y: 190, vx: 50, vy: -90,
      launchDir: 1, launchAngle: 0, missileStage: "drop", fuelBurnedOut: false
    });
    renderer.render(rState, "h1", 1 / 60);
    assert.equal(renderer.smokeTrail.length, 0, "Dropping heli missile emits zero smoke before booster ignites");

    rState.projectiles[0].missileStage = "boost";
    rState.projectiles[0].vx = 600;
    rState.projectiles[0].vy = 0;
    renderer.render(rState, "h1", 1 / 60);
    assert.equal(renderer.smokeTrail.length, 1, "Boosting heli missile emits booster ignition smoke");
  } finally {
    if (hadWindow) globalThis.window = prevWindow;
    else delete globalThis.window;
  }
});

test("Aircraft primary cannon projectiles travel visual range before disappearing", () => {
  // P-47 primary bullet disappears once it covers AIRCRAFT_CONFIG.p47.primaryRange (1600m)
  const pState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const p47 = addPlayer(pState, "p1", "allied", "p47");
  p47.x = -2000;
  p47.y = 600;
  p47.dir = 1;
  p47.speed = AIRCRAFT_CONFIG.p47.cruiseSpeed;
  p47.vx = AIRCRAFT_CONFIG.p47.cruiseSpeed;
  stepSimulation(pState, { p1: { right: true, firePrimary: true } });
  const pBullet = pState.projectiles.find((p) => p.kind === "bullet");
  assert.ok(pBullet);
  assert.equal(pBullet.maxRange, AIRCRAFT_CONFIG.p47.primaryRange);

  let expiredTick = -1;
  let lastDist = 0;
  for (let t = 0; t < 120; t++) {
    lastDist = pBullet.distanceTraveled;
    stepSimulation(pState, { p1: { right: true } });
    if (!pState.projectiles.includes(pBullet)) {
      expiredTick = t + 1;
      break;
    }
  }
  assert.ok(expiredTick > 0 && expiredTick < 90, "P-47 bullet disappears upon reaching visual range before lifeTicks timeout");
  assert.ok(pBullet.distanceTraveled >= AIRCRAFT_CONFIG.p47.primaryRange, "Bullet traveled full primaryRange");
  assert.ok(lastDist < AIRCRAFT_CONFIG.p47.primaryRange, "Bullet stayed alive while under primaryRange");

  // Heli primary bullet disappears once it covers AIRCRAFT_CONFIG.heli.primaryRange (1100m)
  const hState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const heli = addPlayer(hState, "h1", "allied", "heli");
  heli.x = -2000;
  heli.y = 600;
  heli.dir = 1;
  heli.vx = 0;
  heli.pitch = 0;
  stepSimulation(hState, { h1: { firePrimary: true } });
  const hBullet = hState.projectiles.find((p) => p.kind === "bullet");
  assert.ok(hBullet);
  assert.equal(hBullet.maxRange, AIRCRAFT_CONFIG.heli.primaryRange);

  let hExpiredTick = -1;
  let hLastDist = 0;
  for (let t = 0; t < 120; t++) {
    hLastDist = hBullet.distanceTraveled;
    stepSimulation(hState, { h1: {} });
    if (!hState.projectiles.includes(hBullet)) {
      hExpiredTick = t + 1;
      break;
    }
  }
  assert.ok(hExpiredTick > 0 && hExpiredTick < 90, "Heli bullet disappears upon reaching visual range");
  assert.ok(hBullet.distanceTraveled >= AIRCRAFT_CONFIG.heli.primaryRange);
  assert.ok(hLastDist < AIRCRAFT_CONFIG.heli.primaryRange);
});

test("Shorter primary burst applies updated P-47 (22 dmg) and Heli (14 dmg) burst damage", () => {
  assert.ok(BURST_MAX_TICKS < 90, "Burst duration is shorter than original 90 ticks");
  assert.equal(BURST_MAX_TICKS, 80);
  assert.equal(BURST_MAX_TICKS / BURST_FIRE_INTERVAL, 16);
  assert.equal(AIRCRAFT_CONFIG.p47.primaryDamage, 22);
  assert.equal(AIRCRAFT_CONFIG.heli.primaryDamage, 14);

  const runBurstUnload = (shooterType, targetType, fireTicks) => {
    const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const shooter = addPlayer(state, "s1", "allied", shooterType);
    const target = addPlayer(state, "t1", "enemy", targetType);
    shooter.x = -500;
    shooter.y = 300;
    shooter.dir = 1;
    shooter.speed = shooterType === "p47" ? AIRCRAFT_CONFIG.p47.cruiseSpeed : 0;
    shooter.vx = shooterType === "p47" ? AIRCRAFT_CONFIG.p47.cruiseSpeed : 0;
    shooter.pitch = 0;
    shooter.effectivePitch = 0;

    for (let t = 0; t < fireTicks + 15; t++) {
      shooter.y = 300;
      shooter.pitch = 0;
      shooter.effectivePitch = 0;
      const muzzleY = shooter.y + (shooterType === "heli" ? 8 : 18);
      target.x = shooter.x + 150;
      target.y = muzzleY - 22;
      target.vx = 0;
      target.vy = 0;
      target.pitch = 0;
      stepSimulation(state, { s1: { firePrimary: t < fireTicks }, t1: {} });
    }
    return target;
  };

  // Full 16/16 rapid-fire unload from P-47 (352 dmg) or Heli (224 dmg) kills enemy Plane (200 HP)
  const killedByPlane = runBurstUnload("p47", "p47", BURST_MAX_TICKS);
  assert.equal(killedByPlane.alive, false, "Full rapid-fire P-47 burst hitting every shot kills enemy Plane");
  assert.equal(killedByPlane.hp, 0);

  const killedByHeli = runBurstUnload("heli", "p47", BURST_MAX_TICKS);
  assert.equal(killedByHeli.alive, false, "Full rapid-fire Heli burst hitting every shot kills enemy Plane");
  assert.equal(killedByHeli.hp, 0);

  // Heli missing 2 shots (14/16 hit = 196 dmg) leaves enemy Plane alive with 4 HP
  const heliMissedTwo = runBurstUnload("heli", "p47", BURST_MAX_TICKS - 2 * BURST_FIRE_INTERVAL);
  assert.equal(heliMissedTwo.alive, true, "Heli missing 2 bullets out of the rapid burst leaves enemy Plane alive");
  assert.equal(heliMissedTwo.hp, 4);

  // P-47 landing 9/16 shots (198 dmg) leaves enemy Plane alive with 2 HP
  const p47Partial = runBurstUnload("p47", "p47", BURST_MAX_TICKS - 7 * BURST_FIRE_INTERVAL);
  assert.equal(p47Partial.alive, true, "9 P-47 bullets leave enemy Plane alive with 2 HP");
  assert.equal(p47Partial.hp, 2);

  // Full 16/16 P-47 unload (352 dmg) kills 350-HP Helicopter, while missing 1 shot (330 dmg) leaves 20 HP
  const killedHeliByPlane = runBurstUnload("p47", "heli", BURST_MAX_TICKS);
  assert.equal(killedHeliByPlane.alive, false, "Full rapid-fire P-47 burst kills 350-HP Helicopter");
  assert.equal(killedHeliByPlane.hp, 0);

  const survivingHeli = runBurstUnload("p47", "heli", BURST_MAX_TICKS - BURST_FIRE_INTERVAL);
  assert.equal(survivingHeli.alive, true, "Missing 1 bullet from P-47 burst leaves 350-HP Helicopter alive");
  assert.equal(survivingHeli.hp, AIRCRAFT_CONFIG.heli.maxHp - 15 * AIRCRAFT_CONFIG.p47.primaryDamage);
});

test("P-47 Flight Lab weapons & hull tuning (updateP47Config), schema completeness, and weapons scenario work cleanly", () => {
  try {
    // 1. Verify every P47_TUNING_SCHEMA key exists with matching type in DEFAULT_P47_CONFIG
    const keys = [];
    for (const group of P47_TUNING_SCHEMA) {
      for (const item of group.items) {
        keys.push(item.key);
        if (item.kind === "checkbox") {
          assert.equal(typeof DEFAULT_P47_CONFIG[item.key], "boolean", `DEFAULT_P47_CONFIG.${item.key} is boolean`);
        } else {
          assert.equal(typeof DEFAULT_P47_CONFIG[item.key], "number", `DEFAULT_P47_CONFIG.${item.key} is numeric`);
          assert.ok(Number.isFinite(DEFAULT_P47_CONFIG[item.key]), `DEFAULT_P47_CONFIG.${item.key} is finite`);
        }
      }
    }
    for (const reqKey of ["maxHp", "primarySpeed", "primaryRange", "primaryDamage", "maxSecondary", "secondaryCooldownTicks", "bombDamage", "bombAirDamage"]) {
      assert.ok(keys.includes(reqKey), `P47_TUNING_SCHEMA includes ${reqKey}`);
    }

    // 2. Patch P-47 weapons & hull stats, verify bombDamage <-> secondaryDamage sync and reset+patch
    const updated = updateP47Config({
      reset: true,
      maxHp: 320,
      primarySpeed: 1800,
      primaryRange: 2200,
      primaryDamage: 28,
      maxSecondary: 16,
      secondaryCooldownTicks: 10,
      bombDamage: 220,
      bombAirDamage: 165
    });
    assert.equal(updated.maxHp, 320);
    assert.equal(updated.primarySpeed, 1800);
    assert.equal(updated.primaryRange, 2200);
    assert.equal(updated.primaryDamage, 28);
    assert.equal(updated.maxSecondary, 16);
    assert.equal(updated.secondaryCooldownTicks, 10);
    assert.equal(updated.bombDamage, 220);
    assert.equal(updated.secondaryDamage, 220, "secondaryDamage syncs with bombDamage");
    assert.equal(updated.bombAirDamage, 165);

    const syncedBack = updateP47Config({ secondaryDamage: 190 });
    assert.equal(syncedBack.bombDamage, 190, "bombDamage syncs with secondaryDamage");

    // 3. Verify tuned stats take effect in weapons scenario & fired projectiles
    const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const p1 = addPlayer(state, "p1", "allied", "p47");
    assert.equal(spawnPlayerP47Test(state, "p1", "weapons"), true);
    assert.equal(p1.maxHp, 320);
    assert.equal(p1.hp, 320);
    assert.equal(p1.maxSecondary, 16);
    assert.equal(p1.secondaryAmmo, 16);
    assert.ok(state.units.length >= 4 && state.units.every((u) => u.passiveDummy), "weapons scenario spawns passive dummy targets");
    const centerBunker = state.bunkers.find((b) => b.id === "bunker_2") || state.bunkers[2];
    assert.equal(centerBunker.owner, "enemy");
    assert.equal(centerBunker.passiveDummy, true);
    const howitzer = state.units.find((u) => u.kind === "self_propelled_howitzer");
    assert.ok(howitzer, "weapons scenario spawns a howitzer");
    assert.ok(
      Math.abs(howitzer.x - centerBunker.x) > 62 + 64,
      "howitzer hurtbox does not overlap with center enemy bunker hurtbox"
    );

    stepSimulation(state, { p1: { firePrimary: true, fireSecondary: true } });
    const bullet = state.projectiles.find((pr) => pr.kind === "bullet");
    const bomb = state.projectiles.find((pr) => pr.kind === "p47_bomb");
    assert.ok(bullet, "P-47 fires primary cannon round");
    assert.equal(bullet.damage, 28);
    assert.equal(bullet.maxRange, 2200);
    assert.ok(bomb, "P-47 drops secondary bomb");
    assert.equal(bomb.damage, 190);
    assert.equal(bomb.airDamage, 165);
    assert.equal(p1.secondaryAmmo, 15);
    assert.equal(p1.secondaryCooldown, 10);
  } finally {
    const resetCfg = updateP47Config({ reset: true });
    assert.equal(resetCfg.maxHp, DEFAULT_P47_CONFIG.maxHp);
    assert.equal(resetCfg.bombDamage, DEFAULT_P47_CONFIG.bombDamage);
    assert.equal(resetCfg.secondaryDamage, DEFAULT_P47_CONFIG.secondaryDamage);
  }
});

test("Renderer camera tracks actual motion during braking/turnaround and keeps ground strip world-locked across zoom", () => {
  const groundCalls = [];
  const mockCtx = {
    fillStyle: "",
    fillRect() {},
    drawImage(img, x, y, width, height) {
      groundCalls.push({ img, x, y, width, height });
    }
  };
  const renderer = new SpriteBattlefieldRenderer({
    width: 1280,
    height: 720,
    getContext: () => mockCtx,
    getBoundingClientRect: () => ({ width: 1280, height: 720 })
  });

  // 1. P-47 flying right, then holding left to brake and complete a U-turn
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const p47 = addPlayer(state, "p1", "allied", "p47");
  p47.x = -1000;
  p47.y = 320;
  p47.dir = 1;
  p47.speed = AIRCRAFT_CONFIG.p47.maxSpeed;
  p47.vx = p47.speed;
  p47.vy = 0;

  // Settle camera in right-flying cruise before initiating opposite hold
  for (let i = 0; i < 120; i++) {
    stepSimulation(state, { p1: { right: true } });
    renderer.updateCamera(p47, 1 / 60);
  }
  assert.ok(renderer.camX > p47.x, "Camera leads ahead while flying right");

  let sawBraking = false;
  let sawTurning = false;
  let sawPostTurn = false;
  let turnStartZoom = null;

  for (let i = 0; i < 240; i++) {
    const prevX = p47.x;
    const prevCamX = renderer.camX;
    const wasTurning = p47.turnTimer > 0;
    const wasDir = p47.dir;

    stepSimulation(state, { p1: { left: true } });
    renderer.updateCamera(p47, 1 / 60);

    const dx = p47.x - prevX;
    const dCamX = renderer.camX - prevCamX;

    if (p47.turnTimer > 0) {
      if (!wasTurning) turnStartZoom = renderer.camZoom;
      sawTurning = true;
      assert.ok(
        Math.abs(dCamX - dx) < 1e-6,
        `Camera must track actual plane displacement 1:1 during turnaround (dCamX=${dCamX}, dx=${dx})`
      );
      assert.ok(
        Math.abs(renderer.camZoom - turnStartZoom) < 1e-9,
        "Camera zoom must stay constant throughout turnaround"
      );
    } else if (wasDir === 1 && p47.vx > 0) {
      sawBraking = true;
      assert.ok(
        renderer.camX >= prevCamX - 1e-6,
        `Camera must not slide left while plane is still moving right during braking (dCamX=${dCamX}, vx=${p47.vx})`
      );
    } else if (p47.dir === -1) {
      sawPostTurn = true;
    }
  }

  assert.equal(sawBraking, true, "Observed braking phase before turnaround");
  assert.equal(sawTurning, true, "Observed turnaround phase");
  assert.equal(sawPostTurn, true, "Observed post-turnaround flight phase");
  assert.ok(renderer.camX < p47.x, "Camera smoothly shifts to lead left once plane is flying left after turnaround");

  // 2. Ground strip tile stays world-locked across P-47 flight zoom levels (0.78 and 0.86)
  const tileImg = { naturalWidth: 1024, naturalHeight: 256 };
  renderer.landscape.set("ground_strip_tile", tileImg);
  renderer.camX = -5000;
  const tileWorldW = 200 * (tileImg.naturalWidth / tileImg.naturalHeight);

  for (const z of [0.78, 0.86]) {
    groundCalls.length = 0;
    renderer.camZoom = z;
    renderer.drawDesertGround(1280, 720, 560, z);
    assert.ok(groundCalls.length > 0, `Ground tiles drawn at zoom ${z}`);
    const firstTileWorldX = (groundCalls[0].x - 1280 * 0.5) / z + renderer.camX;
    const phase = ((firstTileWorldX % tileWorldW) + tileWorldW) % tileWorldW;
    const distFromBoundary = Math.min(phase, tileWorldW - phase);
    assert.ok(
      distFromBoundary < 1e-6,
      `Ground strip tile must align to world grid at zoom ${z} (offset=${distFromBoundary})`
    );
  }
});

test("Shared elevation-based camera gives identical zoom/framing across Chopper and P-47 and keeps base swap seamless", () => {
  updateCameraConfig({ reset: true });
  try {
    const createMockRenderer = () => new SpriteBattlefieldRenderer({
      width: 1280,
      height: 720,
      getContext: () => ({ fillRect() {}, strokeRect() {}, drawImage() {} }),
      getBoundingClientRect: () => ({ width: 1280, height: 720 })
    });

    for (const [alt, vxHeli, vxP47, expectedZoom] of [
      [160, 380, 720, CAMERA_CONFIG.lowAltZoom],
      [520, 380, 720, CAMERA_CONFIG.highAltZoom]
    ]) {
      const rHeli = createMockRenderer();
      const rP47 = createMockRenderer();
      const heli = { x: 0, y: alt, vx: vxHeli, dir: 1, turnTimer: 0, aircraftType: "heli" };
      const p47 = { x: 0, y: alt, vx: vxP47, dir: 1, turnTimer: 0, aircraftType: "p47" };

      for (let i = 0; i < 360; i++) {
        rHeli.updateCamera(heli, 1 / 60);
        rP47.updateCamera(p47, 1 / 60);
      }

      assert.ok(
        Math.abs(rHeli.camZoom - expectedZoom) < 1e-3,
        `Heli zoom at y=${alt}m should converge to ${expectedZoom} (got ${rHeli.camZoom})`
      );
      assert.ok(
        Math.abs(rP47.camZoom - expectedZoom) < 1e-3,
        `P-47 zoom at y=${alt}m should converge to ${expectedZoom} (got ${rP47.camZoom})`
      );
      assert.ok(
        Math.abs(rHeli.camZoom - rP47.camZoom) < 1e-6,
        `Heli and P-47 camZoom must match at y=${alt}m regardless of speed`
      );
      assert.ok(
        Math.abs(rHeli.camY - rP47.camY) < 1e-6,
        `Heli and P-47 camY must match at y=${alt}m`
      );
      assert.ok(
        Math.abs(
          rHeli.computeGroundScreenY(720, rHeli.camY, rHeli.camZoom) -
          rP47.computeGroundScreenY(720, rP47.camY, rP47.camZoom)
        ) < 1e-6,
        `Heli and P-47 groundScreenY must match at y=${alt}m`
      );
    }

    // Swapping aircraft on the base pad causes zero camera jump
    const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const player = addPlayer(state, "p1", "allied", "heli");
    player.x = BASES.allied.padCenterX;
    player.y = 0;
    player.vx = 0;
    player.vy = 0;
    player.landedAtBase = true;

    const renderer = createMockRenderer();
    renderer.snapCameraToPlayer(player);
    const before = {
      camX: renderer.camX,
      camY: renderer.camY,
      camZoom: renderer.camZoom,
      groundScreenY: renderer.computeGroundScreenY(720, renderer.camY, renderer.camZoom)
    };

    const swapped = swapPlayerAircraft(state, "p1", "p47");
    assert.equal(swapped, true);
    assert.equal(player.x, BASES.allied.stripSpawnX, "Swapping to P-47 relocates to landing strip spawn");
    renderer.updateCamera(player, 1 / 60);
    const after = {
      camX: renderer.camX,
      camY: renderer.camY,
      camZoom: renderer.camZoom,
      groundScreenY: renderer.computeGroundScreenY(720, renderer.camY, renderer.camZoom)
    };

    assert.ok(Math.abs(after.camY - before.camY) < 1e-6, "No camY jump on base swap");
    assert.ok(Math.abs(after.camZoom - before.camZoom) < 1e-6, "No camZoom jump on base swap");
    assert.ok(Math.abs(after.groundScreenY - before.groundScreenY) < 1e-6, "No groundScreenY jump on base swap");
  } finally {
    updateCameraConfig({ reset: true });
  }
});

test("Two-zone elevation camera zooms slightly in below threshold and widens smoothly at high altitude", () => {
  updateCameraConfig({ reset: true });
  try {
    const renderer = new SpriteBattlefieldRenderer({
      width: 1280,
      height: 720,
      getContext: () => ({}),
      getBoundingClientRect: () => ({ width: 1280, height: 720 })
    });

    const lowZoom = renderer.getTargetZoom(160);
    const midZoom = renderer.getTargetZoom(CAMERA_CONFIG.lowAltThreshold + CAMERA_CONFIG.zoomTransitionBand * 0.5);
    const highZoom = renderer.getTargetZoom(520);

    assert.equal(lowZoom, CAMERA_CONFIG.lowAltZoom);
    assert.ok(lowZoom > 1.05, `Low-alt zoom (${lowZoom}) is slightly zoomed in vs previous heli max 1.05`);
    assert.ok(midZoom < lowZoom && midZoom > highZoom, "Mid-band altitude smoothly interpolates zoom");
    assert.equal(highZoom, CAMERA_CONFIG.highAltZoom);
    assert.ok(highZoom < lowZoom, "High-alt zoom is wider/deeper than low-alt close support zoom");

    const visibleWidthLow = 1280 / lowZoom;
    const visibleWidthHigh = 1280 / highZoom;
    assert.ok(visibleWidthHigh > visibleWidthLow * 1.4, "High-alt FOV reveals significantly wider map span");
  } finally {
    updateCameraConfig({ reset: true });
  }
});

test("High-altitude camera keeps player aircraft up to CEILING_Y, B-52 bomber, and ground inside viewport across screen heights", () => {
  updateCameraConfig({ reset: true });
  try {
    const renderer = new SpriteBattlefieldRenderer({
      width: 1280,
      height: 720,
      getContext: () => ({}),
      getBoundingClientRect: () => ({ width: 1280, height: 720 })
    });

    const b52Alt = STRATEGIC_CONFIG.b52_raid.altitude;
    for (const h of [560, 600, 650, 720]) {
      for (const playerAlt of [b52Alt, CEILING_Y]) {
        const player = { x: 0, y: playerAlt, vx: 380, dir: 1, turnTimer: 0, aircraftType: "heli" };
        renderer.snapCameraToPlayer(player);
        for (let i = 0; i < 240; i++) {
          renderer.updateCamera(player, 1 / 60);
        }

        const groundY = renderer.computeGroundScreenY(h, renderer.camY, renderer.camZoom);
        const playerPos = renderer.worldToScreen(player.x, playerAlt, 1280, groundY);
        const playerSpriteTop = playerPos.sy - RENDER_HEIGHTS.heliFly * renderer.camZoom;
        const b52Pos = renderer.worldToScreen(0, b52Alt, 1280, groundY);
        const b52Top = b52Pos.sy - RENDER_HEIGHTS.b52 * 0.5 * renderer.camZoom;
        const b52Bot = b52Pos.sy + RENDER_HEIGHTS.b52 * 0.5 * renderer.camZoom;

        assert.ok(
          groundY < h,
          `Ground (y=0) must remain visible inside viewport h=${h} even when player is at y=${playerAlt}m (groundY=${groundY.toFixed(1)})`
        );
        assert.ok(
          playerSpriteTop >= 40 && playerPos.sy < h,
          `Player at y=${playerAlt}m must stay inside viewport h=${h} (top=${playerSpriteTop.toFixed(1)}, sy=${playerPos.sy.toFixed(1)})`
        );
        assert.ok(
          b52Top >= 40 && b52Bot < h,
          `B-52 at y=${b52Alt}m must stay inside viewport h=${h} when player is at y=${playerAlt}m (top=${b52Top.toFixed(1)}, bot=${b52Bot.toFixed(1)})`
        );
      }
    }
  } finally {
    updateCameraConfig({ reset: true });
  }
});

test("Flight Lab shared camera config patching (updateCameraConfig), schema completeness, and reset work cleanly", () => {
  updateCameraConfig({ reset: true });
  try {
    const schemaKeys = [];
    for (const group of CAMERA_TUNING_SCHEMA) {
      for (const item of group.items) {
        schemaKeys.push(item.key);
        assert.equal(
          typeof DEFAULT_CAMERA_CONFIG[item.key],
          "number",
          `Schema key ${item.key} must exist in DEFAULT_CAMERA_CONFIG`
        );
      }
    }
    assert.equal(schemaKeys.length, Object.keys(DEFAULT_CAMERA_CONFIG).length, "Schema exposes every camera parameter");

    const renderer = new SpriteBattlefieldRenderer({
      width: 1280,
      height: 720,
      getContext: () => ({}),
      getBoundingClientRect: () => ({ width: 1280, height: 720 })
    });

    const patched = updateCameraConfig({
      lowAltZoom: 1.24,
      highAltZoom: 0.80,
      lowAltThreshold: 300,
      zoomTransitionBand: 100,
      groundBaseFrac: 0.75,
      ceilingHeadroomPx: 160
    });
    assert.equal(patched.lowAltZoom, 1.24);
    assert.equal(patched.highAltZoom, 0.80);
    assert.equal(renderer.getTargetZoom(250), 1.24);
    assert.equal(renderer.getTargetZoom(450), 0.80);

    const lowGround = renderer.computeGroundScreenY(720, 0, 1.24);
    assert.ok(Math.abs(lowGround - 720 * 0.75) < 1e-6);

    const ceilGround = renderer.computeGroundScreenY(600, CEILING_Y, 0.80);
    assert.ok(ceilGround - CEILING_Y * 0.80 <= 160 + 1e-6);

    const resetCfg = updateCameraConfig({ reset: true });
    assert.deepEqual(resetCfg, { ...DEFAULT_CAMERA_CONFIG });
  } finally {
    updateCameraConfig({ reset: true });
  }
});

test("AI bots (Chopper and P-47) share the same CEILING_Y flight envelope as players without lower altitude caps", () => {
  const highAlt = CEILING_Y - 25;

  // 1. Helicopter bot perceives and climbs after a ceiling-hugging enemy aircraft
  const sHeli = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const heliBot = addPlayer(sHeli, "bot_allied_1", "allied", "heli", { isBot: true });
  heliBot.x = -300;
  heliBot.y = 400;
  heliBot.landedAtBase = false;
  const highEnemyForHeli = addPlayer(sHeli, "enemy_p1", "enemy", "heli", { isBot: false });
  highEnemyForHeli.x = 150;
  highEnemyForHeli.y = highAlt;
  highEnemyForHeli.maxHp = 2000;
  highEnemyForHeli.hp = 2000;
  highEnemyForHeli.landedAtBase = false;

  for (let t = 0; t < 180; t++) {
    highEnemyForHeli.x = 150;
    highEnemyForHeli.y = highAlt;
    highEnemyForHeli.vx = 0;
    highEnemyForHeli.vy = 0;
    highEnemyForHeli.hp = 2000;
    stepSimulation(sHeli, {});
  }
  assert.equal(heliBot.botAi?.mode, "air_combat", "Heli bot detects and engages high-altitude enemy near CEILING_Y");
  assert.ok(heliBot.y > 560, `Heli bot climbs freely above old 520m cap toward CEILING_Y (y=${heliBot.y.toFixed(1)})`);

  // 2. P-47 bot engages and climbs after a ceiling-hugging enemy aircraft
  const sP47 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const p47Bot = addPlayer(sP47, "bot_allied_2", "allied", "p47", { isBot: true });
  p47Bot.x = -500;
  p47Bot.y = 400;
  p47Bot.vx = 420;
  p47Bot.speed = 420;
  p47Bot.dir = 1;
  p47Bot.landedAtBase = false;
  const highEnemyForP47 = addPlayer(sP47, "enemy_p1", "enemy", "p47", { isBot: false });
  highEnemyForP47.x = 150;
  highEnemyForP47.y = highAlt;
  highEnemyForP47.maxHp = 2000;
  highEnemyForP47.hp = 2000;
  highEnemyForP47.landedAtBase = false;

  for (let t = 0; t < 180; t++) {
    highEnemyForP47.x = 150;
    highEnemyForP47.y = highAlt;
    highEnemyForP47.vx = 0;
    highEnemyForP47.vy = 0;
    highEnemyForP47.hp = 2000;
    stepSimulation(sP47, {});
  }
  assert.equal(p47Bot.botAi?.mode, "air_combat", "P-47 bot engages high-altitude enemy near CEILING_Y");
  assert.ok(p47Bot.y > 560, `P-47 bot climbs freely above old 520m cap toward CEILING_Y (y=${p47Bot.y.toFixed(1)})`);

  // 3. Heli bot also intercepts and shoots enemy B-52 at STRATEGIC_CONFIG.b52_raid.altitude
  const sB52 = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const enemyCmd = addPlayer(sB52, "enemy_cmd", "enemy", "heli", { isBot: false });
  enemyCmd.alive = false;
  sB52.specialWeapons.enemy.available = 1;
  const b52 = launchSpecialWeapon(sB52, "enemy_cmd", "b52", { targetX: 0 });
  b52.x = 100;
  const b52Heli = addPlayer(sB52, "bot_allied_1", "allied", "heli", { isBot: true });
  b52Heli.x = -250;
  b52Heli.y = 260;
  b52Heli.landedAtBase = false;

  let heliB52Shots = 0;
  for (let t = 0; t < 160; t++) {
    stepSimulation(sB52, {});
    if (sB52.events.some((e) => e.type === "primary_fired" && e.playerId === b52Heli.id)) heliB52Shots += 1;
  }
  assert.equal(b52Heli.botAi?.mode, "air_combat", "Heli bot enters air_combat to intercept enemy B-52");
  assert.ok(b52Heli.y > 450, `Heli bot climbs toward B-52 altitude (y=${b52Heli.y.toFixed(1)})`);
  assert.ok(heliB52Shots > 0 || b52.hp < b52.maxHp, "Heli bot fires on enemy B-52");

  // 4. Evasive climbs on both Heli and P-47 command up all the way to CEILING_Y
  const sEv = createInitialState({ includePracticeTargets: false, includeCivilians: false, botsEnabled: true });
  const evHeli = addPlayer(sEv, "bot_allied_1", "allied", "heli", { isBot: true });
  evHeli.y = CEILING_Y - 30;
  evHeli.landedAtBase = false;
  evHeli.botAi = { mode: "evade", evadePattern: "climb", evadeTicks: 10, evadeDir: 1, evadeCooldown: 0 };
  assert.equal(computeBotPilotInput(sEv, evHeli).up, true, "Heli evade climb commands up at CEILING_Y - 30");

  const evP47 = addPlayer(sEv, "bot_allied_2", "allied", "p47", { isBot: true });
  evP47.y = CEILING_Y - 30;
  evP47.landedAtBase = false;
  evP47.botAi = { mode: "evade", evadePattern: "climb_break", evadeTicks: 10, evadeCooldown: 0 };
  assert.equal(computeBotPilotInput(sEv, evP47).up, true, "P-47 evade climb commands up at CEILING_Y - 30");
});

test("Lobby bot aircraft selector chooses 1v1 bot starting craft and persists across start/reset/snapshots", () => {
  const state = createInitialState({ phase: "lobby", matchMode: "1v1", botsEnabled: true });
  addPlayer(state, "h1", "allied", "p47", { isBot: false, callsign: "YOU" });
  syncBotPlayers(state);

  assert.equal(state.botAircraft, "auto");
  assert.equal(state.players.bot_enemy_1.aircraftType, "heli");

  configureMatch(state, { botAircraft: "p47" });
  assert.equal(state.botAircraft, "p47");
  assert.equal(state.players.bot_enemy_1.aircraftType, "p47", "Enemy 1v1 bot immediately switches to P-47 in lobby");
  assert.equal(state.players.bot_enemy_1.x, BASES.enemy.stripSpawnX, "Switched bot moves to enemy runway");

  const snap = createNetworkSnapshot(state);
  assert.equal(snap.botAircraft, "p47", "Network snapshot preserves botAircraft setting");

  startMatch(state);
  assert.equal(state.players.bot_enemy_1.aircraftType, "p47", "Bot keeps P-47 when match launches");

  configureMatch(state, { botAircraft: "heli" });
  assert.equal(state.botAircraft, "p47", "botAircraft cannot be changed while match is playing");
  assert.equal(state.players.bot_enemy_1.aircraftType, "p47", "Bot keeps P-47 while match is playing");

  resetMatch(state, { botAircraft: "heli" });
  assert.equal(state.botAircraft, "p47", "Rematch outside lobby preserves existing botAircraft");
  assert.equal(state.players.bot_enemy_1.aircraftType, "p47", "Bot keeps P-47 after rematch reset");

  returnToLobby(state);
  configureMatch(state, { botAircraft: "heli" });
  assert.equal(state.players.bot_enemy_1.aircraftType, "heli", "Enemy bot switches back to Helicopter when selected in lobby");
  assert.equal(state.players.bot_enemy_1.x, BASES.enemy.padCenterX, "Switched heli bot moves to enemy helipad");
});

test("Separated Helipad and Plane Landing Strip behind base serve respective aircraft exclusively", () => {
  for (const side of ["allied", "enemy"]) {
    const base = BASES[side];
    if (side === "allied") {
      assert.ok(base.stripMaxX < base.hqX, "Allied runway lies behind Allied HQ");
      assert.ok(base.padMinX > base.hqX, "Allied helipad lies forward of Allied HQ");
    } else {
      assert.ok(base.stripMinX > base.hqX, "Enemy runway lies behind Enemy HQ");
      assert.ok(base.padMaxX < base.hqX, "Enemy helipad lies forward of Enemy HQ");
    }
    const stripLen = base.stripMaxX - base.stripMinX;
    const minSpeed = AIRCRAFT_CONFIG.p47.takeoffSpeed;
    const takeoffDist = (minSpeed * minSpeed) / (2 * AIRCRAFT_CONFIG.p47.groundAccelRate);
    const landingRollDist = (minSpeed * minSpeed) / (2 * AIRCRAFT_CONFIG.p47.groundFriction);
    assert.ok(stripLen >= takeoffDist * 3, `Runway (${stripLen}px) >= 3x takeoff roll (${takeoffDist.toFixed(1)}px)`);
    assert.ok(stripLen >= landingRollDist * 3, `Runway (${stripLen}px) >= 3x landing roll (${landingRollDist.toFixed(1)}px)`);
  }

  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const heli = addPlayer(state, "h1", "allied", "heli");
  const plane = addPlayer(state, "p1", "allied", "p47");

  assert.equal(isOnFriendlyPad(heli), true);
  assert.equal(isOnFriendlyPad(plane), true);
  assert.equal(heli.x, BASES.allied.padCenterX);
  assert.equal(plane.x, BASES.allied.stripSpawnX);

  // Plane parked on helipad is NOT serviced; Heli parked on plane strip is NOT serviced
  plane.x = BASES.allied.padCenterX;
  plane.hp = 100;
  plane.secondaryAmmo = 0;
  heli.x = BASES.allied.stripCenterX;
  heli.hp = 150;
  heli.secondaryAmmo = 0;
  for (let t = 0; t < 40; t++) stepSimulation(state, { h1: {}, p1: {} });
  assert.equal(plane.landedAtBase, false, "P-47 is not at base on helipad");
  assert.equal(plane.hp, 100, "P-47 does not repair on helipad");
  assert.equal(plane.secondaryAmmo, 0, "P-47 does not reload on helipad");
  assert.equal(heli.landedAtBase, false, "Heli is not at base on plane runway");
  assert.equal(heli.hp, 150, "Heli does not repair on plane runway");
  assert.equal(heli.secondaryAmmo, 0, "Heli does not reload on plane runway");

  // Moving each back to its own pad repairs/reloads and swapPlayerAircraft relocates cleanly
  plane.x = BASES.allied.stripCenterX;
  heli.x = BASES.allied.padCenterX;
  for (let t = 0; t < 40; t++) stepSimulation(state, { h1: {}, p1: {} });
  assert.equal(plane.landedAtBase, true);
  assert.ok(plane.hp > 100 && plane.secondaryAmmo >= 1);
  assert.equal(heli.landedAtBase, true);
  assert.ok(heli.hp > 150 && heli.secondaryAmmo >= 1);

  assert.equal(swapPlayerAircraft(state, "h1", "p47"), true);
  assert.equal(heli.x, BASES.allied.stripSpawnX, "Swapping Heli -> P-47 moves to plane runway");
  assert.equal(swapPlayerAircraft(state, "p1", "heli"), true);
  assert.equal(plane.x, BASES.allied.padCenterX, "Swapping P-47 -> Heli moves to helipad");
});

test("P-47 slower ground accel, takeoff-speed + Up liftoff, forgiving runway touchdown, and overrun ground damage", () => {
  const cfg = AIRCRAFT_CONFIG.p47;

  // 1. Ground speed gain per tick is strictly slower than airborne throttle gain
  const sCmp = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const groundJet = addPlayer(sCmp, "g1", "allied", "p47");
  const airJet = addPlayer(sCmp, "a1", "allied", "p47");
  airJet.x = 0;
  airJet.y = 260;
  airJet.speed = 510;
  airJet.vx = 510;
  airJet.throttle = 1;
  airJet.landedAtBase = false;
  stepSimulation(sCmp, { g1: { right: true }, a1: { right: true } });
  const groundGain = groundJet.speed;
  const airGain = airJet.speed - 510;
  assert.ok(groundGain < airGain, `Ground accel gain (${groundGain.toFixed(2)}) < air accel gain (${airGain.toFixed(2)})`);

  // 2. Below takeoffSpeed, holding Up + Right keeps P-47 rolling on runway; once >= takeoffSpeed, Up lifts off
  const sTakeoff = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const pTake = addPlayer(sTakeoff, "p1", "allied", "p47");
  for (let t = 0; t < 60; t++) {
    stepSimulation(sTakeoff, { p1: { right: true, up: true } });
  }
  assert.ok(pTake.speed < cfg.takeoffSpeed);
  assert.equal(pTake.y, 0, "Holding Up below takeoffSpeed does not lift off");

  for (let t = 0; t < 60; t++) {
    stepSimulation(sTakeoff, { p1: { right: true, up: true } });
    if (pTake.y > 0) break;
  }
  assert.ok(pTake.speed >= cfg.takeoffSpeed, "Reached runway takeoffSpeed");
  assert.ok(pTake.y > 0, "Holding Up at >= takeoffSpeed takes flight");

  // 3. Overrunning the end of the landing strip without pulling Up deals ground contact damage
  const sOver = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const pOver = addPlayer(sOver, "p1", "allied", "p47");
  pOver.x = BASES.allied.stripMaxX - 15;
  pOver.speed = 320;
  pOver.vx = 320;
  for (let t = 0; t < 15; t++) {
    stepSimulation(sOver, { p1: { right: true } });
  }
  assert.ok(pOver.x > BASES.allied.stripMaxX, "Plane rolled past end of landing strip");
  assert.equal(pOver.y, 0, "Plane stays on ground during overrun without Up");
  assert.ok(pOver.hp < pOver.maxHp, "Overrunning the runway inflicts ground contact damage");

  // 4. Blue-zone runway touchdown at horizontal or nose-up pitch lands cleanly without bounce or damage
  for (const touchPitch of [0, 0.40]) {
    const sLand = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const pLand = addPlayer(sLand, "p1", "allied", "p47");
    pLand.x = BASES.allied.stripCenterX;
    pLand.y = 1;
    pLand.dir = -1;
    pLand.speed = 380;
    pLand.vx = -380;
    pLand.vy = -85;
    pLand.pitch = touchPitch;
    pLand.landedAtBase = false;
    stepSimulation(sLand, { p1: {} });
    assert.equal(pLand.y, 0, `Blue-zone touchdown at pitch=${touchPitch} settles cleanly on runway`);
    assert.equal(pLand.hp, pLand.maxHp, `Blue-zone touchdown at pitch=${touchPitch} deals zero damage`);
  }
});

test("P-47 never gains elevation without thrust on tarmac or low landing approach flare", () => {
  // 1. Grounded on runway at flight speed (380) holding Up without forward thrust -> stays on ground
  const sGround = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const pGround = addPlayer(sGround, "p1", "allied", "p47");
  pGround.x = BASES.allied.stripCenterX;
  pGround.y = 0;
  pGround.speed = 380;
  pGround.vx = 380;
  for (let t = 0; t < 10; t++) {
    stepSimulation(sGround, { p1: { up: true } });
    assert.equal(pGround.y, 0, "Holding Up on tarmac without thrust never lifts off");
  }

  // 2. Low-altitude slow landing approach flare (v=390, vy=-70) -> Up raises nose cleanly without climbing back up
  const sFlare = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const pFlare = addPlayer(sFlare, "p1", "allied", "p47");
  pFlare.dir = -1;
  pFlare.x = BASES.allied.stripMaxX - 100;
  pFlare.y = 35;
  pFlare.speed = 390;
  pFlare.vx = -384;
  pFlare.vy = -70;
  pFlare.pitch = -0.05;
  pFlare.landedAtBase = false;
  const startY = pFlare.y;
  for (let t = 0; t < 15; t++) {
    stepSimulation(sFlare, { p1: { up: true } });
    if (pFlare.y <= 0) break;
    assert.ok(pFlare.vy <= 0, "No positive climb velocity during low-speed landing flare without thrust");
  }
  assert.ok(pFlare.y <= startY, "Altitude never increases during low landing approach flare");
  assert.ok(pFlare.pitch >= -0.02, "Up arrow rotates nose up cleanly for landing flare");
});

test("P-47 runway landing evaluates horizontal-or-nose-up attitude and OG 5-zone speed scale", () => {
  const cfg = AIRCRAFT_CONFIG.p47;

  // 1. Any horizontal or nose-up pitch (0, +0.15, +maxPitch) in Blue zone lands with 0 damage
  for (const pitch of [0, 0.15, cfg.maxPitch]) {
    const s = createInitialState({ includePracticeTargets: false, includeCivilians: false });
    const p = addPlayer(s, "p1", "allied", "p47");
    p.x = BASES.allied.stripCenterX;
    p.y = 0.5;
    p.dir = -1;
    p.speed = 380;
    p.vx = -380;
    p.vy = -85;
    p.pitch = pitch;
    p.landedAtBase = false;
    stepSimulation(s, { p1: {} });
    assert.equal(p.alive, true);
    assert.equal(p.y, 0, `Blue-zone touchdown succeeds at pitch=${pitch}`);
    assert.equal(p.hp, p.maxHp, `Blue-zone touchdown deals 0 damage at pitch=${pitch}`);
  }

  // 2. Nose-down pitch (-0.25) is rejected as a hard impact/bounce even at blue speed
  const sNoseDown = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const pNoseDown = addPlayer(sNoseDown, "p1", "allied", "p47");
  pNoseDown.x = BASES.allied.stripCenterX;
  pNoseDown.y = 0.5;
  pNoseDown.dir = -1;
  pNoseDown.speed = 380;
  pNoseDown.vx = -380;
  pNoseDown.vy = -120;
  pNoseDown.pitch = -0.25;
  pNoseDown.landedAtBase = false;
  stepSimulation(sNoseDown, { p1: { down: true } });
  assert.ok(pNoseDown.hp < pNoseDown.maxHp, "Nose-down touchdown is penalized");
  assert.ok(pNoseDown.y > 0.5, "Nose-down impact bounces instead of settling");

  // 3. Left Far-Red (265 px/s <= 275) explodes and kills player immediately
  const sFatalLow = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const pFatalLow = addPlayer(sFatalLow, "p1", "allied", "p47");
  pFatalLow.x = BASES.allied.stripCenterX;
  pFatalLow.y = 0.5;
  pFatalLow.dir = -1;
  pFatalLow.speed = 265;
  pFatalLow.vx = -265;
  pFatalLow.vy = -85;
  pFatalLow.pitch = 0.1;
  pFatalLow.landedAtBase = false;
  stepSimulation(sFatalLow, { p1: {} });
  assert.equal(pFatalLow.alive, false, "Left Far-Red touchdown explodes and kills plane");
  assert.equal(pFatalLow.hp, 0);

  // 4. Left Inner-Red (302.5 px/s midpoint of 275..330) deals ~25% maxHp proportional damage
  const sRedLow = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const pRedLow = addPlayer(sRedLow, "p1", "allied", "p47");
  pRedLow.x = BASES.allied.stripCenterX;
  pRedLow.y = 0.5;
  pRedLow.dir = -1;
  pRedLow.speed = 302.5;
  pRedLow.vx = -302.5;
  pRedLow.vy = -85;
  pRedLow.pitch = 0.1;
  pRedLow.landedAtBase = false;
  stepSimulation(sRedLow, { p1: {} });
  assert.equal(pRedLow.alive, true);
  assert.equal(pRedLow.y, 0, "Left Inner-Red touchdown settles on tarmac");
  assert.ok(Math.abs((pRedLow.maxHp - pRedLow.hp) - pRedLow.maxHp * 0.25) <= 6, "Mid Left Inner-Red deals ~25% maxHp damage");

  // 5. Right Inner-Red (495 px/s midpoint of 430..560) deals ~25% maxHp proportional damage
  const sRedHigh = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const pRedHigh = addPlayer(sRedHigh, "p1", "allied", "p47");
  pRedHigh.x = BASES.allied.stripCenterX;
  pRedHigh.y = 0.5;
  pRedHigh.dir = -1;
  pRedHigh.speed = 495;
  pRedHigh.vx = -495;
  pRedHigh.vy = -85;
  pRedHigh.pitch = 0.1;
  pRedHigh.landedAtBase = false;
  stepSimulation(sRedHigh, { p1: {} });
  assert.equal(pRedHigh.alive, true);
  assert.equal(pRedHigh.y, 0, "Right Inner-Red touchdown settles on tarmac");
  assert.ok(Math.abs((pRedHigh.maxHp - pRedHigh.hp) - pRedHigh.maxHp * 0.25) <= 2, "Mid Right Inner-Red deals ~25% maxHp damage");

  // 6. Right Far-Red (600 px/s >= 560) explodes and kills player immediately
  const sFatalHigh = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const pFatalHigh = addPlayer(sFatalHigh, "p1", "allied", "p47");
  pFatalHigh.x = BASES.allied.stripCenterX;
  pFatalHigh.y = 0.5;
  pFatalHigh.dir = -1;
  pFatalHigh.speed = 600;
  pFatalHigh.vx = -600;
  pFatalHigh.vy = -85;
  pFatalHigh.pitch = 0.1;
  pFatalHigh.landedAtBase = false;
  stepSimulation(sFatalHigh, { p1: {} });
  assert.equal(pFatalHigh.alive, false, "Right Far-Red touchdown explodes and kills plane");
  assert.equal(pFatalHigh.hp, 0);

  // 7. Gauge position mapping places slow left (< 0.30), safe center (0.30..0.70), fast right (> 0.70)
  const gSlow = evaluateP47LandingSpeed(300, cfg.maxHp, cfg);
  const gBlue = evaluateP47LandingSpeed(380, cfg.maxHp, cfg);
  const gFast = evaluateP47LandingSpeed(500, cfg.maxHp, cfg);
  assert.ok(gSlow.gaugePos < 0.30, `Slow gaugePos (${gSlow.gaugePos.toFixed(2)}) is left of blue zone`);
  assert.ok(gBlue.gaugePos >= 0.30 && gBlue.gaugePos <= 0.70, `Safe gaugePos (${gBlue.gaugePos.toFixed(2)}) is inside blue zone`);
  assert.ok(gFast.gaugePos > 0.70, `Fast gaugePos (${gFast.gaugePos.toFixed(2)}) is right of blue zone`);
});

test("Flight Lab landing scenario and landing speed-scale tuning schema work cleanly", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  addPlayer(state, "p1", "allied", "p47");
  assert.equal(spawnPlayerP47Test(state, "p1", "landing"), true);
  const p = state.players.p1;
  assert.equal(p.dir, -1, "Allied landing scenario faces runway from approach east");
  assert.ok(p.x > BASES.allied.stripMaxX, "Landing scenario spawns on final approach east of strip");
  assert.ok(p.y > 0, "Landing scenario starts airborne on approach");

  const schemaKeys = new Set(P47_TUNING_SCHEMA.flatMap((g) => g.items.map((i) => i.key)));
  for (const key of [
    "landingFatalLowSpeed",
    "landingSafeMinSpeed",
    "landingSafeMaxSpeed",
    "landingFatalHighSpeed",
    "landingMaxRedDamageFrac",
    "landingMinNoseDownPitch",
    "groundBrakeRate",
    "groundFriction"
  ]) {
    assert.ok(schemaKeys.has(key), `P47_TUNING_SCHEMA exposes ${key}`);
  }

  try {
    const tuned = updateP47Config({ landingSafeMinSpeed: 345, landingSafeMaxSpeed: 445 });
    assert.equal(tuned.landingSafeMinSpeed, 345);
    assert.equal(tuned.landingSafeMaxSpeed, 445);
  } finally {
    const reset = updateP47Config({ reset: true });
    assert.equal(reset.landingSafeMinSpeed, DEFAULT_P47_CONFIG.landingSafeMinSpeed);
    assert.equal(reset.landingSafeMaxSpeed, DEFAULT_P47_CONFIG.landingSafeMaxSpeed);
  }
});

test("Runway center service patch (1.5x plane width) exclusively heals and rearms landed P-47", () => {
  for (const side of ["allied", "enemy"]) {
    const base = BASES[side];
    const patchCenter = (base.serviceMinX + base.serviceMaxX) * 0.5;
    const patchWidth = base.serviceMaxX - base.serviceMinX;
    assert.equal(patchCenter, base.stripCenterX, `${side} service patch is centered on runway`);
    assert.equal(patchWidth, 190, `${side} service patch is 190px (~1.5x P-47 rendered width)`);
  }

  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const plane = addPlayer(state, "p1", "allied", "p47");

  // Park damaged, empty P-47 on runway OUTSIDE center service patch
  plane.x = BASES.allied.stripSpawnX;
  plane.hp = 90;
  plane.secondaryAmmo = 0;
  for (let t = 0; t < 45; t++) {
    stepSimulation(state, { p1: {} });
  }
  assert.equal(plane.landedAtBase, true, "Plane parked on runway outside patch is still landedAtBase");
  assert.equal(plane.inServiceZone, false, "Plane outside center patch is NOT inServiceZone");
  assert.equal(isOnFriendlyServiceZone(plane), false);
  assert.equal(plane.hp, 90, "Plane does not heal outside runway service patch");
  assert.equal(plane.secondaryAmmo, 0, "Plane does not reload/refuel outside runway service patch");

  // Also test the forward end of the runway (still outside patch)
  plane.x = BASES.allied.stripMaxX - 100;
  for (let t = 0; t < 45; t++) {
    stepSimulation(state, { p1: {} });
  }
  assert.equal(plane.inServiceZone, false);
  assert.equal(plane.hp, 90, "Forward runway end does not repair");
  assert.equal(plane.secondaryAmmo, 0, "Forward runway end does not rearm");

  // Move onto center flashing service patch -> heals HP and reloads bombs
  plane.x = BASES.allied.stripCenterX;
  for (let t = 0; t < 45; t++) {
    stepSimulation(state, { p1: {} });
  }
  assert.equal(plane.inServiceZone, true, "Plane inside center patch is inServiceZone");
  assert.equal(isOnFriendlyServiceZone(plane), true);
  assert.ok(plane.hp > 90, `Plane repairs HP inside center patch (hp=${plane.hp.toFixed(1)})`);
  assert.ok(plane.secondaryAmmo >= 1, `Plane reloads ordnance inside center patch (ammo=${plane.secondaryAmmo})`);
});

test("Lab config store saves tuned configs to standalone JSON without touching shared/constants.mjs", () => {
  const constantsPath = path.resolve("shared/constants.mjs");
  const constantsBefore = fs.readFileSync(constantsPath, "utf8");
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "glory-days-lab-"));
  const tempFile = path.join(tempDir, "saved-lab-configs.json");

  try {
    const p47Res = persistLabConfigSection("p47", {
      ...AIRCRAFT_CONFIG.p47,
      idleThrust: 12,
      realisticAuthority: true
    }, tempFile);
    assert.equal(p47Res.ok, true);

    const camRes = persistLabConfigSection("camera", {
      ...CAMERA_CONFIG,
      lowAltZoom: 1.12,
      ignoredExtraField: 999
    }, tempFile);
    assert.equal(camRes.ok, true);

    let saved = JSON.parse(fs.readFileSync(tempFile, "utf8"));
    assert.ok(typeof saved.savedAt === "string" && saved.savedAt.length > 0);
    assert.equal(saved.p47.idleThrust, 12);
    assert.equal(saved.p47.realisticAuthority, true);
    assert.equal("id" in saved.p47, false, "Non-schema metadata fields are filtered out");
    assert.equal("hitRadius" in saved.p47, false);
    assert.equal(saved.camera.lowAltZoom, 1.12);
    assert.equal("ignoredExtraField" in saved.camera, false);

    const heliRes = persistLabConfigSection("heli", {
      ...AIRCRAFT_CONFIG.heli,
      maxSpeedX: 400
    }, tempFile);
    assert.equal(heliRes.ok, true);

    const groundPayload = {
      behavior: { ...GROUND_BEHAVIOR_CONFIG, rearHitMultiplier: 2.0 },
      units: { infantry: { ...UNIT_CONFIG.infantry, speed: 60 } },
      bunker: { ...DEFENSE_CONFIG.bunker, maxHp: 1100 }
    };
    const groundRes = persistLabConfigSection("ground", groundPayload, tempFile);
    assert.equal(groundRes.ok, true);

    saved = JSON.parse(fs.readFileSync(tempFile, "utf8"));
    assert.equal(saved.p47.idleThrust, 12, "Earlier p47 section is preserved when saving other sections");
    assert.equal(saved.camera.lowAltZoom, 1.12, "Earlier camera section is preserved");
    assert.equal(saved.heli.maxSpeedX, 400);
    assert.equal("id" in saved.heli, false);
    assert.equal(saved.ground.behavior.rearHitMultiplier, 2.0);
    assert.equal(saved.ground.units.infantry.speed, 60);
    assert.equal(saved.ground.bunker.maxHp, 1100);

    const constantsAfter = fs.readFileSync(constantsPath, "utf8");
    assert.equal(constantsAfter, constantsBefore, "shared/constants.mjs remains byte-for-byte untouched");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Map layout: 6 bunkers (3 per side at 1.5x spacing) with 2x center no man's land and symmetric bases", () => {
  assert.equal(BUNKER_X_POSITIONS.length, 6, "Map has 6 bunkers total");
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  assert.equal(state.bunkers.length, 6);

  const leftBunkers = state.bunkers.filter((b) => b.x < 0);
  const rightBunkers = state.bunkers.filter((b) => b.x > 0);
  assert.equal(leftBunkers.length, 3, "3 bunkers on allied (negative) side");
  assert.equal(rightBunkers.length, 3, "3 bunkers on enemy (positive) side");

  const sameSideGap = 2430; // 10% shorter than 2700
  assert.equal(leftBunkers[1].x - leftBunkers[0].x, sameSideGap);
  assert.equal(leftBunkers[2].x - leftBunkers[1].x, sameSideGap);
  assert.equal(rightBunkers[1].x - rightBunkers[0].x, sameSideGap);
  assert.equal(rightBunkers[2].x - rightBunkers[1].x, sameSideGap);

  const noMansLandGap = rightBunkers[0].x - leftBunkers[2].x;
  assert.equal(noMansLandGap, 3646, "Center no man's land is 3646 (~10% shorter than 4050)");
  assert.equal(leftBunkers[2].x, -rightBunkers[0].x, "No man's land is symmetric around x = 0");

  assert.equal(WORLD_WIDTH, 19166);
  assert.equal(MAX_X - MIN_X, WORLD_WIDTH);
  assert.equal(BASES.allied.hqX, -7583);
  assert.equal(BASES.enemy.hqX, 7583);
  assert.equal(BASES.allied.hqX, -BASES.enemy.hqX);
  assert.equal(leftBunkers[0].x - BASES.allied.hqX, 900, "First allied bunker sits 900m from allied HQ");
  assert.equal(BASES.enemy.hqX - rightBunkers[2].x, 900, "First enemy bunker sits 900m from enemy HQ");
  assert.ok(BASES.allied.siloX > MIN_X && BASES.enemy.siloX < MAX_X, "Bases fit inside world bounds");
  assert.ok(VILLAGE_X_POSITIONS.every((vx) => vx > MIN_X && vx < MAX_X), "Villages fit inside world bounds");
});

test("Civilian mechanics: low-flying heli attraction, landed-stationary boarding, and independent 8+8 capacities", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  const heli = addPlayer(state, "p1", "allied", "heli");
  assert.equal(heli.cabinCapacity, 8, "Heli paratrooper capacity is 8");
  assert.equal(heli.civilianCapacity, 8, "Heli civilian capacity is 8");

  // 1. Low-flying heli within visual range attracts civilians, but will NOT board until landed and stationary
  heli.x = -500;
  heli.y = 120; // Low-flying within civAttractMaxAlt (180), above ground
  heli.vx = 0;
  heli.passengers = [];
  const civ = spawnCivilian(state, -350, -350);

  for (let t = 0; t < 180; t++) {
    // Hold hover at y=120 above the spot
    stepSimulation(state, { p1: { up: heli.vy < 0 } });
  }
  assert.equal(state.civilians.length, 1, "Hovering airborne heli does NOT board civilians");
  assert.ok(Math.abs(civ.x - heli.x) <= 24, "Attracted civilian ran toward low-flying heli");

  // Landed but still moving horizontally -> still does NOT board
  heli.y = 0;
  heli.vx = 40;
  stepSimulation(state, { p1: { right: true } });
  assert.equal(state.civilians.length, 1, "Moving landed heli does NOT board civilians");

  // Landed and stationary -> boards immediately
  heli.vx = 0;
  heli.vy = 0;
  heli.y = 0;
  heli.x = civ.x;
  stepSimulation(state, { p1: {} });
  assert.equal(state.civilians.length, 0, "Completely landed and stationary heli boards civilian");
  assert.equal(heli.passengers.filter((p) => p === "civilian").length, 1);

  // 2. Independent capacities: 8 paratroopers + 8 civilians = 16 onboard; 9th of each is blocked
  heli.passengers = Array(8).fill("infantry");
  const civs = [];
  for (let i = 0; i < 9; i++) {
    civs.push(spawnCivilian(state, heli.x, heli.x));
  }
  for (let t = 0; t < 5; t++) {
    heli.vx = 0;
    heli.vy = 0;
    heli.y = 0;
    stepSimulation(state, { p1: {} });
  }
  assert.equal(heli.passengers.filter((p) => p === "civilian").length, 8, "Boards up to 8 civilians independently of 8 paratroopers");
  assert.equal(heli.passengers.filter((p) => p === "infantry").length, 8, "Retains all 8 paratroopers alongside 8 civilians");
  assert.equal(heli.passengers.length, 16, "Combined cabin holds 8 paratroopers + 8 civilians");
  assert.equal(state.civilians.length, 1, "9th civilian cannot board when 8 civilian slots are full");

  // Cannot board a 9th paratrooper either, even if 0 civilians onboard
  heli.passengers = Array(8).fill("infantry");
  const extraInf = spawnGroundUnit(state, "allied", "infantry", heli.x);
  stepSimulation(state, { p1: { down: true } });
  assert.equal(heli.passengers.filter((p) => p === "infantry").length, 8, "9th paratrooper blocked when 8 paratrooper slots are full");
  assert.ok(state.units.includes(extraInf), "9th paratrooper remains on ground when paratrooper slots are full");
});

test("Civilian spawner: 12 pre-spawned across 2 of 5 allowed spots, max 10/spot, rotation, and 60 hard cap", () => {
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: true });
  assert.deepEqual(CIVILIAN_SPAWN_X_POSITIONS, [-4253, -1823, 0, 1823, 4253], "Excludes base-adjacent bunkers -6683 and +6683");
  assert.equal(state.civilians.length, 12, "Game starts with 12 pre-spawned civilians");
  assert.equal(state.civilianSpawner.totalSpawned, 12);
  assert.equal(state.civilianSpawner.activeSpots.length, CIVILIAN_SPAWN_MAX_ACTIVE_SPOTS);

  const [spotA, spotB] = state.civilianSpawner.activeSpots;
  assert.notEqual(spotA.x, spotB.x, "Initial 2 active spawn spots are distinct");
  assert.ok(CIVILIAN_SPAWN_X_POSITIONS.includes(spotA.x) && CIVILIAN_SPAWN_X_POSITIONS.includes(spotB.x));
  assert.equal(state.civilians.filter((c) => c.villageX === spotA.x).length, CIVILIAN_SPAWN_INITIAL_PER_SPOT);
  assert.equal(state.civilians.filter((c) => c.villageX === spotB.x).length, CIVILIAN_SPAWN_INITIAL_PER_SPOT);
  assert.ok(
    spotA.intervalTicks === CIVILIAN_SPAWN_INTERVALS.slow || spotA.intervalTicks === CIVILIAN_SPAWN_INTERVALS.medium,
    "Spawn rate is randomly slow or medium"
  );

  // Advance until initial spots finish generating 10 each and rotate, and verify hard cap of 60
  const seenSpotIds = new Set(state.civilianSpawner.activeSpots.map((s) => s.id));
  for (let t = 0; t < 30000; t++) {
    // Clear map civilians periodically so we also verify spawner doesn't exceed 60 total generated
    if (state.civilians.length > 20) state.civilians.length = 0;
    stepSimulation(state, {});
    for (const s of state.civilianSpawner.activeSpots) seenSpotIds.add(s.id);
    assert.ok(
      state.civilianSpawner.activeSpots.length <= CIVILIAN_SPAWN_MAX_ACTIVE_SPOTS,
      "Never more than 2 active spawn spots simultaneously"
    );
    if (state.civilianSpawner.activeSpots.length === 2) {
      assert.notEqual(
        state.civilianSpawner.activeSpots[0].x,
        state.civilianSpawner.activeSpots[1].x,
        "Simultaneous active spawn spots are always distinct"
      );
    }
    if (state.civilianSpawner.totalSpawned >= CIVILIAN_GAME_HARD_CAP && state.civilianSpawner.activeSpots.length === 0) {
      break;
    }
  }
  assert.equal(state.civilianSpawner.totalSpawned, CIVILIAN_GAME_HARD_CAP, "Hard cap of 60 total civilians enforced");
  assert.equal(state.civilianSpawner.activeSpots.length, 0, "All active spots retire once 60 civilians have spawned");
  assert.ok(seenSpotIds.size >= 6, `Multiple 10-civilian spots rotated cleanly (saw ${seenSpotIds.size} spots)`);

  // Step 2000 more ticks after hard cap: zero extra spawns
  const beforeCapCheck = state.civilians.length;
  for (let t = 0; t < 2000; t++) stepSimulation(state, {});
  assert.equal(state.civilians.length, beforeCapCheck);
  assert.equal(state.civilianSpawner.totalSpawned, CIVILIAN_GAME_HARD_CAP);
});

test("Ambulance mechanics: capacity 8, always faces away from base, one-way outbound/reverse, line offboard & retire", () => {
  assert.equal(UNIT_CONFIG.ambulance.cabinCapacity, 8, "Ambulance capacity is 8");

  // 1. Allied ambulance packs 8 civilians at first spot and immediately reverses without visiting further spot
  const state = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  state.civilianSpawner = {
    activeSpots: [
      { id: "s1", x: -1823, rate: "medium", intervalTicks: 300, cooldownTicks: 999999, spawnedCount: 8, maxSpawns: 10 },
      { id: "s2", x: 1823, rate: "slow", intervalTicks: 600, cooldownTicks: 999999, spawnedCount: 8, maxSpawns: 10 }
    ],
    totalSpawned: 16,
    nextSpotId: 3
  };
  for (let i = 0; i < 8; i++) spawnCivilian(state, -1823, -1823);
  for (let i = 0; i < 4; i++) spawnCivilian(state, 1823, 1823);

  const amb = spawnGroundUnit(state, "allied", "ambulance", -2200);
  let sawFullReverse = false;
  let sawOffboardLine = false;
  let sawRescueEvent = false;
  let retired = false;

  for (let t = 0; t < 6000; t++) {
    stepSimulation(state, {});
    if (state.units.includes(amb)) {
      assert.equal(amb.dir, 1, "Allied ambulance ALWAYS faces away from base (+1), even when reversing");
      if (amb.returningToBase && amb.vx < 0) {
        sawFullReverse = true;
        assert.ok(amb.x < -1500, "Packed ambulance reverses back immediately instead of continuing to farthest spot +1823");
      }
    }
    if (state.offboardingCivilians.length > 0) {
      sawOffboardLine = true;
      assert.ok(state.offboardingCivilians.every((c) => c.dir === -1 && c.vx < 0), "Offboarding civilians run toward Allied HQ");
    }
    if (state.events.some((e) => e.type === "civilians_rescued" && e.by === "ambulance" && e.count === 8)) {
      sawRescueEvent = true;
    }
    if (state.events.some((e) => e.type === "ambulance_retired" && e.unitId === amb.id)) {
      retired = true;
      break;
    }
  }
  assert.equal(sawFullReverse, true);
  assert.equal(sawOffboardLine, true);
  assert.equal(sawRescueEvent, true, "All 8 civilians offboarded and counted in payout");
  assert.equal(retired, true, "Ambulance disappears after offboarding civilians (1-time use)");
  assert.equal(state.units.includes(amb), false);
  assert.equal(state.offboardingCivilians.length, 0);

  // 2. Partially loaded ambulance drives to farthest active spawn point (+1823), reverses straight back, and enemy ambulance faces -1
  const partState = createInitialState({ includePracticeTargets: false, includeCivilians: false });
  partState.civilianSpawner = {
    activeSpots: [
      { id: "s1", x: -1823, rate: "medium", intervalTicks: 300, cooldownTicks: 999999, spawnedCount: 2, maxSpawns: 10 },
      { id: "s2", x: 1823, rate: "slow", intervalTicks: 600, cooldownTicks: 999999, spawnedCount: 2, maxSpawns: 10 }
    ],
    totalSpawned: 4,
    nextSpotId: 3
  };
  spawnCivilian(partState, -1823, -1823);
  spawnCivilian(partState, 1823, 1823);
  const enemyAmb = spawnGroundUnit(partState, "enemy", "ambulance", 2200);
  let reachedFarthest = false;
  let enemyRetired = false;
  for (let t = 0; t < 15000; t++) {
    stepSimulation(partState, {});
    if (partState.units.includes(enemyAmb)) {
      assert.equal(enemyAmb.dir, -1, "Enemy ambulance ALWAYS faces away from base (-1)");
      if (enemyAmb.x <= -1823) reachedFarthest = true;
    }
    if (partState.events.some((e) => e.type === "ambulance_retired" && e.unitId === enemyAmb.id)) {
      enemyRetired = true;
      break;
    }
  }
  assert.equal(reachedFarthest, true, "Partially filled ambulance drives all the way to farthest active spawn point");
  assert.equal(enemyRetired, true, "Enemy ambulance retires at enemy base after offboarding");

  // 3. Network snapshot carries civilianSpawner and offboardingCivilians for client-side stepSimulation
  const snapState = createInitialState({ includePracticeTargets: false, includeCivilians: true });
  const hSnap = addPlayer(snapState, "p1", "allied", "heli");
  hSnap.x = BASES.allied.padCenterX;
  hSnap.y = 0;
  hSnap.passengers = ["infantry", "civilian", "civilian"];
  stepSimulation(snapState, { p1: {} });
  const snap = createNetworkSnapshot(snapState);
  assert.ok(snap.civilianSpawner && snap.civilianSpawner.activeSpots.length === 2);
  assert.equal(snap.offboardingCivilians.length, 2);
  assert.doesNotThrow(() => stepSimulation(snap, {}), "Snapshot supports full stepSimulation prediction");
});
