import {
  AIRCRAFT_CONFIG,
  AUTO_PRODUCTION_COLUMN_PAUSE_TICKS,
  AUTO_PRODUCTION_COLUMN_SIZE,
  AUTO_PRODUCTION_COOLDOWN_TICKS,
  AUTO_PRODUCTION_GATE_CLEARANCE,
  AUTO_PRODUCTION_PATTERN,
  BASE_INCOME_PER_SEC,
  BASES,
  BOT_AIRCRAFT_MODES,
  BUNKER_INCOME_PER_SEC,
  BUNKER_X_POSITIONS,
  BURST_FIRE_INTERVAL,
  BURST_MAX_TICKS,
  BURST_RECHARGE_DELAY,
  BURST_RECHARGE_RATE,
  CAMERA_CONFIG,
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
  DT,
  evaluateP47LandingSpeed,
  GRAVITY,
  GROUND_BEHAVIOR_CONFIG,
  GROUND_Y,
  HELI_BOT_CONFIG,
  HELI_MISSILE_BOOST_TICKS,
  HELI_MISSILE_DROP_TICKS,
  HELI_MISSILE_UNBOOSTED_DAMAGE_MULT,
  MATCH_MODES,
  MAX_X,
  MIN_X,
  MISSILE_FUEL_DISTANCE,
  P47_BOT_CONFIG,
  SLOW_FIRE_INTERVAL,
  SPECIAL_WEAPON_CIV_GOAL_BASE,
  SPECIAL_WEAPON_CIV_GOAL_MULTI_HELI,
  STRATEGIC_CONFIG,
  TICK_RATE,
  UNIT_CONFIG,
  VILLAGE_X_POSITIONS
} from "./constants.mjs";

export { evaluateP47LandingSpeed };

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function getWorldBounds(state) {
  return {
    minX: state?.worldBounds?.minX ?? MIN_X,
    maxX: state?.worldBounds?.maxX ?? MAX_X
  };
}

export function calculateCivilianPayout(count) {
  if (count <= 0) return 0;
  return 40 * count + 15 * count * count;
}

export function spawnCivilian(state, x, villageX = x) {
  const civ = {
    id: `civ_${state.nextEntityId++}`,
    x,
    y: GROUND_Y,
    vx: 0,
    dir: 1,
    hp: 20,
    state: "wave", // 'wave' | 'turn' | 'run'
    turnTimer: 0,
    animPhase: Math.random() * 4,
    targetExtractorId: null,
    villageX
  };
  state.civilians.push(civ);
  return civ;
}

function getHeliInfantryCount(player) {
  let count = 0;
  for (const p of player?.passengers || []) {
    if (p === "infantry") count += 1;
  }
  return count;
}

function getHeliCivilianCount(player) {
  let count = 0;
  for (const p of player?.passengers || []) {
    if (p === "civilian") count += 1;
  }
  return count;
}

function getHeliInfantryCapacity(player) {
  return Math.max(0, Math.floor(player?.cabinCapacity ?? AIRCRAFT_CONFIG.heli.cabinCapacity ?? 8));
}

function getHeliCivilianCapacity(player) {
  return Math.max(0, Math.floor(player?.civilianCapacity ?? AIRCRAFT_CONFIG.heli.civilianCapacity ?? 8));
}

function isHeliLandedStationary(player) {
  if (!player || player.aircraftType !== "heli") return false;
  return (player.y ?? 0) <= 0.5
    && Math.abs(player.vx ?? 0) <= 2
    && Math.abs(player.vy ?? 0) <= 2
    && (player.turnTimer || 0) <= 0;
}

function pickRandomCivilianSpawnX(excludeXs = []) {
  const candidates = CIVILIAN_SPAWN_X_POSITIONS.filter((x) => !excludeXs.includes(x));
  const pool = candidates.length > 0 ? candidates : CIVILIAN_SPAWN_X_POSITIONS;
  return pool[Math.floor(Math.random() * pool.length)];
}

function createCivilianSpawnSpot(state, x, initialSpawned = 0) {
  if (!state.civilianSpawner) {
    state.civilianSpawner = { activeSpots: [], totalSpawned: 0, nextSpotId: 1 };
  }
  const rate = Math.random() < 0.5 ? "slow" : "medium";
  const intervalTicks = CIVILIAN_SPAWN_INTERVALS[rate];
  return {
    id: `civspot_${state.civilianSpawner.nextSpotId++}`,
    x,
    rate,
    intervalTicks,
    cooldownTicks: intervalTicks,
    spawnedCount: initialSpawned,
    maxSpawns: CIVILIAN_SPAWN_PER_SPOT_TOTAL
  };
}

function initCivilianSpawner(state) {
  state.civilianSpawner = { activeSpots: [], totalSpawned: 0, nextSpotId: 1 };
  if (!state.includeCivilians) return;

  const { minX, maxX } = getWorldBounds(state);
  const preOffsets = [-60, -36, -12, 12, 36, 60];
  for (let s = 0; s < CIVILIAN_SPAWN_MAX_ACTIVE_SPOTS; s++) {
    if (state.civilianSpawner.totalSpawned >= CIVILIAN_GAME_HARD_CAP) break;
    const x = pickRandomCivilianSpawnX(state.civilianSpawner.activeSpots.map((spot) => spot.x));
    const initialCount = Math.min(
      CIVILIAN_SPAWN_INITIAL_PER_SPOT,
      CIVILIAN_GAME_HARD_CAP - state.civilianSpawner.totalSpawned
    );
    const spot = createCivilianSpawnSpot(state, x, initialCount);
    state.civilianSpawner.activeSpots.push(spot);
    for (let i = 0; i < initialCount; i++) {
      const offset = preOffsets[i % preOffsets.length];
      const cx = clamp(x + offset, minX + 60, maxX - 60);
      spawnCivilian(state, cx, x);
      state.civilianSpawner.totalSpawned += 1;
    }
  }
}

function updateCivilianSpawner(state) {
  if (!state.includeCivilians) return;
  if (!state.civilianSpawner) {
    state.civilianSpawner = { activeSpots: [], totalSpawned: 0, nextSpotId: 1 };
  }
  const spawner = state.civilianSpawner;
  if (spawner.totalSpawned >= CIVILIAN_GAME_HARD_CAP) {
    spawner.activeSpots = [];
    return;
  }

  const { minX, maxX } = getWorldBounds(state);
  for (let i = spawner.activeSpots.length - 1; i >= 0; i--) {
    const spot = spawner.activeSpots[i];
    spot.cooldownTicks -= 1;
    if (spot.cooldownTicks <= 0 && spot.spawnedCount < spot.maxSpawns && spawner.totalSpawned < CIVILIAN_GAME_HARD_CAP) {
      const cx = clamp(spot.x + (Math.random() * 130 - 65), minX + 60, maxX - 60);
      spawnCivilian(state, cx, spot.x);
      spot.spawnedCount += 1;
      spawner.totalSpawned += 1;
      spot.cooldownTicks = spot.intervalTicks;
    }
    if (spot.spawnedCount >= spot.maxSpawns) {
      spawner.activeSpots.splice(i, 1);
    }
  }

  if (spawner.totalSpawned >= CIVILIAN_GAME_HARD_CAP) {
    spawner.activeSpots = [];
    return;
  }

  while (spawner.activeSpots.length < CIVILIAN_SPAWN_MAX_ACTIVE_SPOTS) {
    const x = pickRandomCivilianSpawnX(spawner.activeSpots.map((s) => s.x));
    spawner.activeSpots.push(createCivilianSpawnSpot(state, x, 0));
  }
}

function startCivilianOffboard(state, { team, sourceX, count, by, playerId = null, unitId = null }) {
  if (!state.offboardingCivilians) state.offboardingCivilians = [];
  if (!count || count <= 0) return null;
  const batchId = `evac_${state.nextEntityId++}`;
  const homeHqX = state.hqs?.[team]?.x ?? BASES[team].hqX;
  const dirToHq = homeHqX >= sourceX ? 1 : -1;
  const awayFromHq = -dirToHq;
  for (let i = 0; i < count; i++) {
    state.offboardingCivilians.push({
      id: `offciv_${state.nextEntityId++}`,
      x: sourceX + i * 14 * awayFromHq,
      y: GROUND_Y,
      vx: dirToHq * 72,
      dir: dirToHq,
      state: "run",
      animPhase: (i * 0.7) % 4,
      team,
      targetX: homeHqX,
      batchId,
      batchTotal: count,
      by,
      playerId,
      unitId
    });
  }
  return batchId;
}

function updateOffboardingCivilians(state) {
  if (!state.offboardingCivilians || state.offboardingCivilians.length === 0) return;
  for (let i = state.offboardingCivilians.length - 1; i >= 0; i--) {
    const c = state.offboardingCivilians[i];
    c.animPhase += DT * 6;
    const dx = c.targetX - c.x;
    if (Math.abs(dx) > 45) {
      c.dir = dx >= 0 ? 1 : -1;
      c.vx = c.dir * 72;
      c.x += c.vx * DT;
    } else {
      state.offboardingCivilians.splice(i, 1);
      const batchRemaining = state.offboardingCivilians.some((other) => other.batchId === c.batchId);
      if (!batchRemaining) {
        const payout = calculateCivilianPayout(c.batchTotal);
        state.teamFunds[c.team] += payout;
        const tStats = ensureTeamStats(state, c.team);
        tStats.civiliansRescued += c.batchTotal;
        tStats.fundsEarned += payout;
        state.events.push({
          type: "civilians_rescued",
          by: c.by,
          ...(c.playerId ? { playerId: c.playerId } : {}),
          ...(c.unitId ? { unitId: c.unitId } : {}),
          team: c.team,
          count: c.batchTotal,
          payout,
          tick: state.tick
        });
        checkCivilianSpecialUnlock(state, c.team);
      }
    }
  }
}

function resolveUnitConfig(unitKeyOrId) {
  const map = {
    "1": UNIT_CONFIG.infantry,
    infantry: UNIT_CONFIG.infantry,
    "2": UNIT_CONFIG.aa_truck,
    aa_truck: UNIT_CONFIG.aa_truck,
    aa_flak_truck: UNIT_CONFIG.aa_truck,
    "3": UNIT_CONFIG.mbt,
    mbt: UNIT_CONFIG.mbt,
    main_battle_tank: UNIT_CONFIG.mbt,
    "4": UNIT_CONFIG.howitzer,
    howitzer: UNIT_CONFIG.howitzer,
    self_propelled_howitzer: UNIT_CONFIG.howitzer,
    "5": UNIT_CONFIG.ambulance,
    ambulance: UNIT_CONFIG.ambulance,
    "6": UNIT_CONFIG.supply_truck,
    supply_truck: UNIT_CONFIG.supply_truck
  };
  return map[String(unitKeyOrId)] || null;
}

export function getGroundUnitHitbox(kind) {
  if (kind === "infantry") return { hitW: 26, hitH: 30 };
  if (kind === "self_propelled_howitzer") return { hitW: 64, hitH: 54 };
  return { hitW: 52, hitH: 54 };
}

export function getGroundUnitSpeedMultiplier(unit) {
  if (!GROUND_BEHAVIOR_CONFIG.damageDegradationEnabled) return 1;
  const maxHp = Math.max(1, unit?.maxHp ?? 40);
  const hp = clamp(unit?.hp ?? maxHp, 0, maxHp);
  if (hp >= maxHp) return 1;
  const minFactor = clamp(GROUND_BEHAVIOR_CONFIG.minDamagedSpeedFactor, 0.05, 1);
  return minFactor + (1 - minFactor) * (hp / maxHp);
}

export function getGroundUnitFireCooldown(baseCooldown, unit) {
  if (!GROUND_BEHAVIOR_CONFIG.damageDegradationEnabled) return baseCooldown;
  const maxHp = Math.max(1, unit?.maxHp ?? 40);
  const hp = clamp(unit?.hp ?? maxHp, 0, maxHp);
  if (hp >= maxHp) return baseCooldown;
  const maxMult = Math.max(1, GROUND_BEHAVIOR_CONFIG.maxDamagedCooldownMult);
  if (maxMult <= 1) return baseCooldown;
  const damageRatio = 1 - hp / maxHp;
  const mult = 1 + damageRatio * (maxMult - 1);
  return Math.max(baseCooldown + 1, Math.round(baseCooldown * mult));
}

export function solveInterceptTime(rx, ry, vx, vy, speed) {
  const c = rx * rx + ry * ry;
  if (c <= 1e-6) return 0.001;
  const a = vx * vx + vy * vy - speed * speed;
  const b = 2 * (rx * vx + ry * vy);
  if (Math.abs(a) < 1e-6) {
    if (Math.abs(b) < 1e-6) return null;
    const t = -c / b;
    return t > 0 && Number.isFinite(t) ? t : null;
  }
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);
  let best = null;
  if (t1 > 0 && Number.isFinite(t1)) best = t1;
  if (t2 > 0 && Number.isFinite(t2) && (best === null || t2 < best)) best = t2;
  return best;
}

export function planSamInterception(originX, originY, target, track = null, opts = {}) {
  const aaCfg = UNIT_CONFIG.aa_truck;
  const samSpeeds = opts.samSpeeds || aaCfg.samSpeeds;
  const visualRange = opts.visualRange ?? aaCfg.visualRange;
  const maxFlightTime = opts.maxFlightTime ?? aaCfg.samMaxFlightTime;

  const rx = target.x - originX;
  const ry = target.y - originY;
  const dist = Math.hypot(rx, ry);
  if (dist > visualRange || target.y <= 15) return null;

  const tvx = target.vx ?? target.ref?.vx ?? 0;
  const tvy = target.vy ?? target.ref?.vy ?? 0;
  const targetSpeed = Math.hypot(tvx, tvy);
  const radialSpeed = dist > 1 ? (rx * tvx + ry * tvy) / dist : 0;
  const accelMag = track && track.ticks >= 4 ? Math.hypot(track.ax || 0, track.ay || 0) : 0;
  const isTurning = Boolean(target.ref?.turnTimer > 0);

  const evalProfile = (profile) => {
    const speed = samSpeeds[profile];
    if (!speed) return null;
    let t = solveInterceptTime(rx, ry, tvx, tvy, speed);
    if (t === null || t > maxFlightTime) return null;

    let predX = target.x + tvx * t;
    let predY = target.y + tvy * t;
    if (track && track.ticks >= 4 && (Math.abs(track.ax || 0) > 10 || Math.abs(track.ay || 0) > 10)) {
      const tAcc = Math.min(t, 0.8);
      predX += 0.5 * (track.ax || 0) * 0.35 * tAcc * tAcc;
      predY += 0.5 * (track.ay || 0) * 0.35 * tAcc * tAcc;
      const tRefined = Math.hypot(predX - originX, predY - originY) / speed;
      if (tRefined > maxFlightTime) return null;
      t = tRefined;
    }

    if (predY < 8 || predY > CEILING_Y + 60 || predX < MIN_X || predX > MAX_X) return null;
    const dx = predX - originX;
    const dy = predY - originY;
    const interceptDist = Math.hypot(dx, dy);
    if (interceptDist > visualRange * 1.65) return null;
    const len = Math.max(1, interceptDist);
    return {
      profile,
      speed,
      t,
      predictedX: predX,
      predictedY: predY,
      vx: (dx / len) * speed,
      vy: (dy / len) * speed,
      interceptDist
    };
  };

  if (opts.damaged) {
    return evalProfile("slow");
  }

  const slowSol = evalProfile("slow");
  const medSol = evalProfile("medium");
  const fastSol = evalProfile("fast");

  if (slowSol && targetSpeed <= 175 && radialSpeed <= 60 && accelMag <= 90 && !isTurning && slowSol.t <= 1.55) {
    return slowSol;
  }
  if (medSol && targetSpeed <= 400 && radialSpeed <= 160 && accelMag <= 160 && !isTurning && medSol.t <= 1.45) {
    return medSol;
  }
  return fastSol || medSol || slowSol || null;
}

export function setAutoProduction(state, team, enabled) {
  if (team !== "allied" && team !== "enemy") return false;
  if (!state.autoProduction) state.autoProduction = { allied: false, enemy: false };
  if (!state.autoProdCooldown) state.autoProdCooldown = { allied: 0, enemy: 0 };
  if (!state.autoProdCounter) state.autoProdCounter = { allied: 0, enemy: 0 };
  state.autoProduction[team] = Boolean(enabled);
  state.events.push({
    type: "auto_production_toggled",
    team,
    enabled: state.autoProduction[team],
    tick: state.tick
  });
  return state.autoProduction[team];
}

function createTeamAutoProdState() {
  return {
    lastUnitId: null,
    columnCount: 0,
    pauseTicks: 0,
    cooldownTicks: 0,
    patternIndex: 0,
    gateStallTicks: 0
  };
}

function createTeamSpecialWeaponState() {
  return {
    available: 0,
    earnedCount: 0,
    civilianEarned: false,
    accuracyEarned: false
  };
}

function ensureSpecialWeapons(state, team) {
  if (!state.specialWeapons) {
    state.specialWeapons = {
      allied: createTeamSpecialWeaponState(),
      enemy: createTeamSpecialWeaponState()
    };
  }
  if (!state.specialWeapons[team]) {
    state.specialWeapons[team] = createTeamSpecialWeaponState();
  }
  return state.specialWeapons[team];
}

export function getCivilianSpecialGoal(state, team) {
  const heliCount = Object.values(state.players || {}).filter(
    (p) => p.team === team && p.aircraftType === "heli"
  ).length;
  return heliCount > 1 ? SPECIAL_WEAPON_CIV_GOAL_MULTI_HELI : SPECIAL_WEAPON_CIV_GOAL_BASE;
}

function grantSpecialWeapon(state, team, reason, meta = {}) {
  const sw = ensureSpecialWeapons(state, team);
  if (sw.earnedCount >= 2) return false;
  if (reason === "civilians" && sw.civilianEarned) return false;
  if (reason === "accuracy" && sw.accuracyEarned) return false;

  if (reason === "civilians") sw.civilianEarned = true;
  else if (reason === "accuracy") sw.accuracyEarned = true;
  else return false;

  sw.available += 1;
  sw.earnedCount += 1;
  state.events.push({
    type: "special_weapon_unlocked",
    team,
    reason,
    available: sw.available,
    earnedCount: sw.earnedCount,
    ...meta,
    tick: state.tick
  });
  return true;
}

function checkCivilianSpecialUnlock(state, team) {
  const rescued = ensureTeamStats(state, team).civiliansRescued || 0;
  const goal = getCivilianSpecialGoal(state, team);
  if (rescued >= goal) {
    return grantSpecialWeapon(state, team, "civilians", { rescued, goal });
  }
  return false;
}

function resetPlayerRaidAccuracy(player) {
  const cfg = AIRCRAFT_CONFIG[player.aircraftType] || AIRCRAFT_CONFIG.heli;
  player.raidId = (player.raidId || 0) + 1;
  player.raidShotsFired = 0;
  player.raidHits = 0;
  player.raidRequiredShots = cfg.maxSecondary;
  player.raidFailed = false;
}

function recordSecondaryGroundUnitHit(state, pr) {
  if (!pr.isPlayerSecondary || pr.scoredGroundUnitHit) return;
  pr.scoredGroundUnitHit = true;
  const owner = state.players[pr.ownerId];
  if (!owner || owner.raidId !== pr.raidId || owner.raidFailed) return;
  owner.raidHits = (owner.raidHits || 0) + 1;
  if (owner.raidHits >= (owner.raidRequiredShots || AIRCRAFT_CONFIG[owner.aircraftType]?.maxSecondary || 8)) {
    grantSpecialWeapon(state, owner.team, "accuracy", {
      playerId: owner.id,
      hits: owner.raidHits,
      required: owner.raidRequiredShots
    });
  }
}

export function createInitialState(opts = {}) {
  const bunkers = BUNKER_X_POSITIONS.map((x, idx) => ({
    id: `bunker_${idx}`,
    x,
    y: GROUND_Y,
    owner: "neutral", // 'neutral' | 'allied' | 'enemy'
    hp: DEFENSE_CONFIG.bunker.maxHp,
    maxHp: DEFENSE_CONFIG.bunker.maxHp,
    captureProgress: 0,
    fireCooldown: 0
  }));

  // Phase 1 sandbox ground practice targets (so shooting, bombing & paratrooper capture feel alive right away)
  const targets = opts.includePracticeTargets === false ? [] : [
    { id: "tgt_mbt_1", kind: "main_battle_tank", team: "enemy", x: 1100, y: 0, vx: -28, minX: 700, maxX: 2500, hp: 650, maxHp: 650, dir: -1, respawnTimer: 0 },
    { id: "tgt_sph_1", kind: "self_propelled_howitzer", team: "enemy", x: 2400, y: 0, vx: -18, minX: 1600, maxX: 3300, hp: 1000, maxHp: 1000, dir: -1, respawnTimer: 0 },
    { id: "tgt_aa_1", kind: "aa_flak_truck", team: "enemy", x: -950, y: 0, vx: 32, minX: -2200, maxX: -450, hp: 140, maxHp: 140, dir: 1, respawnTimer: 0 }
  ];

  const matchMode = MATCH_MODES[opts.matchMode] ? opts.matchMode : "1v1";
  const botsEnabled = Boolean(opts.botsEnabled);
  const botAircraft = BOT_AIRCRAFT_MODES.includes(opts.botAircraft) ? opts.botAircraft : "auto";
  const phase = opts.phase === "lobby" ? "lobby" : "playing";
  let autoProduction;
  if (opts.autoProduction && typeof opts.autoProduction === "object") {
    autoProduction = {
      allied: Boolean(opts.autoProduction.allied),
      enemy: Boolean(opts.autoProduction.enemy)
    };
  } else {
    const def = Boolean(opts.autoProduction);
    autoProduction = { allied: def, enemy: def };
  }

  const state = {
    tick: 0,
    time: 0,
    phase,
    roomId: opts.roomId || "ALPHA",
    winner: null,
    matchMode,
    botsEnabled,
    botAircraft,
    autoProduction,
    autoProdCooldown: { allied: 0, enemy: 0 },
    autoProdCounter: { allied: 0, enemy: 0 },
    autoProdState: {
      allied: createTeamAutoProdState(),
      enemy: createTeamAutoProdState()
    },
    specialWeapons: {
      allied: createTeamSpecialWeaponState(),
      enemy: createTeamSpecialWeaponState()
    },
    botThinkCooldown: { allied: 0, enemy: 0 },
    stats: {
      allied: { unitsBought: 0, civiliansRescued: 0, bunkersCaptured: 0, fundsEarned: 500 },
      enemy: { unitsBought: 0, civiliansRescued: 0, bunkersCaptured: 0, fundsEarned: 500 }
    },
    includeCivilians: opts.includeCivilians !== false,
    teamFunds: {
      allied: 500,
      enemy: 500
    },
    hqs: {
      allied: { team: "allied", x: BASES.allied.hqX, hp: BASES.allied.maxHp, maxHp: BASES.allied.maxHp },
      enemy: { team: "enemy", x: BASES.enemy.hqX, hp: BASES.enemy.maxHp, maxHp: BASES.enemy.maxHp }
    },
    baseAa: {
      allied: { flakCooldown: 0, samCooldown: 0 },
      enemy: { flakCooldown: 0, samCooldown: 0 }
    },
    players: {},
    bunkers,
    units: [],
    civilians: [],
    offboardingCivilians: [],
    civilianSpawner: { activeSpots: [], totalSpawned: 0, nextSpotId: 1 },
    b52s: [],
    v2s: [],
    projectiles: [],
    paratroopers: [],
    flares: [],
    targets,
    events: [],
    nextEntityId: 1
  };

  initCivilianSpawner(state);

  if (state.botsEnabled) {
    syncBotPlayers(state);
  }

  return state;
}

export function getBaseSpawnX(team, aircraftType = "heli") {
  const base = BASES[team] || BASES.allied;
  return aircraftType === "p47" ? base.stripSpawnX : base.padCenterX;
}

export function createPlayer(id, team = "allied", aircraftType = "heli", opts = {}) {
  const cfg = AIRCRAFT_CONFIG[aircraftType];
  const dir = team === "allied" ? 1 : -1;
  return {
    id,
    team,
    aircraftType,
    isBot: Boolean(opts.isBot),
    callsign: opts.callsign || id.toUpperCase(),
    ready: Boolean(opts.ready),
    x: getBaseSpawnX(team, aircraftType),
    y: 0,
    vx: 0,
    vy: 0,
    speed: 0,
    stallVy: 0,
    dir,
    pitch: 0,
    hp: cfg.maxHp,
    maxHp: cfg.maxHp,
    secondaryAmmo: cfg.maxSecondary,
    maxSecondary: cfg.maxSecondary,
    raidId: 1,
    raidShotsFired: 0,
    raidHits: 0,
    raidRequiredShots: cfg.maxSecondary,
    raidFailed: false,
    // Start Helicopter with 4 paratroopers loaded so E-drop is immediately testable
    passengers: aircraftType === "heli" ? ["infantry", "infantry", "infantry", "infantry"] : [],
    cabinCapacity: cfg.cabinCapacity,
    civilianCapacity: cfg.civilianCapacity ?? 0,
    landedAtBase: true,
    inServiceZone: aircraftType === "heli",
    alive: true,
    crashing: false,
    crashSlideTicks: 0,
    respawnTicks: 0,

    // Primary Burst-Fire Reservoir state (60 Hz ticks)
    burstReservoir: BURST_MAX_TICKS,
    primaryCooldown: 0,
    primaryIdleTicks: 0,
    secondaryCooldown: 0,
    resupplyTicks: 0,

    // Animation & turnaround state
    turnTimer: 0,
    turnDuration: cfg.turnDuration,
    turnStartDir: dir,
    turnStartSpeed: 0,
    turnHoldProgress: 0,
    turnFromWindup: false,
    throttle: 0,
    aoa: 0,
    liftRatio: 1,
    airborneTime: 0,
    wavePhase: 0,
    rotorPhase: 0,
    throttleOffTime: 0,
    effectivePitch: 0,
    prevHInput: 0,
    oppHoldTime: 0,

    // Phase 2 tactical alerts & V2 control
    samWarningTicks: 0,
    aaWarningTicks: 0,
    controllingV2Id: null,
    botAi: null
  };
}

function ensureTeamStats(state, team) {
  if (!state.stats) {
    state.stats = {
      allied: { unitsBought: 0, civiliansRescued: 0, bunkersCaptured: 0, fundsEarned: 500 },
      enemy: { unitsBought: 0, civiliansRescued: 0, bunkersCaptured: 0, fundsEarned: 500 }
    };
  }
  if (!state.stats[team]) {
    state.stats[team] = { unitsBought: 0, civiliansRescued: 0, bunkersCaptured: 0, fundsEarned: 500 };
  }
  return state.stats[team];
}

export function syncBotPlayers(state) {
  const modeCfg = MATCH_MODES[state.matchMode] || MATCH_MODES["1v1"];
  const teamSize = modeCfg.teamSize;
  const botChoice = BOT_AIRCRAFT_MODES.includes(state.botAircraft) ? state.botAircraft : "auto";

  if (!state.botsEnabled) {
    for (const [id, p] of Object.entries(state.players)) {
      if (p.isBot) delete state.players[id];
    }
    return;
  }

  for (const team of ["allied", "enemy"]) {
    const humanCount = Object.values(state.players).filter((p) => !p.isBot && p.team === team).length;
    const desiredBots = Math.max(0, teamSize - humanCount);
    const existingBots = Object.values(state.players).filter((p) => p.isBot && p.team === team);

    while (existingBots.length > desiredBots) {
      const rem = existingBots.pop();
      delete state.players[rem.id];
    }

    const resolveBotCraft = (slotIdx) => {
      if (botChoice === "heli" || botChoice === "p47") return botChoice;
      return humanCount === 0
        ? (slotIdx % 2 === 1 ? "heli" : "p47")
        : (slotIdx % 2 === 1 ? "p47" : "heli");
    };

    if (state.phase === "lobby") {
      existingBots.forEach((bot, arrIdx) => {
        const matchIdx = /^bot_(?:allied|enemy)_(\d+)$/.exec(bot.id);
        const slotIdx = matchIdx ? Number(matchIdx[1]) : arrIdx + 1;
        const desiredType = resolveBotCraft(slotIdx);
        if (bot.aircraftType !== desiredType) {
          const replaced = createPlayer(bot.id, team, desiredType, { isBot: true, callsign: bot.callsign });
          state.players[bot.id] = replaced;
          existingBots[arrIdx] = replaced;
        }
      });
    }

    let idx = 1;
    while (existingBots.length < desiredBots) {
      const botId = `bot_${team}_${idx}`;
      if (!state.players[botId]) {
        const aircraftType = resolveBotCraft(idx);
        const callsign = `${team === "allied" ? "ALLY" : "ENEMY"}-${idx}`;
        const bot = createPlayer(botId, team, aircraftType, { isBot: true, callsign });
        state.players[botId] = bot;
        existingBots.push(bot);
      }
      idx += 1;
    }
  }
}

export function configureMatch(state, opts = {}) {
  if (opts.matchMode && MATCH_MODES[opts.matchMode]) {
    state.matchMode = opts.matchMode;
  }
  if (typeof opts.botsEnabled === "boolean") {
    state.botsEnabled = opts.botsEnabled;
  }
  if (state.phase === "lobby" && opts.botAircraft && BOT_AIRCRAFT_MODES.includes(opts.botAircraft)) {
    state.botAircraft = opts.botAircraft;
  }
  if (opts.autoProduction && typeof opts.autoProduction === "object") {
    if (!state.autoProduction) state.autoProduction = { allied: false, enemy: false };
    if (typeof opts.autoProduction.allied === "boolean") state.autoProduction.allied = opts.autoProduction.allied;
    if (typeof opts.autoProduction.enemy === "boolean") state.autoProduction.enemy = opts.autoProduction.enemy;
  }
  syncBotPlayers(state);
  state.events.push({
    type: "match_configured",
    matchMode: state.matchMode,
    botsEnabled: state.botsEnabled,
    botAircraft: state.botAircraft || "auto",
    tick: state.tick
  });
  return { matchMode: state.matchMode, botsEnabled: state.botsEnabled, botAircraft: state.botAircraft || "auto" };
}

export function resetMatch(state, opts = {}) {
  state.tick = 0;
  state.time = 0;
  state.winner = null;
  if (opts.matchMode && MATCH_MODES[opts.matchMode]) {
    state.matchMode = opts.matchMode;
  }
  if (typeof opts.botsEnabled === "boolean") {
    state.botsEnabled = opts.botsEnabled;
  }
  if (state.phase === "lobby" && opts.botAircraft && BOT_AIRCRAFT_MODES.includes(opts.botAircraft)) {
    state.botAircraft = opts.botAircraft;
  } else if (!BOT_AIRCRAFT_MODES.includes(state.botAircraft)) {
    state.botAircraft = "auto";
  }
  if (opts.autoProduction && typeof opts.autoProduction === "object") {
    state.autoProduction = {
      allied: Boolean(opts.autoProduction.allied),
      enemy: Boolean(opts.autoProduction.enemy)
    };
  } else if (typeof opts.autoProduction === "boolean") {
    state.autoProduction = { allied: opts.autoProduction, enemy: opts.autoProduction };
  } else if (!state.autoProduction) {
    state.autoProduction = { allied: false, enemy: false };
  }
  state.autoProdCooldown = { allied: 0, enemy: 0 };
  state.autoProdCounter = { allied: 0, enemy: 0 };
  state.autoProdState = {
    allied: createTeamAutoProdState(),
    enemy: createTeamAutoProdState()
  };
  state.specialWeapons = {
    allied: createTeamSpecialWeaponState(),
    enemy: createTeamSpecialWeaponState()
  };
  state.botThinkCooldown = { allied: 0, enemy: 0 };
  state.stats = {
    allied: { unitsBought: 0, civiliansRescued: 0, bunkersCaptured: 0, fundsEarned: 500 },
    enemy: { unitsBought: 0, civiliansRescued: 0, bunkersCaptured: 0, fundsEarned: 500 }
  };
  state.teamFunds = { allied: 500, enemy: 500 };
  state.hqs = {
    allied: { team: "allied", x: BASES.allied.hqX, hp: BASES.allied.maxHp, maxHp: BASES.allied.maxHp },
    enemy: { team: "enemy", x: BASES.enemy.hqX, hp: BASES.enemy.maxHp, maxHp: BASES.enemy.maxHp }
  };
  state.baseAa = {
    allied: { flakCooldown: 0, samCooldown: 0 },
    enemy: { flakCooldown: 0, samCooldown: 0 }
  };
  state.bunkers = BUNKER_X_POSITIONS.map((x, idx) => ({
    id: `bunker_${idx}`,
    x,
    y: GROUND_Y,
    owner: "neutral",
    hp: DEFENSE_CONFIG.bunker.maxHp,
    maxHp: DEFENSE_CONFIG.bunker.maxHp,
    captureProgress: 0,
    fireCooldown: 0
  }));
  state.units = [];
  state.civilians = [];
  state.offboardingCivilians = [];
  state.b52s = [];
  state.v2s = [];
  state.projectiles = [];
  state.paratroopers = [];
  state.flares = [];
  state.events = [];

  const includeCivilians = opts.includeCivilians !== undefined ? opts.includeCivilians : state.includeCivilians;
  state.includeCivilians = includeCivilians !== false;
  initCivilianSpawner(state);

  for (const [id, existing] of Object.entries(state.players)) {
    if (existing.isBot) {
      delete state.players[id];
    } else {
      state.players[id] = createPlayer(id, existing.team, existing.aircraftType, {
        isBot: false,
        callsign: existing.callsign
      });
    }
  }
  syncBotPlayers(state);
  state.events.push({ type: "match_reset", tick: state.tick });
  return state;
}

export function setPlayerLobbyChoice(state, playerId, choice = {}) {
  const existing = state.players[playerId];
  if (!existing || existing.isBot) return null;

  const nextTeam = (choice.team === "allied" || choice.team === "enemy") ? choice.team : existing.team;
  const nextAircraft = AIRCRAFT_CONFIG[choice.aircraftType] ? choice.aircraftType : existing.aircraftType;
  const nextCallsign = typeof choice.callsign === "string" && choice.callsign.trim()
    ? choice.callsign.trim().slice(0, 12).toUpperCase()
    : existing.callsign;
  const nextReady = typeof choice.ready === "boolean" ? choice.ready : existing.ready;

  state.players[playerId] = createPlayer(playerId, nextTeam, nextAircraft, {
    isBot: false,
    callsign: nextCallsign,
    ready: nextReady
  });
  syncBotPlayers(state);
  state.events.push({
    type: "lobby_updated",
    playerId,
    team: nextTeam,
    aircraftType: nextAircraft,
    callsign: nextCallsign,
    ready: nextReady,
    tick: state.tick
  });
  return state.players[playerId];
}

export function startMatch(state, opts = {}) {
  resetMatch(state, opts);
  state.phase = "playing";
  state.events.push({
    type: "match_started",
    matchMode: state.matchMode,
    botsEnabled: state.botsEnabled,
    tick: state.tick
  });
  return state;
}

export function returnToLobby(state) {
  resetMatch(state);
  state.phase = "lobby";
  for (const p of Object.values(state.players)) {
    if (!p.isBot) p.ready = false;
  }
  state.events.push({ type: "returned_to_lobby", tick: state.tick });
  return state;
}

export function addPlayer(state, id, team = "allied", aircraftType = "heli", opts = {}) {
  const p = createPlayer(id, team, aircraftType, opts);
  state.players[id] = p;
  return p;
}

export function removePlayer(state, id) {
  delete state.players[id];
}

export function isOnFriendlyPad(player) {
  const base = BASES[player.team];
  if (player.aircraftType === "p47") {
    return player.x >= base.stripMinX && player.x <= base.stripMaxX && player.y <= 3;
  }
  return player.x >= base.padMinX && player.x <= base.padMaxX && player.y <= 3;
}

export function isOnFriendlyServiceZone(player) {
  const base = BASES[player.team];
  if (player.aircraftType === "p47") {
    return player.x >= base.serviceMinX && player.x <= base.serviceMaxX && player.y <= 3;
  }
  return player.x >= base.padMinX && player.x <= base.padMaxX && player.y <= 3;
}

export function updateP47Config(patch = {}) {
  if (!patch || typeof patch !== "object") {
    return { ...AIRCRAFT_CONFIG.p47 };
  }
  if (patch.reset) {
    Object.assign(AIRCRAFT_CONFIG.p47, DEFAULT_P47_CONFIG);
  }
  for (const [key, rawVal] of Object.entries(patch)) {
    if (!(key in DEFAULT_P47_CONFIG)) continue;
    if (typeof DEFAULT_P47_CONFIG[key] === "number") {
      const num = Number(rawVal);
      if (Number.isFinite(num)) {
        AIRCRAFT_CONFIG.p47[key] = num;
      }
    } else if (typeof DEFAULT_P47_CONFIG[key] === "boolean") {
      AIRCRAFT_CONFIG.p47[key] = Boolean(rawVal);
    }
  }
  if ("bombDamage" in patch && !("secondaryDamage" in patch)) {
    AIRCRAFT_CONFIG.p47.secondaryDamage = AIRCRAFT_CONFIG.p47.bombDamage;
  } else if ("secondaryDamage" in patch && !("bombDamage" in patch)) {
    AIRCRAFT_CONFIG.p47.bombDamage = AIRCRAFT_CONFIG.p47.secondaryDamage;
  }
  return { ...AIRCRAFT_CONFIG.p47 };
}

export function updateHeliConfig(patch = {}) {
  if (!patch || typeof patch !== "object") {
    return { ...AIRCRAFT_CONFIG.heli };
  }
  if (patch.reset) {
    Object.assign(AIRCRAFT_CONFIG.heli, DEFAULT_HELI_CONFIG);
  }
  for (const [key, rawVal] of Object.entries(patch)) {
    if (!(key in DEFAULT_HELI_CONFIG)) continue;
    if (typeof DEFAULT_HELI_CONFIG[key] === "number") {
      const num = Number(rawVal);
      if (Number.isFinite(num)) {
        AIRCRAFT_CONFIG.heli[key] = num;
      }
    }
  }
  if ("missileDamage" in patch && !("secondaryDamage" in patch)) {
    AIRCRAFT_CONFIG.heli.secondaryDamage = AIRCRAFT_CONFIG.heli.missileDamage;
  } else if ("secondaryDamage" in patch && !("missileDamage" in patch)) {
    AIRCRAFT_CONFIG.heli.missileDamage = AIRCRAFT_CONFIG.heli.secondaryDamage;
  }
  return { ...AIRCRAFT_CONFIG.heli };
}

export function updateCameraConfig(patch = {}) {
  if (!patch || typeof patch !== "object") {
    return { ...CAMERA_CONFIG };
  }
  if (patch.reset) {
    Object.assign(CAMERA_CONFIG, DEFAULT_CAMERA_CONFIG);
  }
  for (const [key, rawVal] of Object.entries(patch)) {
    if (!(key in DEFAULT_CAMERA_CONFIG)) continue;
    if (typeof DEFAULT_CAMERA_CONFIG[key] === "number") {
      const num = Number(rawVal);
      if (Number.isFinite(num)) {
        CAMERA_CONFIG[key] = num;
      }
    }
  }
  return { ...CAMERA_CONFIG };
}

function cloneUnitConfig(cfg) {
  return {
    ...cfg,
    ...(cfg.samSpeeds ? { samSpeeds: { ...cfg.samSpeeds } } : {})
  };
}

export function getGroundConfigSnapshot() {
  const units = {};
  for (const [id, cfg] of Object.entries(UNIT_CONFIG)) {
    units[id] = cloneUnitConfig(cfg);
  }
  return {
    units,
    behavior: { ...GROUND_BEHAVIOR_CONFIG },
    bunker: { ...DEFENSE_CONFIG.bunker }
  };
}

function applyCheckedGroundPatch(target, defaults, patch) {
  if (!patch || typeof patch !== "object") return;
  for (const [key, rawVal] of Object.entries(patch)) {
    if (!(key in defaults)) continue;
    const defVal = defaults[key];
    if (typeof defVal === "number") {
      const num = Number(rawVal);
      if (Number.isFinite(num)) target[key] = num;
    } else if (typeof defVal === "boolean") {
      if (typeof rawVal === "boolean") target[key] = rawVal;
      else if (rawVal === "true" || rawVal === "false") target[key] = rawVal === "true";
    } else if (key === "samSpeeds" && rawVal && typeof rawVal === "object" && target.samSpeeds && defVal) {
      for (const profile of ["slow", "medium", "fast"]) {
        if (profile in rawVal && typeof defVal[profile] === "number") {
          const num = Number(rawVal[profile]);
          if (Number.isFinite(num)) target.samSpeeds[profile] = num;
        }
      }
    }
  }
}

export function updateGroundConfig(patch = {}) {
  if (!patch || typeof patch !== "object") {
    return getGroundConfigSnapshot();
  }
  if (patch.reset) {
    for (const [id, defCfg] of Object.entries(DEFAULT_UNIT_CONFIG)) {
      Object.assign(UNIT_CONFIG[id], cloneUnitConfig(defCfg));
    }
    Object.assign(GROUND_BEHAVIOR_CONFIG, DEFAULT_GROUND_BEHAVIOR_CONFIG);
    Object.assign(DEFENSE_CONFIG.bunker, DEFAULT_BUNKER_CONFIG);
    return getGroundConfigSnapshot();
  }
  if (patch.resetUnit && DEFAULT_UNIT_CONFIG[patch.resetUnit] && UNIT_CONFIG[patch.resetUnit]) {
    Object.assign(UNIT_CONFIG[patch.resetUnit], cloneUnitConfig(DEFAULT_UNIT_CONFIG[patch.resetUnit]));
  }
  if (patch.resetBehavior) {
    Object.assign(GROUND_BEHAVIOR_CONFIG, DEFAULT_GROUND_BEHAVIOR_CONFIG);
  }
  if (patch.resetBunker) {
    Object.assign(DEFENSE_CONFIG.bunker, DEFAULT_BUNKER_CONFIG);
  }
  if (patch.units && typeof patch.units === "object") {
    for (const [unitId, unitPatch] of Object.entries(patch.units)) {
      if (!DEFAULT_UNIT_CONFIG[unitId] || !UNIT_CONFIG[unitId]) continue;
      const target = UNIT_CONFIG[unitId];
      const def = DEFAULT_UNIT_CONFIG[unitId];
      applyCheckedGroundPatch(target, def, unitPatch);
      if (unitPatch && typeof unitPatch === "object") {
        if ("maxHp" in unitPatch && !("hp" in unitPatch)) {
          target.hp = target.maxHp;
        } else if ("hp" in unitPatch && !("maxHp" in unitPatch)) {
          target.maxHp = target.hp;
        }
        if (unitId === "aa_truck") {
          if ("visualRange" in unitPatch && !("samRange" in unitPatch)) {
            target.samRange = target.visualRange;
          } else if ("samRange" in unitPatch && !("visualRange" in unitPatch)) {
            target.visualRange = target.samRange;
          }
        }
      }
    }
  }
  if (patch.behavior) {
    applyCheckedGroundPatch(GROUND_BEHAVIOR_CONFIG, DEFAULT_GROUND_BEHAVIOR_CONFIG, patch.behavior);
  }
  if (patch.bunker) {
    applyCheckedGroundPatch(DEFENSE_CONFIG.bunker, DEFAULT_BUNKER_CONFIG, patch.bunker);
  }
  return getGroundConfigSnapshot();
}

export function spawnPlayerP47Test(state, playerId, mode = "air") {
  const player = state.players[playerId];
  if (!player) return false;
  const base = BASES[player.team];
  const cfg = AIRCRAFT_CONFIG.p47;
  const dir = player.team === "allied" ? 1 : -1;

  player.aircraftType = "p47";
  player.maxHp = cfg.maxHp;
  player.hp = cfg.maxHp;
  player.secondaryAmmo = cfg.maxSecondary;
  player.maxSecondary = cfg.maxSecondary;
  resetPlayerRaidAccuracy(player);
  player.cabinCapacity = cfg.cabinCapacity;
  player.civilianCapacity = cfg.civilianCapacity ?? 0;
  player.passengers = [];
  player.alive = true;
  player.crashing = false;
  player.crashSlideTicks = 0;
  player.respawnTicks = 0;
  player.turnTimer = 0;
  player.turnDuration = cfg.turnDuration;
  player.dir = dir;
  player.turnStartDir = dir;
  player.turnHoldProgress = 0;
  player.turnFromWindup = false;
  player.throttle = 0;
  player.aoa = 0;
  player.liftRatio = 1;
  player.burstReservoir = BURST_MAX_TICKS;
  player.primaryCooldown = 0;
  player.primaryIdleTicks = 0;
  player.secondaryCooldown = 0;
  player.resupplyTicks = 0;
  player.throttleOffTime = 0;
  player.stallVy = 0;
  player.pitch = 0;
  player.effectivePitch = 0;
  player.airborneTime = 0;
  player.wavePhase = 0;
  player.prevHInput = 0;
  player.oppHoldTime = 0;
  player.samWarningTicks = 0;
  player.aaWarningTicks = 0;
  player.controllingV2Id = null;
  player.botAi = null;

  if (mode === "runway") {
    player.x = base.stripSpawnX;
    player.y = 0;
    player.speed = 0;
    player.vx = 0;
    player.vy = 0;
    player.liftRatio = 0;
    player.landedAtBase = true;
  } else if (mode === "stall") {
    player.x = player.team === "allied" ? -1400 : 1400;
    player.y = 500;
    player.speed = cfg.maxSpeed;
    player.vx = dir * player.speed;
    player.vy = 0;
    player.throttle = 0;
    player.landedAtBase = false;
  } else if (mode === "brake") {
    player.x = player.team === "allied" ? -1000 : 1000;
    player.y = 360;
    player.speed = cfg.cruiseSpeed;
    player.vx = dir * player.speed;
    player.vy = 0;
    player.throttle = 0;
    player.landedAtBase = false;
  } else if (mode === "weapons") {
    const centerBunker = state.bunkers.find((b) => b.id === (player.team === "allied" ? "bunker_2" : "bunker_3")) || state.bunkers[2];
    player.x = centerBunker ? centerBunker.x - dir * 1200 : dir * -1200;
    player.y = 280;
    player.speed = cfg.cruiseSpeed;
    player.vx = dir * player.speed;
    player.vy = 0;
    player.landedAtBase = false;
    const enemyTeam = player.team === "allied" ? "enemy" : "allied";
    const targets = [
      ["infantry", player.x + dir * 560],
      ["aa_truck", player.x + dir * 740],
      ["mbt", player.x + dir * 920],
      ["howitzer", player.x + dir * 1420]
    ];
    for (const [kind, tx] of targets) {
      const u = spawnGroundUnit(state, enemyTeam, kind, tx);
      if (u) {
        u.holdPosition = true;
        u.passiveDummy = true;
      }
    }
    if (centerBunker) {
      centerBunker.owner = enemyTeam;
      centerBunker.hp = DEFENSE_CONFIG.bunker.maxHp;
      centerBunker.maxHp = DEFENSE_CONFIG.bunker.maxHp;
      centerBunker.passiveDummy = true;
    }
  } else if (mode === "bounce") {
    player.x = player.team === "allied" ? -400 : 400;
    player.y = 10;
    player.speed = 250;
    player.pitch = -0.14;
    player.effectivePitch = -0.14;
    player.vx = dir * player.speed * Math.cos(player.pitch);
    player.vy = player.speed * Math.sin(player.pitch);
    player.hp = cfg.maxHp;
    player.landedAtBase = false;
  } else if (mode === "crash") {
    player.x = player.team === "allied" ? -350 : 350;
    player.y = 48;
    player.speed = cfg.maxSpeed * 0.92;
    player.pitch = -0.52;
    player.effectivePitch = -0.52;
    player.vx = dir * player.speed * Math.cos(player.pitch);
    player.vy = player.speed * Math.sin(player.pitch);
    player.hp = 45;
    player.landedAtBase = false;

    const enemyTeam = player.team === "allied" ? "enemy" : "allied";
    const tankX = player.team === "allied" ? -110 : 110;
    const troopX = player.team === "allied" ? -35 : 35;
    if (!state.targets.some((t) => t.hp > 0 && Math.abs(t.x - tankX) < 120)) {
      state.targets.push({
        id: `crash_tank_${state.nextEntityId++}`,
        kind: "main_battle_tank",
        team: enemyTeam,
        x: tankX,
        y: 0,
        vx: 0,
        minX: tankX - 40,
        maxX: tankX + 40,
        hp: 650,
        maxHp: 650,
        dir: -dir,
        respawnTimer: 0
      });
    }
    if (!state.paratroopers.some((p) => p.y <= 10 && Math.abs(p.x - troopX) < 100)) {
      state.paratroopers.push({
        id: `crash_troop_${state.nextEntityId++}`,
        team: enemyTeam,
        kind: "infantry",
        x: troopX,
        y: 0,
        vx: 0,
        vy: 0,
        dir: -dir,
        phase: "march",
        collapseTimer: 0,
        walkPhase: 0,
        hp: 40
      });
    }
  } else if (mode === "landing") {
    const approachDir = -dir;
    player.dir = approachDir;
    player.turnStartDir = approachDir;
    player.x = player.team === "allied" ? base.stripMaxX + 950 : base.stripMinX - 950;
    player.y = 145;
    player.speed = cfg.cruiseSpeed;
    player.vx = approachDir * cfg.cruiseSpeed;
    player.vy = -25;
    player.pitch = -0.04;
    player.effectivePitch = -0.04;
    player.throttle = 0;
    player.throttleOffTime = 0;
    player.landedAtBase = false;
  } else {
    player.x = player.team === "allied" ? -1200 : 1200;
    player.y = 440;
    player.speed = cfg.maxSpeed;
    player.vx = dir * cfg.maxSpeed;
    player.vy = 0;
    player.throttle = 1;
    player.landedAtBase = false;
  }

  state.events.push({ type: "p47_test_spawned", playerId, mode, tick: state.tick });
  return true;
}

export function spawnPlayerHeliTest(state, playerId, mode = "hover") {
  const player = state.players[playerId];
  if (!player) return false;
  const base = BASES[player.team];
  const cfg = AIRCRAFT_CONFIG.heli;
  const dir = player.team === "allied" ? 1 : -1;
  const enemyTeam = player.team === "allied" ? "enemy" : "allied";
  const cabinCap = Math.max(0, Math.floor(cfg.cabinCapacity));

  player.aircraftType = "heli";
  player.maxHp = cfg.maxHp;
  player.hp = cfg.maxHp;
  player.secondaryAmmo = cfg.maxSecondary;
  player.maxSecondary = cfg.maxSecondary;
  resetPlayerRaidAccuracy(player);
  player.cabinCapacity = cfg.cabinCapacity;
  player.civilianCapacity = cfg.civilianCapacity ?? 8;
  player.passengers = [];
  player.alive = true;
  player.crashing = false;
  player.crashSlideTicks = 0;
  player.respawnTicks = 0;
  player.turnTimer = 0;
  player.turnDuration = Math.max(0.05, cfg.turnDuration);
  player.dir = dir;
  player.turnStartDir = dir;
  player.turnStartSpeed = 0;
  player.burstReservoir = BURST_MAX_TICKS;
  player.primaryCooldown = 0;
  player.primaryIdleTicks = 0;
  player.secondaryCooldown = 0;
  player.resupplyTicks = 0;
  player.throttleOffTime = 0;
  player.throttle = 0;
  player.turnHoldProgress = 0;
  player.turnFromWindup = false;
  player.aoa = 0;
  player.liftRatio = 1;
  player.stallVy = 0;
  player.pitch = 0;
  player.effectivePitch = 0;
  player.airborneTime = 0;
  player.wavePhase = 0;
  player.prevHInput = 0;
  player.oppHoldTime = 0;
  player.samWarningTicks = 0;
  player.aaWarningTicks = 0;
  player.controllingV2Id = null;
  player.botAi = null;

  if (mode === "turn") {
    player.x = dir * -1000;
    player.y = 260;
    player.vx = dir * cfg.maxSpeedX;
    player.vy = 0;
    player.pitch = -(cfg.maxTiltPitch ?? 0.24);
    player.effectivePitch = player.pitch;
    player.landedAtBase = false;
    player.passengers = Array(Math.min(4, cabinCap)).fill("infantry");
  } else if (mode === "weapons") {
    const targetBunker = state.bunkers.find((b) => b.id === (player.team === "allied" ? "bunker_2" : "bunker_3")) || state.bunkers[2];
    player.x = targetBunker ? targetBunker.x - dir * 700 : dir * -700;
    player.y = 150;
    player.vx = 0;
    player.vy = 0;
    player.landedAtBase = false;
    player.passengers = [];
    const targets = [
      ["infantry", player.x + dir * 280],
      ["aa_truck", player.x + dir * 440],
      ["mbt", player.x + dir * 580],
      ["howitzer", player.x + dir * 880]
    ];
    for (const [kind, tx] of targets) {
      const u = spawnGroundUnit(state, enemyTeam, kind, tx);
      if (u) {
        u.holdPosition = true;
        u.passiveDummy = true;
      }
    }
    if (targetBunker) {
      targetBunker.owner = enemyTeam;
      targetBunker.hp = DEFENSE_CONFIG.bunker.maxHp;
      targetBunker.maxHp = DEFENSE_CONFIG.bunker.maxHp;
      targetBunker.passiveDummy = true;
    }
  } else if (mode === "paratroop") {
    const targetBunker = state.bunkers.find((b) => b.id === (player.team === "allied" ? "bunker_2" : "bunker_3")) || state.bunkers[2];
    player.x = targetBunker ? targetBunker.x - dir * 320 : dir * -320;
    player.y = 175;
    player.vx = 0;
    player.vy = 0;
    player.landedAtBase = false;
    player.passengers = Array(Math.min(4, cabinCap)).fill("infantry");
    if (targetBunker) {
      targetBunker.owner = "neutral";
      targetBunker.hp = DEFENSE_CONFIG.bunker.maxHp;
      targetBunker.maxHp = DEFENSE_CONFIG.bunker.maxHp;
      targetBunker.passiveDummy = false;
    }
    for (const offset of [240, 200, 160]) {
      spawnGroundUnit(state, player.team, "infantry", player.x - dir * offset);
    }
  } else if (mode === "rescue") {
    player.x = base.hqX + dir * 780;
    player.y = 115;
    player.vx = 0;
    player.vy = 0;
    player.landedAtBase = false;
    player.passengers = [];
    for (const offset of [80, 150, 220, 290]) {
      const cx = player.x + dir * offset;
      spawnCivilian(state, cx, cx);
    }
  } else if (mode === "hard_landing") {
    player.x = dir * -400;
    player.y = 210;
    player.vx = dir * 40;
    player.vy = -90;
    player.landedAtBase = false;
    player.passengers = [];
  } else if (mode === "helipad") {
    player.x = base.padCenterX;
    player.y = 0;
    player.vx = 0;
    player.vy = 0;
    player.landedAtBase = true;
    player.hp = Math.round(cfg.maxHp * 0.55);
    player.secondaryAmmo = Math.floor(cfg.maxSecondary * 0.5);
    player.passengers = Array(Math.min(2, cabinCap)).fill("infantry");
  } else {
    // "hover" default
    player.x = dir * -800;
    player.y = 260;
    player.vx = 0;
    player.vy = 0;
    player.landedAtBase = false;
    player.passengers = Array(Math.min(4, cabinCap)).fill("infantry");
  }

  player.speed = Math.hypot(player.vx, player.vy);
  state.events.push({ type: "heli_test_spawned", playerId, mode, tick: state.tick });
  return true;
}

export function swapPlayerAircraft(state, playerId, nextType = null) {
  const player = state.players[playerId];
  if (!player || !player.alive || player.crashing || !player.landedAtBase) return false;

  const targetType = nextType || (player.aircraftType === "heli" ? "p47" : "heli");
  if (!AIRCRAFT_CONFIG[targetType] || targetType === player.aircraftType) return false;

  const cfg = AIRCRAFT_CONFIG[targetType];
  player.aircraftType = targetType;
  player.hp = cfg.maxHp;
  player.maxHp = cfg.maxHp;
  player.secondaryAmmo = cfg.maxSecondary;
  player.maxSecondary = cfg.maxSecondary;
  resetPlayerRaidAccuracy(player);
  player.cabinCapacity = cfg.cabinCapacity;
  player.civilianCapacity = cfg.civilianCapacity ?? 0;
  player.passengers = targetType === "heli" ? ["infantry", "infantry", "infantry", "infantry"] : [];
  player.vx = 0;
  player.vy = 0;
  player.speed = 0;
  player.stallVy = 0;
  player.pitch = 0;
  player.effectivePitch = 0;
  player.throttleOffTime = 0;
  player.throttle = 0;
  player.turnHoldProgress = 0;
  player.turnFromWindup = false;
  player.aoa = 0;
  player.liftRatio = 1;
  player.wavePhase = 0;
  player.prevHInput = 0;
  player.oppHoldTime = 0;
  player.crashing = false;
  player.crashSlideTicks = 0;
  player.turnTimer = 0;
  player.turnDuration = cfg.turnDuration;
  player.dir = player.team === "allied" ? 1 : -1;
  player.x = getBaseSpawnX(player.team, targetType);
  player.inServiceZone = targetType === "heli";
  player.burstReservoir = BURST_MAX_TICKS;
  player.primaryCooldown = 0;
  player.primaryIdleTicks = 0;
  player.secondaryCooldown = 0;
  player.samWarningTicks = 0;
  player.aaWarningTicks = 0;
  player.controllingV2Id = null;
  player.botAi = null;
  checkCivilianSpecialUnlock(state, player.team);
  state.events.push({ type: "aircraft_swapped", playerId, aircraftType: targetType, tick: state.tick });
  return true;
}

export function spawnGroundUnit(state, team, unitKeyOrId, customX = null, opts = {}) {
  const cfg = resolveUnitConfig(unitKeyOrId);
  if (!cfg) return null;
  const base = BASES[team];
  const dir = team === "allied" ? 1 : -1;
  // Ground units (including ambulances) deploy strictly from their team's Main Base HQ
  const hqX = state.hqs?.[team]?.x ?? base.hqX;
  const x = customX !== null && customX !== undefined ? customX : hqX + dir * 120;
  const unit = {
    id: `unit_${state.nextEntityId++}`,
    kind: cfg.kind,
    unitId: cfg.id,
    team,
    x,
    y: GROUND_Y,
    vx: 0,
    dir,
    hp: cfg.hp,
    maxHp: cfg.maxHp,
    speed: cfg.speed,
    fireCooldown: 0,
    samCooldown: 0,
    samTrack: null,
    walkPhase: 0,
    pickupGraceTicks: 0,
    passengers: [],
    cabinCapacity: cfg.cabinCapacity || 0,
    returningToBase: false,
    offboarding: false,
    offboardBatchId: null,
    repairedThisTick: false,
    autoPurchased: Boolean(opts.autoPurchased),
    lastDamagedByTeam: null,
    penaltyApplied: false
  };
  state.units.push(unit);
  return unit;
}

export function launchSpecialWeapon(state, playerId, weaponType, opts = {}) {
  const player = state.players[playerId];
  if (!player || state.winner) return false;
  const sw = ensureSpecialWeapons(state, player.team);
  if (sw.available <= 0) return false;

  const norm = String(weaponType || "").toLowerCase();
  if (norm === "b52" || norm === "b52_raid" || norm === "z") {
    const cfg = STRATEGIC_CONFIG.b52_raid;
    sw.available -= 1;
    const dir = player.team === "allied" ? 1 : -1;
    const defaultTargetX = player.team === "allied" ? 1823 : -1823;
    const targetX = clamp(Number.isFinite(opts.targetX) ? opts.targetX : defaultTargetX, MIN_X + 800, MAX_X - 800);
    const b52 = {
      id: `b52_${state.nextEntityId++}`,
      team: player.team,
      ownerId: player.id,
      x: dir === 1 ? MIN_X - 200 : MAX_X + 200,
      y: cfg.altitude,
      vx: dir * cfg.speed,
      dir,
      hp: cfg.hp,
      maxHp: cfg.maxHp,
      targetX,
      stripWidth: cfg.stripWidth,
      bombsTotal: cfg.bombCount,
      bombsDropped: 0,
      alive: true
    };
    state.b52s.push(b52);
    ensureTeamStats(state, player.team).unitsBought += 1;
    state.events.push({ type: "b52_raid_called", playerId, team: player.team, b52Id: b52.id, targetX, tick: state.tick });
    return b52;
  }

  if (norm === "v2" || norm === "v2_missile" || norm === "x") {
    const cfg = STRATEGIC_CONFIG.v2_missile;
    if (state.v2s.some((v) => v.ownerId === player.id && v.alive)) return false;
    sw.available -= 1;
    const base = BASES[player.team];
    const dir = player.team === "allied" ? 1 : -1;
    const initPitch = 1.05;
    const v2 = {
      id: `v2_${state.nextEntityId++}`,
      team: player.team,
      ownerId: player.id,
      x: base.siloX,
      y: 36,
      dir,
      pitch: initPitch,
      speed: cfg.speed,
      vx: dir * cfg.speed * Math.cos(initPitch),
      vy: cfg.speed * Math.sin(initPitch),
      hp: cfg.hp,
      maxHp: cfg.maxHp,
      fuelTicks: cfg.maxFuelTicks,
      launchGraceTicks: 18,
      alive: true
    };
    state.v2s.push(v2);
    player.controllingV2Id = v2.id;
    ensureTeamStats(state, player.team).unitsBought += 1;
    state.events.push({ type: "v2_launched", playerId, team: player.team, v2Id: v2.id, x: v2.x, tick: state.tick });
    return v2;
  }

  return false;
}

export function handlePlayerRequisition(state, playerId, key, opts = {}) {
  const player = state.players[playerId];
  if (!player || state.winner) return false;
  const normKey = String(key);

  if (normKey === "0" || normKey === "swap_aircraft") {
    return swapPlayerAircraft(state, playerId);
  }

  const cfg = resolveUnitConfig(normKey);
  if (!cfg) return false;
  if (state.teamFunds[player.team] < cfg.cost) return false;

  state.teamFunds[player.team] -= cfg.cost;
  const unit = spawnGroundUnit(state, player.team, normKey);
  ensureTeamStats(state, player.team).unitsBought += 1;
  state.events.push({
    type: "unit_requisitioned",
    playerId,
    team: player.team,
    key: normKey,
    unitKind: unit.kind,
    unitId: unit.id,
    cost: cfg.cost,
    tick: state.tick
  });
  return unit;
}

function pickupNearbyFriendlyInfantry(state, player, maxDist) {
  if (getHeliInfantryCount(player) >= getHeliInfantryCapacity(player)) return false;
  let bestKind = null;
  let bestIdx = -1;
  let bestDist = maxDist + 1;

  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i];
    if (u.hp <= 0 || u.team !== player.team || u.kind !== "infantry") continue;
    if ((u.pickupGraceTicks || 0) > 0) continue;
    const dist = Math.abs(u.x - player.x);
    if (dist <= maxDist && dist < bestDist) {
      bestDist = dist;
      bestKind = "unit";
      bestIdx = i;
    }
  }

  for (let i = 0; i < state.paratroopers.length; i++) {
    const p = state.paratroopers[i];
    if (p.team !== player.team || p.phase === "descent" || p.y > 5) continue;
    if ((p.pickupGraceTicks || 0) > 0) continue;
    const dist = Math.abs(p.x - player.x);
    if (dist <= maxDist && dist < bestDist) {
      bestDist = dist;
      bestKind = "para";
      bestIdx = i;
    }
  }

  if (bestIdx === -1) return false;
  if (bestKind === "unit") {
    state.units.splice(bestIdx, 1);
  } else {
    state.paratroopers.splice(bestIdx, 1);
  }
  player.passengers.push("infantry");
  state.events.push({ type: "troop_loaded", playerId: player.id, count: player.passengers.length, tick: state.tick });
  return true;
}

function hasApproachingFriendlyInfantry(state, player, maxDist = 200) {
  for (const u of state.units) {
    if (u.hp <= 0 || u.team !== player.team || u.kind !== "infantry") continue;
    if ((u.pickupGraceTicks || 0) > 0) continue;
    const forwardDir = u.team === "allied" ? 1 : -1;
    const dx = player.x - u.x;
    if (Math.abs(dx) <= maxDist && dx * forwardDir > 0) return true;
  }
  for (const p of state.paratroopers) {
    if (p.team !== player.team || p.phase === "descent" || p.y > 5) continue;
    if ((p.pickupGraceTicks || 0) > 0) continue;
    const forwardDir = p.team === "allied" ? 1 : -1;
    const dx = player.x - p.x;
    if (Math.abs(dx) <= maxDist && dx * forwardDir > 0) return true;
  }
  return false;
}

function updateInfantryBoarding(state, resolvedInputs = {}) {
  const heliCfg = AIRCRAFT_CONFIG.heli;
  const maxAlt = heliCfg.pickupMaxAlt ?? 15;
  const maxSpeed = heliCfg.pickupMaxSpeed ?? 95;
  for (const player of Object.values(state.players)) {
    if (!player.alive || player.crashing || player.aircraftType !== "heli") continue;
    if (player.y > maxAlt || Math.abs(player.vx) >= maxSpeed) continue;
    if (getHeliInfantryCount(player) >= getHeliInfantryCapacity(player)) continue;

    const inp = resolvedInputs[player.id] || {};
    if (!inp.down && !inp.utility) continue;

    const reach = inp.utility ? 58 : 52;
    while (getHeliInfantryCount(player) < getHeliInfantryCapacity(player) && pickupNearbyFriendlyInfantry(state, player, reach)) {
      // Board any friendly infantry in contact while holding Down or E
    }
  }
}

export function handlePlayerUtility(state, playerId) {
  const player = state.players[playerId];
  if (!player || !player.alive || player.aircraftType !== "heli") return false;
  const heliCfg = AIRCRAFT_CONFIG.heli;
  const pickupMaxAlt = heliCfg.pickupMaxAlt ?? 15;

  // Low/Landed: pick up nearby friendly infantry, load at base garrison, or drop off infantry on ground
  if (player.y <= pickupMaxAlt) {
    if (getHeliInfantryCount(player) < getHeliInfantryCapacity(player) && pickupNearbyFriendlyInfantry(state, player, 64)) {
      return true;
    }

    if (player.y <= 3 && isOnFriendlyPad(player) && getHeliInfantryCount(player) < getHeliInfantryCapacity(player)) {
      if (!pickupNearbyFriendlyInfantry(state, player, 160)) {
        player.passengers.push("infantry");
        state.events.push({ type: "troop_loaded", playerId, count: player.passengers.length, tick: state.tick });
      }
      return true;
    }

    if (getHeliInfantryCount(player) < getHeliInfantryCapacity(player) && hasApproachingFriendlyInfantry(state, player, 200)) {
      return false;
    }

    if (player.passengers.length > 0) {
      const idx = player.passengers.lastIndexOf("infantry");
      if (idx === -1) return false;
      player.passengers.splice(idx, 1);
      const forwardDir = player.team === "allied" ? 1 : -1;
      const dropX = clamp(player.x + forwardDir * 26, MIN_X + 60, MAX_X - 60);
      const unit = spawnGroundUnit(state, player.team, "infantry", dropX);
      if (unit) unit.pickupGraceTicks = 60;
      state.events.push({ type: "troop_dropped", playerId, unitId: unit?.id, tick: state.tick });
      return true;
    }
    return false;
  }

  // Airborne: drop 1 infantry paratrooper from cabin (never drop rescued civilians!)
  if (player.y > pickupMaxAlt && player.passengers.length > 0) {
    const idx = player.passengers.lastIndexOf("infantry");
    if (idx === -1) return false;
    const [unitKind] = player.passengers.splice(idx, 1);
    const id = `para_${state.nextEntityId++}`;
    state.paratroopers.push({
      id,
      team: player.team,
      kind: unitKind,
      x: player.x,
      y: player.y - 18,
      vx: player.vx * (heliCfg.paraDropVxFactor ?? 0.25),
      vy: -Math.max(10, heliCfg.paraDescentSpeed ?? 65),
      dir: player.dir,
      phase: "descent", // 'descent' | 'collapse' | 'march'
      collapseTimer: 0,
      walkPhase: 0,
      hp: 40,
      maxHp: 40,
      fireCooldown: 0,
      pickupGraceTicks: 0
    });
    state.events.push({ type: "paratrooper_dropped", playerId, id, tick: state.tick });
    return true;
  }
  return false;
}

export function updateHeli(player, input, dt) {
  const cfg = AIRCRAFT_CONFIG.heli;
  const hInput = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const vInput = (input.up ? 1 : 0) - (input.down ? 1 : 0);
  const turnDur = Math.max(0.05, cfg.turnDuration);
  const turnThresh = cfg.turnSpeedThreshold ?? 35;
  const driftScale = cfg.turnDriftScale ?? 0.45;
  const horizDrag = Math.max(0, cfg.horizDragRate ?? 2.53);
  const groundDrag = Math.max(0, cfg.groundDragRate ?? 4.6);
  const maxTilt = cfg.maxTiltPitch ?? 0.24;
  const tiltResp = Math.max(0.1, cfg.tiltResponse ?? 8.0);
  const vertDamp = Math.max(0, cfg.verticalDamping ?? 3.0);
  const crashVy = Math.max(10, cfg.crashLandingVy ?? 185);
  const maxVx = Math.max(1, cfg.maxSpeedX);

  if (player.turnTimer > 0) {
    player.turnTimer += dt;
    player.turnDuration = turnDur;
    const p = Math.min(1, player.turnTimer / turnDur);
    player.vx = player.turnStartDir * Math.min(110, Math.abs(player.turnStartSpeed) + 40) * driftScale * Math.cos(Math.PI * p);
    player.pitch *= 0.85;
    if (player.turnTimer >= turnDur) {
      player.turnTimer = 0;
      player.dir = -player.turnStartDir;
    }
  } else {
    // Trigger smooth turnaround when reversing thrust past low speed while airborne (or stationary)
    if (hInput !== 0 && hInput !== player.dir && (player.y > 4 ? player.vx * player.dir <= turnThresh : true)) {
      if (player.y > 4) {
        player.turnTimer = dt;
        player.turnDuration = turnDur;
        player.turnStartDir = player.dir;
        player.turnStartSpeed = Math.abs(player.vx);
      } else {
        player.dir = hInput;
      }
    }

    if (player.y > 2 || vInput > 0) {
      if (hInput !== 0) {
        player.vx += hInput * cfg.accelX * dt;
      } else {
        player.vx *= Math.exp(-horizDrag * dt);
      }
      player.vx = clamp(player.vx, -cfg.maxSpeedX, cfg.maxSpeedX);
    } else {
      player.vx *= Math.exp(-groundDrag * dt);
      if (Math.abs(player.vx) < 2) player.vx = 0;
    }

    // Target forward/backward pitch proportional to horizontal velocity
    const targetPitch = player.y > 2 ? clamp((-player.vx * player.dir) / maxVx, -1, 1) * maxTilt : 0;
    player.pitch += (targetPitch - player.pitch) * Math.min(1, dt * tiltResp);
  }

  // Vertical collective hover physics (gentle gravity sink when no Up/Down input)
  const wasGrounded = player.y <= 0.001 && Math.abs(player.vy) < 5;
  if (vInput !== 0) {
    if (wasGrounded && vInput < 0) {
      player.vy = 0;
    } else {
      player.vy += vInput * cfg.accelY * dt;
    }
  } else if (player.y > 0) {
    player.vy += (-cfg.idleSinkSpeed - player.vy) * Math.min(1, dt * vertDamp);
  }
  player.vy = clamp(player.vy, -cfg.maxSpeedY, cfg.maxSpeedY);

  player.x = clamp(player.x + player.vx * dt, MIN_X + 60, MAX_X - 60);
  player.y += player.vy * dt;

  if (player.y <= 0) {
    // Check hard crash vs safe touchdown
    if (player.vy < -crashVy && !isOnFriendlyPad(player)) {
      player.speed = Math.hypot(player.vx, player.vy);
      player.effectivePitch = player.pitch;
      return "crash";
    }
    player.y = 0;
    if (player.vy < 0) player.vy = 0;
  } else if (player.y > CEILING_Y) {
    player.y = CEILING_Y;
    if (player.vy > 0) player.vy = 0;
  }

  player.speed = Math.hypot(player.vx, player.vy);
  player.effectivePitch = player.pitch;
  player.airborneTime = player.y > 2 ? player.airborneTime + dt : 0;
  player.rotorPhase += dt * 20;
  return "ok";
}

export function updateP47(state, player, input, dt) {
  const cfg = AIRCRAFT_CONFIG.p47;
  const hInput = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const vInput = (input.up ? 1 : 0) - (input.down ? 1 : 0);
  const turnDur = Math.max(0.05, cfg.turnDuration);

  // Sync scalar speed if external state/test set vx directly while airborne
  if (player.y > 1 && player.speed === 0 && Math.abs(player.vx) > 10) {
    player.speed = Math.hypot(player.vx, player.vy);
  }

  // Landed / Runway Takeoff roll (only when already resting on ground with near-zero vertical velocity)
  const isGrounded = player.y <= 0.001 && Math.abs(player.vy) < 5;
  if (isGrounded && player.turnTimer === 0) {
    const groundAccel = cfg.groundAccelRate ?? 160;
    const groundBrake = cfg.groundBrakeRate ?? 360;
    const stripFriction = cfg.groundFriction ?? 180;
    const liftoffSpeed = cfg.takeoffSpeed ?? 280;

    player.y = 0;
    player.vy = 0;
    player.stallVy = 0;
    player.pitch = 0;
    player.effectivePitch = 0;
    player.airborneTime = 0;
    player.wavePhase = 0;
    player.throttleOffTime = 0;
    player.throttle = 0;
    player.turnHoldProgress = 0;
    player.turnFromWindup = false;
    player.aoa = 0;
    player.liftRatio = 0;
    player.oppHoldTime = 0;
    player.prevHInput = hInput;

    if (hInput !== 0) {
      if (player.speed < 15) player.dir = hInput;
      if (hInput === player.dir) {
        player.speed = Math.min(cfg.maxSpeed, player.speed + groundAccel * dt);
      } else {
        player.speed = Math.max(0, player.speed - groundBrake * dt);
        if (player.speed < 15) player.dir = hInput;
      }
    } else {
      const groundFriction = isOnFriendlyPad(player) ? stripFriction : 280;
      player.speed = Math.max(0, player.speed - groundFriction * dt);
    }

    player.vx = player.dir * player.speed;
    player.x = clamp(player.x + player.vx * dt, MIN_X + 80, MAX_X - 80);

    // Off-runway / overrun ground rolling deals scrape damage proportional to momentum
    if (!isOnFriendlyPad(player) && player.speed > 12) {
      player.hp = Math.max(0, player.hp - (22 + player.speed * 0.28) * dt);
      if (player.hp <= 0) {
        player.crashing = true;
        player.crashSlideTicks = cfg.crashSlideTicks;
        player.speed = Math.max(190, player.speed);
        player.pitch = -0.16;
        player.effectivePitch = -0.16;
        state.events.push({ type: "crash_slide_start", playerId: player.id, x: player.x, tick: state.tick });
        return "ok";
      }
    }

    // Liftoff requires forward thrust, takeoff speed, and pulling Up
    if (hInput === player.dir && vInput > 0 && player.speed >= liftoffSpeed) {
      player.throttle = 1;
      player.y = 4;
      player.pitch = 0.22;
      player.effectivePitch = 0.22;
      player.vx = player.dir * player.speed * Math.cos(player.pitch);
      player.vy = player.speed * Math.sin(player.pitch);
    }
    player.rotorPhase += dt * (player.speed > 20 ? 22 : 10);
    return "ok";
  }

  // Airborne flight!
  player.airborneTime += dt;
  player.wavePhase = (player.wavePhase || 0) + cfg.sineOmega * dt;
  player.rotorPhase += dt * 24;

  // Committed U-turn with continuous horizontal momentum at any airspeed
  if (player.turnTimer > 0) {
    player.turnTimer += dt;
    player.turnDuration = turnDur;
    const p = Math.min(1, player.turnTimer / turnDur);
    const speed = Math.max(180, player.turnStartSpeed);
    player.vx = player.turnStartDir * speed * Math.cos(Math.PI * p);
    player.vy = (22 * Math.PI * Math.cos(Math.PI * p)) / turnDur;
    player.pitch = 0;
    player.effectivePitch = 0;
    player.aoa = 0;
    player.x = clamp(player.x + player.vx * dt, MIN_X + 80, MAX_X - 80);
    player.y = clamp(player.y + player.vy * dt, 18, CEILING_Y);
    player.prevHInput = hInput;
    if (player.turnTimer >= turnDur) {
      player.turnTimer = 0;
      player.turnFromWindup = false;
      player.turnHoldProgress = 0;
      player.dir = -player.turnStartDir;
      player.speed = speed;
      player.vx = player.dir * speed;
      player.vy = 0;
      player.oppHoldTime = 0;
      player.throttleOffTime = 0;
      player.throttle = hInput === player.dir ? 1 : 0;
    }
    return "ok";
  }

  // 1. Reversible Turnaround Windup (at any airspeed; opposite key NEVER decelerates!)
  const commitTime = Math.max(0.05, cfg.turnCommitTime ?? 0.30);
  const revertTime = Math.max(0.05, cfg.turnRevertTime ?? 0.22);
  if (hInput === -player.dir) {
    player.turnHoldProgress = Math.min(1, (player.turnHoldProgress || 0) + dt / commitTime);
    player.oppHoldTime = (player.oppHoldTime || 0) + dt;
    if (player.turnHoldProgress >= 1) {
      player.turnHoldProgress = 0;
      player.turnFromWindup = true;
      player.turnTimer = dt;
      player.turnDuration = turnDur;
      player.turnStartDir = player.dir;
      player.turnStartSpeed = Math.max(180, Math.hypot(player.vx, player.vy));
      player.oppHoldTime = 0;
      player.prevHInput = hInput;
      return "ok";
    }
  } else {
    player.oppHoldTime = 0;
    if ((player.turnHoldProgress || 0) > 0) {
      player.turnHoldProgress = Math.max(0, player.turnHoldProgress - dt / revertTime);
    }
  }
  player.prevHInput = hInput;

  // 2. Smooth Engine Throttle Spool & Continuous Nose Pitch
  const isThrottling = hInput === player.dir;
  const uTarget = isThrottling ? 1 : 0;
  const prevThrottle = player.throttle ?? 0;
  const baseSpool = Math.max(0.03, cfg.throttleSpoolTime ?? 0.24);
  const spoolTau = isThrottling ? baseSpool : baseSpool * 0.7;
  const u = clamp(prevThrottle + (uTarget - prevThrottle) * (1 - Math.exp(-dt / spoolTau)), 0, 1);
  player.throttle = u;
  player.throttleOffTime = isThrottling ? 0 : (player.throttleOffTime || 0) + dt;

  const droopTarget = cfg.noseDroopTarget ?? -0.48;
  const droopRate = cfg.noseDroopRate ?? 0.45;
  if (vInput !== 0) {
    player.pitch = clamp(player.pitch + vInput * cfg.pitchRate * dt, -cfg.maxPitch, cfg.maxPitch);
  } else if (isThrottling) {
    player.pitch *= Math.exp(-cfg.pitchLevelRate * dt);
  } else {
    player.pitch += (droopTarget - player.pitch) * (1 - Math.exp(-droopRate * dt));
  }
  player.pitch = clamp(player.pitch, -cfg.maxPitch, cfg.maxPitch);

  // 3. Lightweight 2D Aerodynamic Force Integration (thrust, AoA drag, belly drag, lift, gravity)
  const waveScale = vInput === 0 ? u * Math.max(0, 1 - Math.abs(player.pitch) * 4) : 0;
  const wavePitch = Math.cos(player.wavePhase) * cfg.sinePitchAmp * waveScale;
  const aeroPitch = clamp(player.pitch + wavePitch, -cfg.maxPitch, cfg.maxPitch);

  const dir = player.dir;
  let vf = Math.max(40, player.vx * dir);
  let vy = player.vy;
  const speed = Math.hypot(vf, vy);
  const gamma = Math.atan2(vy, Math.max(40, vf));
  const aoa = clamp(aeroPitch - gamma, -1.2, 1.2);
  const ux = vf / Math.max(1, speed);
  const uy = vy / Math.max(1, speed);
  const cosP = Math.cos(aeroPitch);
  const sinP = Math.sin(aeroPitch);
  const sinA = Math.sin(aoa);
  const sinASq = sinA * sinA;

  const gravity = cfg.gravity ?? 360;
  const propDamp = 1 / Math.max(0.08, cfg.speedTimeConst ?? 0.34);
  const cruiseSpd = Math.max(1, cfg.cruiseSpeed);
  const cd0 = Math.max(0, cfg.parasiticDragAtCruise ?? 55) / (cruiseSpd * cruiseSpd);
  const idleForce = Math.max(0, cfg.idleThrust ?? 0);
  // Physical max engine thrust = exact force sustaining maxSpeed against level parasitic + overspeed drag
  const maxEngineThrust = Math.max(0, cfg.maxSpeed - cfg.cruiseSpeed) * propDamp + cd0 * cfg.maxSpeed * cfg.maxSpeed;

  // Force A: Engine Thrust (smooth spool between tiny constant idleForce and fixed maxEngineThrust)
  const totalThrust = idleForce + u * (maxEngineThrust - idleForce);
  const afEngine = totalThrust * cosP;
  const ayEngine = totalThrust * sinP;

  const realisticAuth = Boolean(cfg.realisticAuthority);

  // Force B: Aerodynamic Drag (parasitic cd0*v^2 + overspeed prop drag above cruise + AoA induced drag + belly vertical drag)
  const overspeedDrag = Math.max(0, speed - cfg.cruiseSpeed) * propDamp;
  const inducedScale = realisticAuth ? 1 : (1 - u * 0.85);
  const aeroDrag = (cd0 + inducedScale * (cfg.inducedDragCoeff ?? 0.0022) * sinASq) * speed * speed + overspeedDrag;
  const afDrag = -aeroDrag * ux;
  const fallDragY = vy < 0 ? (cfg.verticalDragCoeff ?? 0.0095) * sinASq * (-vy) * speed : 0;
  const ayDrag = -aeroDrag * uy + fallDragY;

  // Force C: Aerodynamic Lift perpendicular to velocity (smooth finite-wing curve without aoa^4 stall cliff)
  const stallAoA = Math.max(0.05, cfg.stallAoA ?? 0.32);
  const aoaRatio = aoa / stallAoA;
  const clAoa = (2 * aoaRatio) / (1 + aoaRatio * aoaRatio);
  const camberFalloff = Math.cos(Math.min(1.1, Math.abs(aoa) * 0.8));

  let liftMag;
  if (realisticAuth) {
    // Pure airspeed (v^2) & AoA lift authority — independent of cruiseSpeed & throttle u
    const q = (speed / 520) * (speed / 520);
    const baseLift = gravity * Math.cos(gamma) * Math.min(1, q) * camberFalloff;
    liftMag = baseLift + (cfg.liftSlope ?? 360) * clAoa * q;
  } else {
    const speedSpan = Math.max(1, cfg.maxSpeed - cfg.cruiseSpeed);
    const excessSpeedFrac = clamp((speed - cfg.cruiseSpeed) / speedSpan, 0, 1);
    const poweredAuth = Math.max(u, excessSpeedFrac);
    const vRatio = speed / cruiseSpd;
    const vSq = vRatio * vRatio;
    const baseLiftFrac = poweredAuth + (1 - poweredAuth) * Math.min(0.98, vSq * (cfg.offThrottleBaseLift ?? 0.7)) * camberFalloff;
    const baseLift = gravity * Math.cos(gamma) * baseLiftFrac;
    const offAoALift = cfg.offThrottleAoALift ?? 0.56;
    const dynLiftGain = (cfg.liftSlope ?? 360) * (offAoALift + (1.6 - offAoALift) * poweredAuth);
    liftMag = baseLift + dynLiftGain * clAoa * vSq * (poweredAuth + (1 - poweredAuth) * Math.min(1, Math.pow(vRatio, 2.5)));
  }

  const afLift = -liftMag * uy;
  const ayLift = liftMag * ux;

  vf = Math.max(80, vf + (afEngine + afDrag + afLift) * dt);
  vy = vy + (ayEngine + ayDrag + ayLift - gravity) * dt;

  player.vx = dir * vf;
  player.vy = vy;
  player.speed = Math.hypot(vf, vy);
  player.aoa = aoa;
  player.liftRatio = clamp((ayLift + fallDragY) / Math.max(1, gravity), 0, 2);
  player.stallVy = Math.max(0, -vy);
  const effectivePitch = aeroPitch;

  player.x += player.vx * dt;
  player.y += player.vy * dt;

  // Auto U-turn softly at world edges
  if (player.x >= MAX_X - 180 && player.dir === 1) {
    player.x = MAX_X - 180;
    player.turnTimer = dt;
    player.turnDuration = turnDur;
    player.turnStartDir = 1;
    player.turnStartSpeed = Math.max(180, player.speed);
    player.turnHoldProgress = 0;
    player.turnFromWindup = false;
    player.oppHoldTime = 0;
  } else if (player.x <= MIN_X + 180 && player.dir === -1) {
    player.x = MIN_X + 180;
    player.turnTimer = dt;
    player.turnDuration = turnDur;
    player.turnStartDir = -1;
    player.turnStartSpeed = Math.max(180, player.speed);
    player.turnHoldProgress = 0;
    player.turnFromWindup = false;
    player.oppHoldTime = 0;
  }

  if (player.y <= 0) {
    const impactVy = Math.max(0, -player.vy);
    const impactVx = Math.abs(player.vx);
    const momentumSpeed = Math.hypot(impactVx, impactVy);
    const onStrip = isOnFriendlyPad(player);
    const minNoseDownTol = cfg.landingMinNoseDownPitch ?? 0.06;
    const noseSafeForLanding = player.pitch >= -minNoseDownTol;

    if (onStrip && noseSafeForLanding) {
      const evalRes = evaluateP47LandingSpeed(impactVx, player.maxHp, cfg);
      if (evalRes.fatal) {
        player.y = 0;
        player.vy = 0;
        player.hp = 0;
        state.events.push({
          type: "hard_landing",
          playerId: player.id,
          x: player.x,
          damage: player.maxHp,
          bounced: false,
          onStrip: true,
          zone: evalRes.zone,
          speed: impactVx,
          tick: state.tick
        });
        return "crash";
      }
      if (evalRes.damage > 0) {
        player.hp = Math.max(0, player.hp - evalRes.damage);
        state.events.push({
          type: "hard_landing",
          playerId: player.id,
          x: player.x,
          damage: evalRes.damage,
          bounced: false,
          onStrip: true,
          zone: evalRes.zone,
          speed: impactVx,
          tick: state.tick
        });
        if (player.hp <= 0) {
          player.y = 0;
          player.vy = 0;
          return "crash";
        }
      }
      player.y = 0;
      player.vy = 0;
      player.stallVy = 0;
      player.pitch = 0;
      player.effectivePitch = 0;
      player.throttleOffTime = 0;
      player.throttle = 0;
      player.turnHoldProgress = 0;
      player.turnFromWindup = false;
      player.aoa = 0;
      player.liftRatio = 0;
      player.oppHoldTime = 0;
      player.wavePhase = 0;
      player.speed = impactVx;
      return "ok";
    } else {
      const dmg = onStrip
        ? (10 + impactVy * 0.35 + Math.max(0, -player.pitch - minNoseDownTol) * 110) * (0.6 + momentumSpeed / 320)
        : (28 + impactVy * 0.85 + Math.max(0, -player.pitch) * 70) * (0.55 + momentumSpeed / 300);

      player.hp = Math.max(0, player.hp - dmg);

      if (player.hp > 0) {
        // Survives impact -> bounces back up a little into the air!
        player.y = 2;
        player.throttleOffTime = 0;
        player.throttle = 0;
        player.turnHoldProgress = 0;
        player.turnFromWindup = false;
        player.stallVy = 0;
        player.speed = Math.max(180 * Math.min(1, cfg.bounceSpeedRetention), impactVx * cfg.bounceSpeedRetention);
        const bounceVy = clamp(impactVy * cfg.bounceElasticity + cfg.bounceBaseVy, 24, 180);
        player.pitch = clamp(Math.atan2(bounceVy, Math.max(1, player.speed)), 0.12, 0.36);
        player.vx = player.dir * player.speed * Math.cos(player.pitch);
        player.vy = bounceVy;
        player.effectivePitch = player.pitch;
        state.events.push({ type: "hard_landing", playerId: player.id, x: player.x, damage: dmg, bounced: true, onStrip, tick: state.tick });
        return "ok";
      }

      // Fatal impact -> crash-landing slide along the ground destroying vehicles & troops in path!
      player.y = 0;
      player.vy = 0;
      player.stallVy = 0;
      player.crashing = true;
      player.crashSlideTicks = cfg.crashSlideTicks;
      player.speed = Math.max(210, impactVx * 0.85);
      player.vx = player.dir * player.speed;
      player.pitch = -0.16;
      player.effectivePitch = -0.16;
      state.events.push({ type: "crash_slide_start", playerId: player.id, x: player.x, tick: state.tick });
      return "ok";
    }
  } else if (player.y > CEILING_Y) {
    player.y = CEILING_Y;
    if (player.vy > 0) player.vy = 0;
    if (player.pitch > 0) player.pitch = 0;
  }

  // Expose effective nose pitch for straight-trajectory firing
  player.effectivePitch = effectivePitch;
  return "ok";
}

function updateWeapons(state, player, input) {
  const cfg = AIRCRAFT_CONFIG[player.aircraftType];

  if (player.primaryCooldown > 0) player.primaryCooldown -= 1;
  if (player.secondaryCooldown > 0) player.secondaryCooldown -= 1;

  // Primary Weapon (A): 60 Hz Burst-Fire Reservoir Mechanic
  const canFire = player.turnTimer === 0 && (!player.landedAtBase || player.y > 4);
  if (input.firePrimary && canFire) {
    player.primaryIdleTicks = 0;
    if (player.primaryCooldown <= 0) {
      // Helicopter shoots straight out front of cockpit (0 deg + current pitch); P-47 along nose vector
      const angle = player.aircraftType === "heli"
        ? player.pitch + (cfg.primaryAngleDeg * Math.PI) / 180
        : (player.effectivePitch ?? player.pitch);
      const speed = cfg.primarySpeed;
      const forwardCarry = player.aircraftType === "p47"
        ? Math.max(0, player.speed || Math.abs(player.vx))
        : Math.max(0, player.vx * player.dir);
      const muzzleSpeed = speed + forwardCarry;
      const vx = player.dir * muzzleSpeed * Math.cos(angle);
      const vy = muzzleSpeed * Math.sin(angle);
      state.projectiles.push({
        id: `proj_${state.nextEntityId++}`,
        kind: "bullet",
        ownerId: player.id,
        team: player.team,
        fromAircraft: true,
        x: player.x + player.dir * 38,
        y: player.y + (player.aircraftType === "heli" ? 8 : 18),
        vx,
        vy,
        damage: cfg.primaryDamage,
        distanceTraveled: 0,
        maxRange: cfg.primaryRange,
        fuelBurnedOut: false,
        lifeTicks: 150
      });
      player.primaryCooldown = player.burstReservoir > 0 ? BURST_FIRE_INTERVAL : SLOW_FIRE_INTERVAL;
      state.events.push({ type: "primary_fired", playerId: player.id, burst: player.burstReservoir > 0, tick: state.tick });
    }
    if (player.burstReservoir > 0) {
      player.burstReservoir -= 1;
    }
  } else {
    player.primaryIdleTicks += 1;
    if (player.primaryIdleTicks >= BURST_RECHARGE_DELAY && player.burstReservoir < BURST_MAX_TICKS) {
      player.burstReservoir = Math.min(BURST_MAX_TICKS, player.burstReservoir + BURST_RECHARGE_RATE);
    }
  }

  // Secondary Weapon (S) — tracks single-raid 100% accuracy toward Special Weapon unlock
  if (input.fireSecondary && canFire && player.secondaryAmmo > 0 && player.secondaryCooldown <= 0) {
    player.secondaryAmmo -= 1;
    player.secondaryCooldown = cfg.secondaryCooldownTicks;
    if ((player.raidShotsFired || 0) === 0) {
      player.raidRequiredShots = cfg.maxSecondary;
    }
    player.raidShotsFired = (player.raidShotsFired || 0) + 1;

    if (player.aircraftType === "heli") {
      // Helicopter missile: slight drop beneath heli followed shortly by rapid booster ignition & cruise
      const angle = player.pitch;
      const forwardCarry = Math.max(0, player.vx * player.dir);
      const dropVx = player.dir * (forwardCarry * 0.85 + 45);
      const dropVy = Math.min(0, player.vy * 0.35) - 85;
      const fullDamage = cfg.missileDamage;
      const fullAirDamage = cfg.missileAirDamage ?? cfg.missileDamage;
      state.projectiles.push({
        id: `proj_${state.nextEntityId++}`,
        kind: "heli_missile",
        ownerId: player.id,
        team: player.team,
        fromAircraft: true,
        isPlayerSecondary: true,
        raidId: player.raidId,
        scoredGroundUnitHit: false,
        x: player.x + player.dir * 26,
        y: player.y + 8,
        vx: dropVx,
        vy: dropVy,
        launchDir: player.dir,
        launchAngle: angle,
        targetSpeed: cfg.missileSpeed,
        missileStage: "drop",
        dropTicksRemaining: HELI_MISSILE_DROP_TICKS,
        boostTicksElapsed: 0,
        boostTotalTicks: HELI_MISSILE_BOOST_TICKS,
        boostStartSpeed: 0,
        fullDamage,
        fullAirDamage,
        damage: Math.round(fullDamage * HELI_MISSILE_UNBOOSTED_DAMAGE_MULT),
        airDamage: Math.round(fullAirDamage * HELI_MISSILE_UNBOOSTED_DAMAGE_MULT),
        distanceTraveled: 0,
        maxFuelDistance: Math.max(100, cfg.missileFuelDistance ?? MISSILE_FUEL_DISTANCE),
        fuelBurnedOut: false,
        lifeTicks: 420
      });
    } else {
      // P-47 ballistic dumb bomb: drops inheriting exact plane (vx, vy) momentum
      state.projectiles.push({
        id: `proj_${state.nextEntityId++}`,
        kind: "p47_bomb",
        ownerId: player.id,
        team: player.team,
        fromAircraft: true,
        isPlayerSecondary: true,
        raidId: player.raidId,
        scoredGroundUnitHit: false,
        x: player.x,
        y: player.y + 4,
        vx: player.vx,
        vy: player.vy,
        damage: cfg.bombDamage ?? cfg.secondaryDamage ?? 145,
        airDamage: cfg.bombAirDamage ?? cfg.bombDamage ?? cfg.secondaryDamage ?? 145,
        distanceTraveled: 0,
        fuelBurnedOut: true, // ballistic under gravity
        lifeTicks: 240
      });
    }
    state.events.push({ type: "secondary_fired", playerId: player.id, aircraftType: player.aircraftType, tick: state.tick });
  }
}

export function updateCrashSlide(state, player, dt) {
  const cfg = AIRCRAFT_CONFIG[player.aircraftType] || AIRCRAFT_CONFIG.p47;
  player.y = 0;
  player.vy = 0;
  player.pitch = -0.16;
  player.effectivePitch = -0.16;
  player.speed = Math.max(0, player.speed - (cfg.crashSlideDecel ?? 210) * dt);
  player.vx = player.dir * player.speed;
  player.x = clamp(player.x + player.vx * dt, MIN_X + 60, MAX_X - 60);
  player.rotorPhase += dt * 6;
  player.crashSlideTicks -= 1;

  if (state.tick % 4 === 0) {
    state.events.push({ type: "explosion", x: player.x, y: 8, size: 0.55, tick: state.tick });
  }

  // Wreck drags across the ground destroying any vehicles or troops in its path
  for (const t of state.targets || []) {
    if (t.hp > 0 && Math.abs(t.x - player.x) <= 52) {
      t.hp = 0;
      t.respawnTimer = 6;
      state.events.push({ type: "explosion", x: t.x, y: 18, size: 1.25, tick: state.tick });
      state.events.push({ type: "crash_destroyed_unit", unitId: t.id, kind: t.kind, tick: state.tick });
    }
  }
  const paratroopers = state.paratroopers || [];
  for (let i = paratroopers.length - 1; i >= 0; i--) {
    const p = paratroopers[i];
    if (p.y <= 36 && Math.abs(p.x - player.x) <= 52) {
      state.events.push({ type: "explosion", x: p.x, y: 10, size: 0.6, tick: state.tick });
      state.events.push({ type: "crash_destroyed_unit", unitId: p.id, kind: p.kind, tick: state.tick });
      paratroopers.splice(i, 1);
    }
  }
  for (const u of state.units || []) {
    if (u.hp > 0 && Math.abs(u.x - player.x) <= 52) {
      u.hp = 0;
      state.events.push({ type: "explosion", x: u.x, y: 16, size: 1.15, tick: state.tick });
      state.events.push({ type: "crash_destroyed_unit", unitId: u.id, kind: u.kind, tick: state.tick });
    }
  }
  const civilians = state.civilians || [];
  for (let i = civilians.length - 1; i >= 0; i--) {
    const c = civilians[i];
    if (Math.abs(c.x - player.x) <= 44) {
      killCivilian(state, i, player.team);
      state.events.push({ type: "explosion", x: c.x, y: 10, size: 0.55, tick: state.tick });
    }
  }

  if (player.crashSlideTicks <= 0 || player.speed < 15) {
    player.crashing = false;
    player.alive = false;
    player.hp = 0;
    player.vx = 0;
    player.speed = 0;
    player.respawnTicks = 180;
    state.teamFunds[player.team] = Math.max(0, state.teamFunds[player.team] - 100);
    state.events.push({ type: "explosion", x: player.x, y: 12, size: 1.6, tick: state.tick });
    state.events.push({ type: "player_crashed", playerId: player.id, x: player.x, y: 0, tick: state.tick });
  }
}

function killPlayerAircraft(state, player) {
  if (!player.alive) return;
  player.alive = false;
  player.crashing = false;
  player.crashSlideTicks = 0;
  player.hp = 0;
  player.vx = 0;
  player.vy = 0;
  player.speed = 0;
  player.controllingV2Id = null;
  player.samWarningTicks = 0;
  player.aaWarningTicks = 0;
  player.botAi = null;
  resetPlayerRaidAccuracy(player);
  player.respawnTicks = 180;
  state.teamFunds[player.team] = Math.max(0, state.teamFunds[player.team] - 100);
  state.events.push({ type: "explosion", x: player.x, y: Math.max(12, player.y), size: 1.6, tick: state.tick });
  state.events.push({ type: "player_crashed", playerId: player.id, x: player.x, y: player.y, tick: state.tick });
}

function damageHq(state, hq, dmg, attackerTeam) {
  if (!hq || hq.hp <= 0 || dmg <= 0) return;
  hq.hp = Math.max(0, hq.hp - dmg);
  if (hq.hp <= 0 && !state.winner) {
    state.winner = attackerTeam;
    state.events.push({ type: "match_won", winner: attackerTeam, x: hq.x, tick: state.tick });
  }
}

function damageBunker(state, bunker, dmg) {
  if (!bunker || bunker.hp <= 0 || bunker.owner === "neutral" || dmg <= 0) return;
  bunker.hp = Math.max(0, bunker.hp - dmg);
  if (bunker.hp === 0) {
    bunker.owner = "neutral";
    state.events.push({ type: "bunker_neutralized", bunkerId: bunker.id, x: bunker.x, tick: state.tick });
  }
}

function killCivilian(state, civIndex, attackerTeam) {
  const civ = state.civilians[civIndex];
  if (!civ) return;
  state.teamFunds[attackerTeam] = Math.max(0, state.teamFunds[attackerTeam] - CIVILIAN_KILL_PENALTY);
  state.events.push({ type: "civilian_killed", team: attackerTeam, x: civ.x, penalty: CIVILIAN_KILL_PENALTY, tick: state.tick });
  state.civilians.splice(civIndex, 1);
}

function applyAmbulanceDestroyPenalty(state, amb, attackerTeam) {
  if (!amb || amb.penaltyApplied || !attackerTeam || state.teamFunds[attackerTeam] === undefined) return;
  amb.penaltyApplied = true;
  const passengersLost = amb.passengers?.length || 0;
  const penalty = CIVILIAN_KILL_PENALTY * (1 + passengersLost);
  state.teamFunds[attackerTeam] = Math.max(0, state.teamFunds[attackerTeam] - penalty);
  state.events.push({
    type: "civilian_killed",
    team: attackerTeam,
    x: amb.x,
    penalty,
    unitId: amb.id,
    cause: "ambulance_destroyed",
    passengersLost,
    tick: state.tick
  });
}

function damageAmbulance(state, amb, dmg, attackerTeam) {
  if (!amb || amb.kind !== "ambulance" || amb.hp <= 0 || dmg <= 0) return false;
  const wasAlive = amb.hp > 0;
  amb.hp = Math.max(0, amb.hp - dmg);
  if (attackerTeam) amb.lastDamagedByTeam = attackerTeam;
  if (wasAlive && amb.hp <= 0) {
    applyAmbulanceDestroyPenalty(state, amb, attackerTeam || amb.lastDamagedByTeam);
  }
  return true;
}

function applyCrossfireToAmbulances(state, targetX, hitW, damage, sourceTargetId, alreadyHitSet = null, attackerTeam = null) {
  const ratio = GROUND_BEHAVIOR_CONFIG.ambulanceCrossfireRatio;
  if (!damage || damage <= 0 || ratio <= 0) return;
  const sharedDmg = Math.max(1, Math.round(damage * ratio));
  for (const amb of state.units) {
    if (amb.kind !== "ambulance" || amb.hp <= 0 || amb.id === sourceTargetId) continue;
    if (alreadyHitSet && alreadyHitSet.has(amb.id)) continue;
    if (Math.abs(amb.x - targetX) <= hitW) {
      damageAmbulance(state, amb, sharedDmg, attackerTeam);
      if (alreadyHitSet) alreadyHitSet.add(amb.id);
      state.events.push({
        type: "ambulance_crossfire",
        unitId: amb.id,
        team: amb.team,
        damage: sharedDmg,
        sourceTargetId,
        x: amb.x,
        tick: state.tick
      });
    }
  }
}

function applySplashDamage(state, x, y, team, baseDamage, splashRadius, skipIds = new Set(), crossfiredAmbs = new Set(), allowFriendlyGroundFire = false, onEnemyGroundHit = null) {
  if (!splashRadius || splashRadius <= 0 || baseDamage <= 0) return;
  const skipAmb = !GROUND_BEHAVIOR_CONFIG.ambulanceTargetable;

  const calcFalloff = (dist, minFloor = 0.35) => {
    const core = Math.min(48, splashRadius * 0.3);
    if (dist <= core) return 1;
    return clamp(1 - 0.5 * ((dist - core) / Math.max(1, splashRadius - core)), minFloor, 1);
  };

  for (const u of state.units) {
    if (u.hp <= 0 || (skipAmb && u.kind === "ambulance") || (!allowFriendlyGroundFire && u.team === team) || skipIds.has(u.id)) continue;
    const dist = Math.hypot(u.x - x, Math.max(0, y - 24));
    if (dist <= splashRadius) {
      const dmg = Math.round(baseDamage * calcFalloff(dist));
      u.hp = Math.max(0, u.hp - dmg);
      if (u.team !== team) onEnemyGroundHit?.();
      applyCrossfireToAmbulances(state, u.x, getGroundUnitHitbox(u.kind).hitW, dmg, u.id, crossfiredAmbs, team);
    }
  }

  for (const t of state.targets) {
    if (t.hp <= 0 || (skipAmb && t.kind === "ambulance") || (!allowFriendlyGroundFire && t.team === team) || skipIds.has(t.id)) continue;
    const dist = Math.hypot(t.x - x, Math.max(0, y - 24));
    if (dist <= splashRadius) {
      const dmg = Math.round(baseDamage * calcFalloff(dist));
      t.hp = Math.max(0, t.hp - dmg);
      if (t.hp === 0) t.respawnTimer = 6;
      if (t.team !== team) onEnemyGroundHit?.();
      applyCrossfireToAmbulances(state, t.x, 58, dmg, t.id, crossfiredAmbs, team);
    }
  }

  for (let i = state.paratroopers.length - 1; i >= 0; i--) {
    const p = state.paratroopers[i];
    if ((!allowFriendlyGroundFire && p.team === team) || skipIds.has(p.id)) continue;
    const dist = Math.hypot(p.x - x, p.y - y);
    if (dist <= splashRadius) {
      p.hp = (p.hp ?? 40) - Math.round(baseDamage * calcFalloff(dist));
      if (p.team !== team) onEnemyGroundHit?.();
      if (p.hp <= 0) state.paratroopers.splice(i, 1);
    }
  }

  for (const b of state.bunkers) {
    if (b.owner === "neutral" || (!allowFriendlyGroundFire && b.owner === team) || b.hp <= 0 || skipIds.has(b.id)) continue;
    const dist = Math.abs(b.x - x);
    if (dist <= splashRadius && y <= 120) {
      const dmg = Math.round(baseDamage * calcFalloff(dist, 0.45));
      damageBunker(state, b, dmg);
      applyCrossfireToAmbulances(state, b.x, 62, dmg, b.id, crossfiredAmbs, team);
    }
  }

  const enemyTeam = team === "allied" ? "enemy" : "allied";
  const hq = state.hqs[enemyTeam];
  if (!allowFriendlyGroundFire && hq && hq.hp > 0 && !skipIds.has(`hq_${enemyTeam}`) && Math.abs(hq.x - x) <= splashRadius + 40 && y <= 160) {
    const dist = Math.max(0, Math.abs(hq.x - x) - 40);
    const dmg = Math.round(baseDamage * calcFalloff(dist, 0.45));
    damageHq(state, hq, dmg, team);
    applyCrossfireToAmbulances(state, hq.x, 95, dmg, `hq_${enemyTeam}`, crossfiredAmbs, team);
  }

  // Ambulances are vulnerable to both friendly and enemy explosion splash
  for (const u of state.units) {
    if (u.hp <= 0 || u.kind !== "ambulance" || skipIds.has(u.id) || crossfiredAmbs.has(u.id)) continue;
    const dist = Math.hypot(u.x - x, Math.max(0, y - 24));
    if (dist <= splashRadius) {
      const dmg = Math.round(baseDamage * calcFalloff(dist));
      damageAmbulance(state, u, dmg, team);
      crossfiredAmbs.add(u.id);
    }
  }

  for (let i = state.civilians.length - 1; i >= 0; i--) {
    const c = state.civilians[i];
    if (skipIds.has(c.id)) continue;
    if (Math.abs(c.x - x) <= Math.min(splashRadius, 70) && y <= 65) {
      killCivilian(state, i, team);
    }
  }
}

function findGroundEnemyTarget(state, originX, team, maxRange, opts = {}) {
  const enemyTeam = team === "allied" ? "enemy" : "allied";
  const forwardDir = team === "allied" ? 1 : -1;
  const heavySet = new Set(["main_battle_tank", "self_propelled_howitzer"]);
  let best = null;
  let bestDist = maxRange + 1;

  const consider = (kind, id, x, y, ref) => {
    if (opts.forwardOnly && (x - originX) * forwardDir < -30) return;
    const dist = Math.abs(x - originX);
    if (dist <= maxRange && dist < bestDist) {
      bestDist = dist;
      best = { kind, id, x, y, dist, ref };
    }
  };

  const skipAmb = !GROUND_BEHAVIOR_CONFIG.ambulanceTargetable;
  for (const u of state.units) {
    if (u.hp <= 0 || u.team === team || (skipAmb && u.kind === "ambulance")) continue;
    if (opts.unarmoredOnly && heavySet.has(u.kind)) continue;
    consider(u.kind, u.id, u.x, u.kind === "infantry" ? 12 : 24, u);
  }
  for (const t of state.targets) {
    if (t.hp <= 0 || t.team === team || (skipAmb && t.kind === "ambulance")) continue;
    if (opts.unarmoredOnly && heavySet.has(t.kind)) continue;
    consider(t.kind, t.id, t.x, 24, t);
  }
  for (const p of state.paratroopers) {
    if (p.team === team || p.y > 24) continue;
    consider("paratrooper", p.id, p.x, p.y + 10, p);
  }
  if (opts.includeBunkers !== false) {
    for (const b of state.bunkers) {
      if (b.owner !== enemyTeam || b.hp <= 0) continue;
      consider("bunker", b.id, b.x, 36, b);
    }
  }
  if (opts.includeHq !== false) {
    const hq = state.hqs[enemyTeam];
    if (hq && hq.hp > 0) {
      consider("hq", `hq_${enemyTeam}`, hq.x, 55, hq);
    }
  }
  return best;
}

function findLowAirEnemyTarget(state, originX, originY, team, maxRange) {
  const forwardDir = team === "allied" ? 1 : -1;
  let best = null;
  let bestDist = maxRange + 1;

  for (const p of Object.values(state.players)) {
    if (!p.alive || p.crashing || p.team === team) continue;
    const dxForward = (p.x - originX) * forwardDir;
    // Never fire overhead or backwards; target must lie in front along horizontal line of fire
    if (dxForward < 10 || dxForward > maxRange) continue;
    const targetCenterY = p.y + 22;
    if (Math.abs(targetCenterY - originY) > 32) continue;
    if (dxForward < bestDist) {
      bestDist = dxForward;
      best = { targetType: "player", id: p.id, x: p.x, y: originY, dist: dxForward, ref: p };
    }
  }
  return best;
}

function findAirEnemyTarget(state, originX, originY, team, maxRange, opts = {}) {
  let best = null;
  let bestDist = maxRange + 1;

  const consider = (targetType, id, x, y, vx, vy, ref) => {
    const dist = Math.hypot(x - originX, y - originY);
    if (dist <= maxRange && dist < bestDist) {
      bestDist = dist;
      best = { targetType, id, x, y, vx, vy, dist, ref };
    }
  };

  for (const p of Object.values(state.players)) {
    if (!p.alive || p.crashing || p.team === team || p.y <= 15) continue;
    consider("player", p.id, p.x, p.y + 22, p.vx || 0, p.vy || 0, p);
  }
  for (const b52 of state.b52s) {
    if (!b52.alive || b52.hp <= 0 || b52.team === team) continue;
    consider("b52", b52.id, b52.x, b52.y, b52.vx || 0, 0, b52);
  }
  for (const v2 of state.v2s) {
    if (!v2.alive || v2.hp <= 0 || v2.team === team) continue;
    consider("v2", v2.id, v2.x, v2.y, v2.vx || 0, v2.vy || 0, v2);
  }
  if (opts.includeParatroopers) {
    for (const para of state.paratroopers) {
      if (para.team === team || para.phase !== "descent" || para.y <= 15) continue;
      consider("paratrooper", para.id, para.x, para.y + 12, para.vx || 0, para.vy || 0, para);
    }
  }
  return best;
}

function launchUnguidedSamMissile(state, team, originX, originY, target, intercept, samDamage) {
  state.projectiles.push({
    id: `proj_${state.nextEntityId++}`,
    kind: "sam_missile",
    guided: false,
    samProfile: intercept.profile,
    team,
    x: originX,
    y: originY,
    vx: intercept.vx,
    vy: intercept.vy,
    speed: intercept.speed,
    damage: samDamage,
    targetType: target.targetType,
    targetId: target.id,
    predictedX: intercept.predictedX,
    predictedY: intercept.predictedY,
    spoofedByFlareId: null,
    lifeTicks: clamp(Math.ceil((intercept.t + 0.65) * TICK_RATE), 90, 220)
  });
  if (target.targetType === "player" && target.ref) {
    target.ref.aaWarningTicks = Math.max(target.ref.aaWarningTicks || 0, 75);
  }
  state.events.push({
    type: "sam_launched",
    team,
    targetId: target.id,
    x: originX,
    guided: false,
    profile: intercept.profile,
    speed: intercept.speed,
    predictedX: intercept.predictedX,
    predictedY: intercept.predictedY,
    tick: state.tick
  });
}

function fireGroundProjectile(state, unit, kind, _targetX, _targetY, damage, speed, opts = {}) {
  const fireDir = unit.dir || (unit.team === "allied" ? 1 : -1);
  const fireX = unit.x + fireDir * 26;
  const fireY = opts.originY ?? 22;

  state.projectiles.push({
    id: `proj_${state.nextEntityId++}`,
    kind,
    team: unit.team,
    ownerId: unit.id,
    originX: fireX,
    x: fireX,
    y: fireY,
    vx: fireDir * speed,
    vy: 0,
    damage,
    splashRadius: opts.splashRadius || 0,
    fuelBurnedOut: false,
    lifeTicks: opts.lifeTicks || 80
  });
}

function updateGroundUnits(state) {
  const { minX, maxX } = getWorldBounds(state);
  // First pass: reset repair marker and project Supply Truck [7] +25 HP/s aura + ammo resupply
  for (const u of state.units) {
    u.repairedThisTick = false;
  }
  const supCfg = UNIT_CONFIG.supply_truck;
  for (const truck of state.units) {
    if (truck.hp <= 0 || truck.kind !== "supply_truck") continue;
    for (const ally of state.units) {
      if (ally.id === truck.id || ally.hp <= 0 || ally.team !== truck.team) continue;
      if (Math.abs(ally.x - truck.x) <= supCfg.auraRadius) {
        if (ally.hp < ally.maxHp) {
          ally.hp = Math.min(ally.maxHp, ally.hp + supCfg.healRate * DT);
        }
        ally.repairedThisTick = true;
        if (GROUND_BEHAVIOR_CONFIG.supplyReloadBoost && ally.fireCooldown > 0) {
          ally.fireCooldown = Math.max(0, ally.fireCooldown - 1);
        }
      }
    }
  }

  // Second pass: unit destruction, APC troop drops, and per-class AI
  for (let i = state.units.length - 1; i >= 0; i--) {
    const u = state.units[i];
    if (u.hp <= 0) {
      if (u.kind === "ambulance" && !u.penaltyApplied) {
        const crasher = Object.values(state.players).find(
          (p) => (p.crashing || (!p.alive && p.y <= 5)) && Math.abs(p.x - u.x) <= 80
        );
        const culprit = u.lastDamagedByTeam || crasher?.team || null;
        if (culprit) applyAmbulanceDestroyPenalty(state, u, culprit);
      }
      state.events.push({ type: "unit_destroyed", unitId: u.id, kind: u.kind, team: u.team, x: u.x, tick: state.tick });
      state.units.splice(i, 1);
      continue;
    }

    if (u.fireCooldown > 0) u.fireCooldown -= 1;
    if (u.samCooldown > 0) u.samCooldown -= 1;
    if ((u.pickupGraceTicks || 0) > 0) u.pickupGraceTicks -= 1;

    const forwardDir = u.team === "allied" ? 1 : -1;
    const enemyTeam = u.team === "allied" ? "enemy" : "allied";
    const enemyHqX = state.hqs?.[enemyTeam]?.x ?? BASES[enemyTeam].hqX;
    const speedMult = getGroundUnitSpeedMultiplier(u);
    const isDamaged = u.hp < u.maxHp;

    if (u.kind === "infantry") {
      const cfg = UNIT_CONFIG.infantry;
      const effectiveSpeed = cfg.speed * speedMult;
      u.dir = forwardDir;
      if (cfg.canCaptureBunker) {
        const capturable = state.bunkers.find(
          (b) => Math.abs(b.x - u.x) <= 22 && b.owner !== u.team && (b.owner === "neutral" || b.hp <= 0)
        );
        if (capturable) {
          capturable.owner = u.team;
          capturable.hp = capturable.maxHp;
          ensureTeamStats(state, u.team).bunkersCaptured += 1;
          state.events.push({ type: "bunker_captured", bunkerId: capturable.id, team: u.team, tick: state.tick });
          state.units.splice(i, 1);
          continue;
        }
      }

      const tgt = findGroundEnemyTarget(state, u.x, u.team, cfg.range, { forwardOnly: true });
      if (tgt) {
        u.vx = 0;
        if (!u.passiveDummy && u.fireCooldown <= 0) {
          fireGroundProjectile(state, u, "bullet", tgt.x, tgt.y, cfg.damage, cfg.projSpeed, { originY: 14, lifeTicks: 40 });
          u.fireCooldown = getGroundUnitFireCooldown(cfg.fireCooldownTicks, u);
        }
      } else if (u.holdPosition) {
        u.vx = 0;
      } else {
        const lowAirTgt = findLowAirEnemyTarget(state, u.x, 14, u.team, cfg.range);
        if (lowAirTgt && u.fireCooldown <= 0) {
          fireGroundProjectile(state, u, "bullet", lowAirTgt.x, lowAirTgt.y, cfg.damage, cfg.projSpeed, { originY: 14, lifeTicks: 45 });
          u.fireCooldown = getGroundUnitFireCooldown(cfg.fireCooldownTicks, u);
        }
        u.vx = forwardDir * effectiveSpeed;
        u.x = clamp(u.x + u.vx * DT, minX + 60, maxX - 60);
        u.walkPhase += DT * 10 * speedMult;
      }
      continue;
    }

    if (u.kind === "aa_flak_truck") {
      const cfg = UNIT_CONFIG.aa_truck;
      const effectiveSpeed = cfg.speed * speedMult;
      u.dir = forwardDir;

      const airTarget = findAirEnemyTarget(state, u.x, 34, u.team, cfg.visualRange, { includeParatroopers: false });
      if (airTarget) {
        const tvx = airTarget.vx ?? 0;
        const tvy = airTarget.vy ?? 0;
        if (u.samTrack && u.samTrack.targetId === airTarget.id) {
          const instAx = (tvx - u.samTrack.vx) / DT;
          const instAy = (tvy - u.samTrack.vy) / DT;
          u.samTrack.ax = u.samTrack.ax * 0.75 + instAx * 0.25;
          u.samTrack.ay = u.samTrack.ay * 0.75 + instAy * 0.25;
          u.samTrack.vx = tvx;
          u.samTrack.vy = tvy;
          u.samTrack.ticks += 1;
        } else {
          u.samTrack = {
            targetId: airTarget.id,
            vx: tvx,
            vy: tvy,
            ax: 0,
            ay: 0,
            ticks: 1
          };
        }
      } else {
        u.samTrack = null;
      }

      if (airTarget && !u.passiveDummy && u.samCooldown <= 0) {
        const intercept = planSamInterception(u.x, 34, airTarget, u.samTrack, {
          damaged: isDamaged && GROUND_BEHAVIOR_CONFIG.damageDegradationEnabled && GROUND_BEHAVIOR_CONFIG.damagedAaSlowOnly
        });
        if (intercept) {
          launchUnguidedSamMissile(state, u.team, u.x, 34, airTarget, intercept, cfg.samDamage);
          u.samCooldown = getGroundUnitFireCooldown(cfg.samCooldownTicks, u);
        }
      }

      const groundTarget = findGroundEnemyTarget(state, u.x, u.team, cfg.groundRange, { forwardOnly: true });
      if (groundTarget) {
        u.vx = 0;
        if (!u.passiveDummy && u.fireCooldown <= 0) {
          fireGroundProjectile(state, u, "bullet", groundTarget.x, groundTarget.y, cfg.groundDamage, cfg.groundProjSpeed, {
            originY: 26,
            lifeTicks: 45
          });
          u.fireCooldown = getGroundUnitFireCooldown(cfg.groundFireCooldownTicks, u);
        }
      } else if (u.holdPosition) {
        u.vx = 0;
      } else {
        const lowAirTgt = findLowAirEnemyTarget(state, u.x, 26, u.team, cfg.groundRange);
        if (lowAirTgt && !u.passiveDummy && u.fireCooldown <= 0) {
          fireGroundProjectile(state, u, "bullet", lowAirTgt.x, lowAirTgt.y, cfg.groundDamage, cfg.groundProjSpeed, {
            originY: 26,
            lifeTicks: 45
          });
          u.fireCooldown = getGroundUnitFireCooldown(cfg.groundFireCooldownTicks, u);
        }
        u.vx = forwardDir * effectiveSpeed;
        u.x = clamp(u.x + u.vx * DT, minX + 60, maxX - 60);
      }
      continue;
    }

    if (u.kind === "main_battle_tank") {
      const cfg = UNIT_CONFIG.mbt;
      const effectiveSpeed = cfg.speed * speedMult;
      u.dir = forwardDir;
      const tgt = findGroundEnemyTarget(state, u.x, u.team, cfg.range, { forwardOnly: true });
      if (tgt) {
        u.vx = 0;
        if (!u.passiveDummy && u.fireCooldown <= 0) {
          fireGroundProjectile(state, u, "tank_shell", tgt.x, tgt.y, cfg.damage, cfg.projSpeed, { originY: 26, lifeTicks: 55 });
          u.fireCooldown = getGroundUnitFireCooldown(cfg.fireCooldownTicks, u);
        }
      } else if (u.holdPosition) {
        u.vx = 0;
      } else {
        const lowAirTgt = findLowAirEnemyTarget(state, u.x, 26, u.team, cfg.range);
        if (lowAirTgt && u.fireCooldown <= 0) {
          fireGroundProjectile(state, u, "tank_shell", lowAirTgt.x, lowAirTgt.y, cfg.damage, cfg.projSpeed, { originY: 26, lifeTicks: 55 });
          u.fireCooldown = getGroundUnitFireCooldown(cfg.fireCooldownTicks, u);
        }
        u.vx = forwardDir * effectiveSpeed;
        u.x = clamp(u.x + u.vx * DT, minX + 60, maxX - 60);
      }
      continue;
    }

    if (u.kind === "self_propelled_howitzer") {
      const cfg = UNIT_CONFIG.howitzer;
      const effectiveSpeed = cfg.speed * speedMult;
      u.dir = forwardDir;
      const tgt = findGroundEnemyTarget(state, u.x, u.team, cfg.range, { forwardOnly: true });
      if (tgt) {
        u.vx = 0;
        if (!u.passiveDummy && u.fireCooldown <= 0) {
          fireGroundProjectile(state, u, "howitzer_shell", tgt.x, tgt.y, cfg.damage, cfg.projSpeed, {
            originY: 28,
            splashRadius: cfg.splashRadius,
            lifeTicks: 100
          });
          u.fireCooldown = getGroundUnitFireCooldown(cfg.fireCooldownTicks, u);
        }
      } else if (u.holdPosition) {
        u.vx = 0;
      } else {
        const lowAirTgt = findLowAirEnemyTarget(state, u.x, 28, u.team, cfg.range);
        if (lowAirTgt && u.fireCooldown <= 0) {
          fireGroundProjectile(state, u, "howitzer_shell", lowAirTgt.x, lowAirTgt.y, cfg.damage, cfg.projSpeed, {
            originY: 28,
            splashRadius: cfg.splashRadius,
            lifeTicks: 100
          });
          u.fireCooldown = getGroundUnitFireCooldown(cfg.fireCooldownTicks, u);
        }
        u.vx = forwardDir * effectiveSpeed;
        u.x = clamp(u.x + u.vx * DT, minX + 60, maxX - 60);
      }
      continue;
    }

    if (u.kind === "ambulance") {
      const cfg = UNIT_CONFIG.ambulance;
      const effectiveSpeed = cfg.speed * speedMult;
      const homeHqX = state.hqs?.[u.team]?.x ?? BASES[u.team].hqX;
      // Each team's ambulance always faces away from its base (both outbound and reversing)
      u.dir = forwardDir;

      if (u.holdPosition) {
        u.vx = 0;
        continue;
      }

      if (u.offboarding) {
        u.vx = 0;
        const stillOffboarding = (state.offboardingCivilians || []).some((c) => c.batchId === u.offboardBatchId);
        if (!stillOffboarding) {
          state.events.push({ type: "ambulance_retired", unitId: u.id, team: u.team, tick: state.tick });
          state.units.splice(i, 1);
        }
        continue;
      }

      if (!u.returningToBase) {
        let farthestTargetX = null;
        const activeSpots = state.civilianSpawner?.activeSpots || [];
        if (activeSpots.length > 0) {
          let maxDist = -Infinity;
          for (const spot of activeSpots) {
            const distFromBase = (spot.x - homeHqX) * forwardDir;
            if (distFromBase > maxDist) {
              maxDist = distFromBase;
              farthestTargetX = spot.x + forwardDir * 65;
            }
          }
        } else if (state.civilians.length > 0) {
          let maxDist = -Infinity;
          for (const c of state.civilians) {
            const distFromBase = (c.x - homeHqX) * forwardDir;
            if (distFromBase > maxDist) {
              maxDist = distFromBase;
              farthestTargetX = c.x;
            }
          }
        }

        if (
          u.passengers.length >= u.cabinCapacity
          || farthestTargetX === null
          || (u.x - farthestTargetX) * forwardDir >= 0
        ) {
          u.returningToBase = true;
        } else {
          u.vx = forwardDir * effectiveSpeed;
          u.x = clamp(u.x + u.vx * DT, minX + 60, maxX - 60);
        }
      }

      if (u.returningToBase) {
        // Reverse back toward Main Base HQ while keeping orientation facing away from base
        u.dir = forwardDir;
        if ((u.x - homeHqX) * forwardDir > 135) {
          u.vx = -forwardDir * effectiveSpeed;
          u.x = clamp(u.x + u.vx * DT, minX + 60, maxX - 60);
        } else {
          u.vx = 0;
          if (u.passengers.length > 0) {
            const count = u.passengers.length;
            u.passengers = [];
            u.offboarding = true;
            u.offboardBatchId = startCivilianOffboard(state, {
              team: u.team,
              sourceX: u.x,
              count,
              by: "ambulance",
              unitId: u.id
            });
          } else {
            state.events.push({ type: "ambulance_retired", unitId: u.id, team: u.team, tick: state.tick });
            state.units.splice(i, 1);
          }
        }
      }
      continue;
    }

    if (u.kind === "supply_truck") {
      const cfg = UNIT_CONFIG.supply_truck;
      const effectiveSpeed = cfg.speed * speedMult;
      u.dir = forwardDir;
      if (u.holdPosition) {
        u.vx = 0;
        continue;
      }
      const combatTypes = new Set(["main_battle_tank", "self_propelled_howitzer", "aa_flak_truck"]);
      const allies = state.units.filter((other) => other.id !== u.id && other.hp > 0 && other.team === u.team && combatTypes.has(other.kind));
      let targetX = enemyHqX - forwardDir * 240;
      if (allies.length > 0) {
        allies.sort((a, b) => (b.x - a.x) * forwardDir);
        targetX = allies[0].x - forwardDir * 95;
      }
      const groundThreat = findGroundEnemyTarget(state, u.x, u.team, 220, { forwardOnly: true });
      const forwardDelta = (targetX - u.x) * forwardDir;
      if (forwardDelta > 16 && !groundThreat) {
        u.vx = forwardDir * effectiveSpeed;
        u.x = clamp(u.x + u.vx * DT, minX + 60, maxX - 60);
      } else {
        u.vx = 0;
      }
    }
  }
}

function updateDefenses(state) {
  // Bunkers fire only at ground enemies (bases and bunkers do not fire AA flak or SAMs)
  const bCfg = DEFENSE_CONFIG.bunker;
  for (const b of state.bunkers) {
    if (b.owner === "neutral" || b.hp <= 0 || b.passiveDummy) continue;
    if (b.fireCooldown > 0) b.fireCooldown -= 1;
    if (b.fireCooldown > 0) continue;

    const tgt = findGroundEnemyTarget(state, b.x, b.owner, bCfg.range, { includeBunkers: false, includeHq: false });
    if (tgt) {
      const fireDir = tgt.x >= b.x ? 1 : -1;
      const fireX = b.x + fireDir * 34;
      state.projectiles.push({
        id: `proj_${state.nextEntityId++}`,
        kind: "bullet",
        team: b.owner,
        ownerId: b.id,
        originX: fireX,
        x: fireX,
        y: 24,
        vx: fireDir * bCfg.projSpeed,
        vy: 0,
        damage: bCfg.damage,
        fuelBurnedOut: false,
        lifeTicks: 55
      });
      b.fireCooldown = bCfg.fireCooldownTicks;
    }
  }

}

function updateB52s(state) {
  const cfg = STRATEGIC_CONFIG.b52_raid;
  for (let i = state.b52s.length - 1; i >= 0; i--) {
    const b52 = state.b52s[i];
    if (!b52.alive || b52.hp <= 0) {
      b52.alive = false;
      state.events.push({ type: "b52_destroyed", b52Id: b52.id, team: b52.team, x: b52.x, y: b52.y, tick: state.tick });
      state.events.push({ type: "explosion", x: b52.x, y: b52.y, size: 2.6, tick: state.tick });
      state.b52s.splice(i, 1);
      continue;
    }

    b52.x += b52.vx * DT;
    const stripStart = b52.targetX - b52.dir * (b52.stripWidth * 0.5);
    const progress = (b52.x - stripStart) * b52.dir;

    while (b52.bombsDropped < b52.bombsTotal && progress >= (b52.bombsDropped / b52.bombsTotal) * b52.stripWidth) {
      state.projectiles.push({
        id: `proj_${state.nextEntityId++}`,
        kind: "b52_bomb",
        team: b52.team,
        fromAircraft: true,
        ownerId: b52.ownerId,
        x: b52.x,
        y: b52.y - 16,
        vx: b52.vx * 0.35,
        vy: -45,
        damage: cfg.bombDamage,
        splashRadius: cfg.bombSplashRadius,
        fuelBurnedOut: true,
        lifeTicks: 360
      });
      b52.bombsDropped += 1;
      state.events.push({ type: "b52_bomb_dropped", b52Id: b52.id, x: b52.x, y: b52.y, count: b52.bombsDropped, tick: state.tick });
    }

    if (b52.x < MIN_X - 360 || b52.x > MAX_X + 360) {
      state.b52s.splice(i, 1);
    }
  }
}

function detonateV2(state, v2) {
  const cfg = STRATEGIC_CONFIG.v2_missile;
  const hitY = Math.max(0, v2.y);
  applySplashDamage(state, v2.x, hitY, v2.team, cfg.damage, cfg.splashRadius, new Set(), new Set(), true);
  const owner = state.players[v2.ownerId];
  if (owner && owner.controllingV2Id === v2.id) {
    owner.controllingV2Id = null;
  }
  v2.alive = false;
  state.events.push({ type: "v2_detonated", v2Id: v2.id, team: v2.team, x: v2.x, y: hitY, tick: state.tick });
  state.events.push({ type: "explosion", x: v2.x, y: Math.max(14, hitY), size: 2.8, tick: state.tick });
}

function updateV2s(state, inputsByPlayer) {
  const cfg = STRATEGIC_CONFIG.v2_missile;
  for (let i = state.v2s.length - 1; i >= 0; i--) {
    const v2 = state.v2s[i];
    if (!v2.alive || v2.hp <= 0) {
      const owner = state.players[v2.ownerId];
      if (owner && owner.controllingV2Id === v2.id) owner.controllingV2Id = null;
      v2.alive = false;
      state.events.push({ type: "v2_intercepted", v2Id: v2.id, team: v2.team, x: v2.x, y: v2.y, tick: state.tick });
      state.events.push({ type: "explosion", x: v2.x, y: Math.max(14, v2.y), size: 2.0, tick: state.tick });
      state.v2s.splice(i, 1);
      continue;
    }

    v2.fuelTicks -= 1;
    v2.launchGraceTicks = Math.max(0, v2.launchGraceTicks - 1);

    const inp = inputsByPlayer[v2.ownerId] || {};
    const hInput = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    const vInput = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);

    if (vInput !== 0) {
      v2.pitch = clamp(v2.pitch + vInput * 2.2 * DT, -1.35, 1.35);
    } else if (v2.y > 180 && v2.pitch > 0.04) {
      v2.pitch = Math.max(0.02, v2.pitch - 1.4 * DT);
    }

    if (hInput !== 0) {
      if (hInput === v2.dir) {
        v2.speed = Math.min(cfg.maxSpeed, v2.speed + 240 * DT);
      } else {
        v2.speed = Math.max(cfg.minSpeed, v2.speed - 220 * DT);
      }
    }

    if (v2.fuelTicks <= 0) {
      v2.pitch = Math.max(-1.35, v2.pitch - 1.2 * DT);
    }

    v2.vx = v2.dir * v2.speed * Math.cos(v2.pitch);
    v2.vy = v2.speed * Math.sin(v2.pitch);
    v2.x += v2.vx * DT;
    v2.y = Math.min(CEILING_Y, v2.y + v2.vy * DT);

    let impacted = false;
    if (v2.launchGraceTicks <= 0) {
      const { minX, maxX } = getWorldBounds(state);
      if (v2.y <= 0 || v2.x <= minX + 20 || v2.x >= maxX - 20) {
        impacted = true;
      } else {
        const enemyTeam = v2.team === "allied" ? "enemy" : "allied";
        const hq = state.hqs[enemyTeam];
        if (hq.hp > 0 && Math.abs(v2.x - hq.x) <= 95 && v2.y <= 140) impacted = true;
        if (!impacted) {
          for (const b of state.bunkers) {
            if (b.owner !== "neutral" && b.hp > 0 && Math.abs(v2.x - b.x) <= 60 && v2.y <= 85) {
              impacted = true;
              break;
            }
          }
        }
        if (!impacted && v2.y <= 55) {
          const skipAmb = !GROUND_BEHAVIOR_CONFIG.ambulanceTargetable;
          for (const u of state.units) {
            if (u.hp > 0 && !(skipAmb && u.kind === "ambulance") && Math.abs(v2.x - u.x) <= 45) {
              impacted = true;
              break;
            }
          }
          if (!impacted) {
            for (const t of state.targets) {
              if (t.team !== v2.team && t.hp > 0 && Math.abs(v2.x - t.x) <= 45) {
                impacted = true;
                break;
              }
            }
          }
        }
      }
    }

    if (impacted) {
      detonateV2(state, v2);
      state.v2s.splice(i, 1);
    }
  }
}

function updateCivilians(state) {
  updateCivilianSpawner(state);

  const heliCfg = AIRCRAFT_CONFIG.heli;
  const heliAttract = Math.max(24, heliCfg.civAttractRadius ?? 400);
  const heliAttractMaxAlt = Math.max(heliCfg.civAttractMaxAlt ?? 180, heliCfg.pickupMaxAlt ?? 12);

  for (let i = state.civilians.length - 1; i >= 0; i--) {
    const civ = state.civilians[i];
    civ.animPhase += DT * 6;

    let extractor = null;
    let bestDist = Infinity;

    for (const p of Object.values(state.players)) {
      if (!p.alive || p.crashing || p.aircraftType !== "heli") continue;
      if (p.y > heliAttractMaxAlt || getHeliCivilianCount(p) >= getHeliCivilianCapacity(p)) continue;
      const dist = Math.abs(p.x - civ.x);
      if (dist <= heliAttract && dist < bestDist) {
        bestDist = dist;
        extractor = { kind: "heli", id: p.id, x: p.x, team: p.team, ref: p };
      }
    }

    for (const u of state.units) {
      if (u.hp <= 0 || u.kind !== "ambulance" || u.offboarding || u.passengers.length >= u.cabinCapacity) continue;
      const dist = Math.abs(u.x - civ.x);
      if (dist <= 180 && dist < bestDist) {
        bestDist = dist;
        extractor = { kind: "ambulance", id: u.id, x: u.x, team: u.team, ref: u };
      }
    }

    if (extractor) {
      if (extractor.kind === "heli") {
        const distX = Math.abs(civ.x - extractor.x);
        if (distX <= 24 && isHeliLandedStationary(extractor.ref)) {
          extractor.ref.passengers.push("civilian");
          state.events.push({
            type: "civilian_boarded",
            civilianId: civ.id,
            extractorId: extractor.id,
            extractorKind: extractor.kind,
            team: extractor.team,
            tick: state.tick
          });
          state.civilians.splice(i, 1);
          continue;
        }
        if (distX <= 16) {
          civ.state = "wave";
          civ.vx = 0;
          continue;
        }
      }

      const wantDir = extractor.x >= civ.x ? 1 : -1;
      if (civ.state === "wave" || civ.dir !== wantDir) {
        civ.state = "turn";
        civ.turnTimer = 0.16;
        civ.dir = wantDir;
      } else if (civ.state === "turn") {
        civ.turnTimer -= DT;
        if (civ.turnTimer <= 0) {
          civ.state = "run";
        }
      } else {
        const { minX, maxX } = getWorldBounds(state);
        civ.vx = civ.dir * 64;
        civ.x = clamp(civ.x + civ.vx * DT, minX + 60, maxX - 60);
      }

      if (extractor.kind === "ambulance" && Math.abs(civ.x - extractor.x) <= 24) {
        extractor.ref.passengers.push("civilian");
        state.events.push({
          type: "civilian_boarded",
          civilianId: civ.id,
          extractorId: extractor.id,
          extractorKind: extractor.kind,
          team: extractor.team,
          tick: state.tick
        });
        state.civilians.splice(i, 1);
      }
    } else {
      civ.state = "wave";
      civ.vx = 0;
    }
  }
}

function updateProjectiles(state) {
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const pr = state.projectiles[i];
    pr.lifeTicks -= 1;

    if (pr.kind === "heli_missile" || pr.kind === "p47_missile") {
      if (pr.missileStage === "drop") {
        pr.vy -= GRAVITY * DT;
        pr.x += pr.vx * DT;
        pr.y += pr.vy * DT;
        pr.dropTicksRemaining -= 1;
        if (pr.dropTicksRemaining <= 0) {
          const targetSpeed = pr.targetSpeed || AIRCRAFT_CONFIG.heli.missileSpeed;
          const launchDir = pr.launchDir || 1;
          const launchAngle = pr.launchAngle || 0;
          pr.missileStage = "boost";
          pr.boostTicksElapsed = 0;
          pr.boostTotalTicks = pr.boostTotalTicks || HELI_MISSILE_BOOST_TICKS;
          pr.boostStartSpeed = clamp(Math.abs(pr.vx), 200, targetSpeed * 0.45);
          pr.vx = launchDir * pr.boostStartSpeed * Math.cos(launchAngle);
          pr.vy = pr.boostStartSpeed * Math.sin(launchAngle);
          state.events.push({ type: "missile_booster_ignited", id: pr.id, x: pr.x, y: pr.y, tick: state.tick });
        }
      } else if (pr.missileStage === "boost") {
        const targetSpeed = pr.targetSpeed || AIRCRAFT_CONFIG.heli.missileSpeed;
        const launchDir = pr.launchDir || 1;
        const launchAngle = pr.launchAngle || 0;
        const totalTicks = Math.max(1, pr.boostTotalTicks || HELI_MISSILE_BOOST_TICKS);
        pr.boostTicksElapsed += 1;
        const progress = Math.min(1, pr.boostTicksElapsed / totalTicks);
        const curSpeed = pr.boostStartSpeed + (targetSpeed - pr.boostStartSpeed) * progress;
        pr.vx = launchDir * curSpeed * Math.cos(launchAngle);
        pr.vy = curSpeed * Math.sin(launchAngle);
        const stepDist = Math.hypot(pr.vx * DT, pr.vy * DT);
        pr.x += pr.vx * DT;
        pr.y += pr.vy * DT;
        pr.distanceTraveled += stepDist;
        if (progress >= 1) {
          pr.missileStage = "cruise";
          pr.damage = pr.fullDamage ?? pr.damage;
          pr.airDamage = pr.fullAirDamage ?? pr.airDamage;
        }
      } else if (!pr.fuelBurnedOut) {
        const stepDist = Math.hypot(pr.vx * DT, pr.vy * DT);
        pr.x += pr.vx * DT;
        pr.y += pr.vy * DT;
        pr.distanceTraveled += stepDist;
        if (pr.distanceTraveled >= pr.maxFuelDistance) {
          pr.fuelBurnedOut = true;
          state.events.push({ type: "missile_fuel_cutoff", id: pr.id, x: pr.x, y: pr.y, tick: state.tick });
        }
      } else {
        // Out of fuel -> falls ballistically under gravity
        pr.vy -= GRAVITY * DT;
        pr.vx *= Math.pow(0.82, DT);
        pr.x += pr.vx * DT;
        pr.y += pr.vy * DT;
      }
    } else if (pr.kind === "p47_bomb" || pr.kind === "heli_bomb" || pr.kind === "b52_bomb") {
      pr.vy -= GRAVITY * DT;
      pr.x += pr.vx * DT;
      pr.y += pr.vy * DT;
    } else if (pr.kind === "sam_missile") {
      if (pr.guided === false) {
        // AA Flak Truck unguided SAMs fly strictly in a straight line (no mid-flight homing)
        pr.x += pr.vx * DT;
        pr.y += pr.vy * DT;
      } else {
        let targetPos = null;
        if (pr.targetType === "player") {
          const tp = state.players[pr.targetId];
          if (tp && tp.alive) targetPos = { x: tp.x, y: tp.y + 18, ref: tp };
        } else if (pr.targetType === "b52") {
          const b52 = state.b52s.find((b) => b.id === pr.targetId && b.alive);
          if (b52) targetPos = { x: b52.x, y: b52.y };
        } else if (pr.targetType === "v2") {
          const v2 = state.v2s.find((v) => v.id === pr.targetId && v.alive);
          if (v2) targetPos = { x: v2.x, y: v2.y };
        }

        if (targetPos) {
          const desired = Math.atan2(targetPos.y - pr.y, targetPos.x - pr.x);
          const cur = Math.atan2(pr.vy, pr.vx);
          let diff = desired - cur;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const maxTurn = 3.2 * DT;
          const nextAng = cur + clamp(diff, -maxTurn, maxTurn);
          pr.vx = Math.cos(nextAng) * pr.speed;
          pr.vy = Math.sin(nextAng) * pr.speed;
        }

        pr.x += pr.vx * DT;
        pr.y += pr.vy * DT;
      }
    } else {
      // bullet, tank_shell, howitzer_shell, flak_shell — strictly straight-line trajectory
      pr.x += pr.vx * DT;
      pr.y += pr.vy * DT;
      pr.distanceTraveled = (pr.distanceTraveled || 0) + Math.hypot(pr.vx * DT, pr.vy * DT);
    }

    let hit = false;
    const skipSplash = new Set();
    const crossfiredAmbs = new Set();
    const isAntiAirProj = pr.kind === "flak_shell" || pr.kind === "sam_missile";
    const isUnboostedHeliMissile =
      pr.kind === "heli_missile" &&
      (pr.missileStage === "drop" || pr.missileStage === "boost");
    const impactScale = isUnboostedHeliMissile ? HELI_MISSILE_UNBOOSTED_DAMAGE_MULT : 1;
    const airHitDamage = pr.airDamage ?? pr.damage;
    const isAircraftProj = Boolean(
      pr.fromAircraft ||
      pr.kind === "p47_bomb" ||
      pr.kind === "heli_bomb" ||
      pr.kind === "b52_bomb" ||
      pr.kind === "heli_missile" ||
      pr.kind === "p47_missile"
    );
    const canHitAir =
      pr.kind === "bullet" ||
      pr.kind === "heli_missile" ||
      pr.kind === "p47_missile" ||
      pr.kind === "p47_bomb" ||
      pr.kind === "tank_shell" ||
      pr.kind === "howitzer_shell" ||
      isAntiAirProj;

    // Air targets (enemy aircraft, B-52, V2) — friendly fire passes harmlessly through friendly aircraft
    if (canHitAir) {
      for (const other of Object.values(state.players)) {
        if (!other.alive || other.crashing || other.team === pr.team) continue;
        const dx = pr.x - other.x;
        const dy = pr.y - (other.y + 22);
        if (dx * dx + dy * dy <= 34 * 34) {
          other.hp = Math.max(0, other.hp - airHitDamage);
          hit = true;
          state.events.push({
            type: "explosion",
            x: pr.x,
            y: pr.y,
            size: (pr.kind === "bullet" ? 0.4 : 1.2) * impactScale,
            ...(isUnboostedHeliMissile ? { reducedImpact: true } : {}),
            tick: state.tick
          });
          if (other.hp <= 0) {
            killPlayerAircraft(state, other);
          }
          break;
        }
      }

      if (!hit) {
        for (const b52 of state.b52s) {
          if (!b52.alive || b52.hp <= 0 || b52.team === pr.team) continue;
          if (Math.abs(pr.x - b52.x) <= 95 && Math.abs(pr.y - b52.y) <= 42) {
            b52.hp = Math.max(0, b52.hp - airHitDamage);
            hit = true;
            state.events.push({
              type: "explosion",
              x: pr.x,
              y: pr.y,
              size: (pr.kind === "bullet" ? 0.45 : 1.3) * impactScale,
              ...(isUnboostedHeliMissile ? { reducedImpact: true } : {}),
              tick: state.tick
            });
            break;
          }
        }
      }

      if (!hit) {
        for (const v2 of state.v2s) {
          if (!v2.alive || v2.hp <= 0 || v2.team === pr.team) continue;
          if (Math.abs(pr.x - v2.x) <= 32 && Math.abs(pr.y - v2.y) <= 24) {
            v2.hp = Math.max(0, v2.hp - pr.damage);
            hit = true;
            state.events.push({
              type: "explosion",
              x: pr.x,
              y: pr.y,
              size: 1.0 * impactScale,
              ...(isUnboostedHeliMissile ? { reducedImpact: true } : {}),
              tick: state.tick
            });
            break;
          }
        }
      }
    }

    // Ground targets (practice targets, RTS units, paratroopers, bunkers, HQ, ambulances, civilians)
    // Aircraft projectiles can hit their own ground units, paratroopers, and bunkers; ambulances can be hit by any fire
    if (!hit && !isAntiAirProj) {
      const skipAmb = !GROUND_BEHAVIOR_CONFIG.ambulanceTargetable;
      const rearMult = Math.max(1, GROUND_BEHAVIOR_CONFIG.rearHitMultiplier);
      for (const t of state.targets) {
        if (t.hp <= 0 || (!isAircraftProj && t.team === pr.team) || (skipAmb && t.kind === "ambulance")) continue;
        if (Math.abs(pr.x - t.x) <= 58 && pr.y >= 0 && pr.y <= 52) {
          const hitFromBehind = (t.dir === 1 && pr.vx > 0) || (t.dir === -1 && pr.vx < 0);
          const rearHit = hitFromBehind && pr.kind !== "bullet";
          const dmg = rearHit ? Math.round(pr.damage * rearMult) : pr.damage;
          t.hp = Math.max(0, t.hp - dmg);
          if (t.hp === 0) t.respawnTimer = 6;
          if (t.team !== pr.team) recordSecondaryGroundUnitHit(state, pr);
          applyCrossfireToAmbulances(state, t.x, 58, dmg, t.id, crossfiredAmbs, pr.team);
          skipSplash.add(t.id);
          hit = true;
          state.events.push({
            type: "explosion",
            x: pr.x,
            y: Math.max(12, pr.y),
            size: (pr.kind === "bullet" ? 0.35 : 1.3) * impactScale,
            rearHit,
            ...(isUnboostedHeliMissile ? { reducedImpact: true } : {}),
            tick: state.tick
          });
          break;
        }
      }

      if (!hit) {
        for (const u of state.units) {
          if (u.hp <= 0 || (skipAmb && u.kind === "ambulance") || (!isAircraftProj && u.team === pr.team)) continue;
          const { hitW, hitH } = getGroundUnitHitbox(u.kind);
          if (Math.abs(pr.x - u.x) <= hitW && pr.y >= 0 && pr.y <= hitH) {
            const hitFromBehind = (u.dir === 1 && pr.vx > 0) || (u.dir === -1 && pr.vx < 0);
            const uCfg = resolveUnitConfig(u.unitId || u.kind);
            const isArmored = Boolean(uCfg?.heavyArmor);
            const rearHit = isArmored && hitFromBehind && pr.kind !== "bullet";
            const dmg = rearHit ? Math.round(pr.damage * rearMult) : pr.damage;
            u.hp = Math.max(0, u.hp - dmg);
            if (u.team !== pr.team) recordSecondaryGroundUnitHit(state, pr);
            applyCrossfireToAmbulances(state, u.x, hitW, dmg, u.id, crossfiredAmbs, pr.team);
            skipSplash.add(u.id);
            hit = true;
            state.events.push({
              type: "explosion",
              x: pr.x,
              y: Math.max(12, pr.y),
              size: (pr.kind === "bullet" ? 0.35 : 1.25) * impactScale,
              rearHit,
              ...(isUnboostedHeliMissile ? { reducedImpact: true } : {}),
              tick: state.tick
            });
            break;
          }
        }
      }

      if (!hit) {
        for (let pi = state.paratroopers.length - 1; pi >= 0; pi--) {
          const p = state.paratroopers[pi];
          if (!isAircraftProj && p.team === pr.team) continue;
          if (Math.abs(pr.x - p.x) <= 22 && Math.abs(pr.y - (p.y + 12)) <= 20) {
            p.hp = (p.hp ?? 40) - pr.damage;
            if (p.team !== pr.team) recordSecondaryGroundUnitHit(state, pr);
            skipSplash.add(p.id);
            if (p.hp <= 0) state.paratroopers.splice(pi, 1);
            hit = true;
            state.events.push({
              type: "explosion",
              x: pr.x,
              y: Math.max(10, pr.y),
              size: 0.45 * impactScale,
              ...(isUnboostedHeliMissile ? { reducedImpact: true } : {}),
              tick: state.tick
            });
            break;
          }
        }
      }

      if (!hit) {
        for (const b of state.bunkers) {
          if (b.owner === "neutral" || (!isAircraftProj && b.owner === pr.team) || b.hp <= 0) continue;
          if (Math.abs(pr.x - b.x) <= 62 && pr.y >= 0 && pr.y <= 84) {
            damageBunker(state, b, pr.damage);
            applyCrossfireToAmbulances(state, b.x, 62, pr.damage, b.id, crossfiredAmbs, pr.team);
            skipSplash.add(b.id);
            hit = true;
            state.events.push({
              type: "explosion",
              x: pr.x,
              y: Math.max(16, pr.y),
              size: (pr.kind === "bullet" ? 0.35 : 1.2) * impactScale,
              ...(isUnboostedHeliMissile ? { reducedImpact: true } : {}),
              tick: state.tick
            });
            break;
          }
        }
      }

      if (!hit && !isAircraftProj) {
        const enemyTeam = pr.team === "allied" ? "enemy" : "allied";
        const hq = state.hqs[enemyTeam];
        if (hq && hq.hp > 0 && Math.abs(pr.x - hq.x) <= 95 && pr.y >= 0 && pr.y <= 140) {
          damageHq(state, hq, pr.damage, pr.team);
          applyCrossfireToAmbulances(state, hq.x, 95, pr.damage, `hq_${enemyTeam}`, crossfiredAmbs, pr.team);
          skipSplash.add(`hq_${enemyTeam}`);
          hit = true;
          state.events.push({
            type: "explosion",
            x: pr.x,
            y: Math.max(20, pr.y),
            size: (pr.kind === "bullet" ? 0.4 : 1.5) * impactScale,
            ...(isUnboostedHeliMissile ? { reducedImpact: true } : {}),
            tick: state.tick
          });
        }
      }

      if (!hit) {
        for (const u of state.units) {
          if (u.hp <= 0 || u.kind !== "ambulance") continue;
          // Do not hit an overlapped ambulance sitting behind/beside a ground unit's outgoing muzzle
          if (!isAircraftProj && pr.originX !== undefined && (u.x - pr.originX) * pr.vx <= 0) continue;
          const { hitW, hitH } = getGroundUnitHitbox(u.kind);
          if (Math.abs(pr.x - u.x) <= hitW && pr.y >= 0 && pr.y <= hitH) {
            damageAmbulance(state, u, pr.damage, pr.team);
            skipSplash.add(u.id);
            crossfiredAmbs.add(u.id);
            hit = true;
            state.events.push({
              type: "explosion",
              x: pr.x,
              y: Math.max(12, pr.y),
              size: (pr.kind === "bullet" ? 0.35 : 1.1) * impactScale,
              ...(isUnboostedHeliMissile ? { reducedImpact: true } : {}),
              tick: state.tick
            });
            break;
          }
        }
      }

      if (!hit) {
        for (let ci = state.civilians.length - 1; ci >= 0; ci--) {
          const c = state.civilians[ci];
          if (Math.abs(pr.x - c.x) <= 24 && pr.y >= 0 && pr.y <= 28) {
            skipSplash.add(c.id);
            killCivilian(state, ci, pr.team);
            hit = true;
            state.events.push({
              type: "explosion",
              x: pr.x,
              y: 12,
              size: 0.6 * impactScale,
              ...(isUnboostedHeliMissile ? { reducedImpact: true } : {}),
              tick: state.tick
            });
            break;
          }
        }
      }
    }

    if (!hit && pr.y <= 0) {
      hit = true;
      state.events.push({
        type: "explosion",
        x: pr.x,
        y: 6,
        size: (pr.kind === "bullet" || pr.kind === "flak_shell" ? 0.25 : 1.0) * impactScale,
        ...(isUnboostedHeliMissile ? { reducedImpact: true } : {}),
        tick: state.tick
      });
    }

    if (hit && pr.splashRadius > 0 && !isAntiAirProj) {
      applySplashDamage(
        state,
        pr.x,
        Math.max(0, pr.y),
        pr.team,
        pr.damage,
        pr.splashRadius,
        skipSplash,
        crossfiredAmbs,
        isAircraftProj,
        pr.isPlayerSecondary ? () => recordSecondaryGroundUnitHit(state, pr) : null
      );
    }

    const { minX, maxX } = getWorldBounds(state);
    const outOfRange = pr.maxRange > 0 && (pr.distanceTraveled || 0) >= pr.maxRange;
    if (hit || outOfRange || pr.lifeTicks <= 0 || pr.x < minX - 300 || pr.x > maxX + 300 || pr.y > CEILING_Y + 400) {
      if (pr.isPlayerSecondary && !pr.scoredGroundUnitHit) {
        const owner = state.players[pr.ownerId];
        if (owner && owner.raidId === pr.raidId) {
          owner.raidFailed = true;
        }
      }
      state.projectiles.splice(i, 1);
    }
  }
}

function updateAutoProduction(state) {
  if (!state.autoProduction) return;
  if (!state.autoProdCooldown) state.autoProdCooldown = { allied: 0, enemy: 0 };
  if (!state.autoProdCounter) state.autoProdCounter = { allied: 0, enemy: 0 };
  if (!state.autoProdState) {
    state.autoProdState = {
      allied: createTeamAutoProdState(),
      enemy: createTeamAutoProdState()
    };
  }

  for (const team of ["allied", "enemy"]) {
    if (!state.autoProduction[team]) continue;
    if (!state.autoProdState[team]) state.autoProdState[team] = createTeamAutoProdState();
    const ap = state.autoProdState[team];

    if (ap.pauseTicks > 0) {
      ap.pauseTicks -= 1;
      state.autoProdCooldown[team] = ap.pauseTicks;
      continue;
    }
    if (ap.cooldownTicks > 0) {
      ap.cooldownTicks -= 1;
      state.autoProdCooldown[team] = ap.cooldownTicks;
      continue;
    }

    // Pace strictly against the previous AUTO-purchased unit so manual player deployments never disrupt auto pacing
    const dir = team === "allied" ? 1 : -1;
    const gateX = BASES[team].hqX + dir * 120;
    const lastAuto = ap.lastUnitId
      ? state.units.find((u) => u.id === ap.lastUnitId && u.hp > 0 && u.autoPurchased)
      : null;
    if (lastAuto) {
      const distFromGate = (lastAuto.x - gateX) * dir;
      if (distFromGate < AUTO_PRODUCTION_GATE_CLEARANCE) {
        if (Math.abs(lastAuto.vx) < 1) {
          ap.gateStallTicks = (ap.gateStallTicks || 0) + 1;
          if (ap.gateStallTicks < 240) continue;
        } else {
          ap.gateStallTicks = 0;
          continue;
        }
      } else {
        ap.gateStallTicks = 0;
      }
    } else {
      ap.gateStallTicks = 0;
    }

    const activeCount = state.units.filter((u) => u.team === team && u.hp > 0).length;
    if (activeCount >= 40) continue;

    const idx = ap.patternIndex % AUTO_PRODUCTION_PATTERN.length;
    const unitKey = AUTO_PRODUCTION_PATTERN[idx];
    const cfg = resolveUnitConfig(unitKey);
    if (!cfg || state.teamFunds[team] < cfg.cost) continue;

    state.teamFunds[team] -= cfg.cost;
    const unit = spawnGroundUnit(state, team, unitKey, null, { autoPurchased: true });
    ensureTeamStats(state, team).unitsBought += 1;

    ap.lastUnitId = unit.id;
    ap.patternIndex += 1;
    state.autoProdCounter[team] = ap.patternIndex;
    ap.columnCount += 1;
    ap.gateStallTicks = 0;

    if (ap.columnCount >= AUTO_PRODUCTION_COLUMN_SIZE) {
      ap.columnCount = 0;
      ap.pauseTicks = AUTO_PRODUCTION_COLUMN_PAUSE_TICKS;
      ap.cooldownTicks = 0;
      state.autoProdCooldown[team] = ap.pauseTicks;
    } else {
      ap.cooldownTicks = AUTO_PRODUCTION_COOLDOWN_TICKS;
      state.autoProdCooldown[team] = ap.cooldownTicks;
    }

    state.events.push({
      type: "unit_requisitioned",
      playerId: "auto",
      team,
      key: cfg.key,
      unitKind: unit.kind,
      unitId: unit.id,
      cost: cfg.cost,
      auto: true,
      tick: state.tick
    });
  }
}

function updateAiCommanders(state) {
  if (!state.botThinkCooldown) state.botThinkCooldown = { allied: 0, enemy: 0 };

  for (const team of ["allied", "enemy"]) {
    if (state.autoProduction?.[team]) continue;
    const bot = Object.values(state.players).find((p) => p.isBot && p.team === team);
    if (!bot) continue;

    state.botThinkCooldown[team] -= 1;
    if (state.botThinkCooldown[team] > 0) continue;
    state.botThinkCooldown[team] = 45;

    const funds = state.teamFunds[team];
    const myUnits = state.units.filter((u) => u.team === team && u.hp > 0);
    const enemyUnits = state.units.filter((u) => u.team !== team && u.hp > 0 && u.kind !== "ambulance");
    const enemyAir = Object.values(state.players).some((p) => p.team !== team && p.alive && p.y > 25)
      || state.b52s.some((b) => b.team !== team && b.alive);
    const unownedBunkers = state.bunkers.filter((b) => b.owner !== team);

    if ((state.specialWeapons?.[team]?.available || 0) > 0 && enemyUnits.length >= 3) {
      launchSpecialWeapon(state, bot.id, "b52", { targetX: enemyUnits[0].x });
    } else if (unownedBunkers.length > 0 && myUnits.filter((u) => u.kind === "infantry").length < 2 && funds >= 50) {
      handlePlayerRequisition(state, bot.id, "1");
    } else if (state.civilians.length > 0 && !myUnits.some((u) => u.kind === "ambulance") && funds >= 120) {
      handlePlayerRequisition(state, bot.id, "5");
    } else if (enemyAir && myUnits.filter((u) => u.kind === "aa_flak_truck").length < 2 && funds >= 150) {
      handlePlayerRequisition(state, bot.id, "2");
    } else if (myUnits.filter((u) => u.kind === "main_battle_tank").length >= 1 && !myUnits.some((u) => u.kind === "supply_truck") && funds >= 200) {
      handlePlayerRequisition(state, bot.id, "6");
    } else if (funds >= 650 && myUnits.filter((u) => u.kind === "self_propelled_howitzer").length < 1) {
      handlePlayerRequisition(state, bot.id, "4");
    } else if (funds >= 400) {
      handlePlayerRequisition(state, bot.id, "3");
    }
  }
}

function botHash01(botId, step, salt = 0) {
  let h = (Math.imul(step | 0, 374761393) + Math.imul(salt | 0, 668265263)) | 0;
  for (let i = 0; i < botId.length; i++) {
    h = Math.imul(h ^ botId.charCodeAt(i), 2246822519);
  }
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

function ensureHeliBotAi(bot) {
  if (!bot.botAi || typeof bot.botAi !== "object") {
    bot.botAi = {
      mode: "patrol",
      evadeTicks: 0,
      evadePattern: "none",
      evadeCooldown: 0,
      evadeDir: bot.team === "allied" ? 1 : -1,
      strafePhase: "approach",
      strafeBreakX: 0,
      strafeTargetId: null,
      engagedAirId: null,
      rtbCommitted: false,
      rtbReason: "none",
      airTactic: "none",
      airTacticPhase: "commit",
      airTacticTicks: 0,
      airPassDir: bot.team === "allied" ? 1 : -1,
      airPassOvershoot: HELI_BOT_CONFIG.airPassThroughDist,
      airPassTargetY: 140,
      airFeintSign: 1,
      airWeavePhase: 0,
      airWeaveSpeed: 3.1,
      airBurstPauseTicks: 0,
      airThreatTicks: 0,
      senseCooldown: 0,
      trackedAirId: null,
      trackedAirX: 0,
      trackedAirY: 140,
      trackedAirVx: 0,
      trackedAirVy: 0,
      pendingAirX: 0,
      pendingAirY: 140,
      pendingAirVx: 0,
      pendingAirVy: 0,
      hasPendingAir: false,
      aimWanderY: 0,
      aimWanderTicks: 0,
      airAimLockTicks: 0,
      airFireDelayTicks: 2,
      airPrimaryBurstTicks: 0,
      threatNoticeTicks: 0
    };
  }
  return bot.botAi;
}

function computeHeliFrontline(state, team) {
  const { minX, maxX } = getWorldBounds(state);
  const forwardDir = team === "allied" ? 1 : -1;
  const enemyTeam = team === "allied" ? "enemy" : "allied";
  const homeHqX = state.hqs?.[team]?.x ?? BASES[team].hqX;
  const enemyHqX = state.hqs?.[enemyTeam]?.x ?? BASES[enemyTeam].hqX;

  let friendlyBestProg = 600;
  let friendlyFrontX = homeHqX + forwardDir * 600;
  for (const u of state.units) {
    if (u.hp <= 0 || u.team !== team || u.kind === "ambulance") continue;
    const prog = (u.x - homeHqX) * forwardDir;
    if (prog > friendlyBestProg) {
      friendlyBestProg = prog;
      friendlyFrontX = u.x;
    }
  }
  for (const b of state.bunkers) {
    if (b.owner !== team || b.hp <= 0) continue;
    const prog = (b.x - homeHqX) * forwardDir;
    if (prog > friendlyBestProg) {
      friendlyBestProg = prog;
      friendlyFrontX = b.x;
    }
  }

  let enemyMinProg = Infinity;
  let enemyFrontX = enemyHqX;
  let hasEnemyGround = false;

  const considerEnemyGround = (x) => {
    hasEnemyGround = true;
    const prog = (x - homeHqX) * forwardDir;
    if (prog < enemyMinProg) {
      enemyMinProg = prog;
      enemyFrontX = x;
    }
  };

  for (const u of state.units) {
    if (u.hp <= 0 || u.team === team || u.kind === "ambulance") continue;
    considerEnemyGround(u.x);
  }
  for (const t of state.targets) {
    if (t.hp <= 0 || t.team === team || t.kind === "ambulance") continue;
    considerEnemyGround(t.x);
  }
  for (const b of state.bunkers) {
    if (b.owner !== enemyTeam || b.hp <= 0) continue;
    considerEnemyGround(b.x);
  }

  let frontlineX;
  if (hasEnemyGround) {
    const hqProg = (enemyHqX - homeHqX) * forwardDir;
    const friendlyPushingHq = hqProg - friendlyBestProg <= 2200;
    const maxProg = friendlyPushingHq ? hqProg : Math.max(0, hqProg - 1200);
    const clampedProg = Math.min(enemyMinProg, maxProg);
    frontlineX = homeHqX + forwardDir * clampedProg;
  } else {
    const mapMid = (minX + maxX) * 0.5;
    const hasUnownedEnemyHalfBunker = state.bunkers.some(
      (b) => (b.x - mapMid) * forwardDir >= 0 && b.owner !== team
    );
    if (!hasUnownedEnemyHalfBunker) {
      frontlineX = enemyHqX - forwardDir * 1200;
    } else {
      const midProg = (mapMid - homeHqX) * forwardDir;
      const pushProg = friendlyBestProg + 600;
      const hqCapProg = Math.max(midProg, (enemyHqX - homeHqX) * forwardDir - 1800);
      frontlineX = homeHqX + forwardDir * clamp(Math.max(midProg, pushProg), 0, hqCapProg);
    }
  }

  return {
    frontlineX,
    enemyFrontX,
    friendlyFrontX,
    hasEnemyGround,
    homeHqX,
    enemyHqX,
    minX,
    maxX
  };
}

function steerHeliTo(bot, inp, goalX, goalY, opts = {}) {
  const deadzoneX = opts.deadzoneX ?? 32;
  const keepFacing = Boolean(opts.keepFacing);
  const forceDir = opts.forceDir ?? 0;

  if (forceDir !== 0 && bot.dir !== forceDir) {
    if (forceDir > 0) inp.right = true;
    else inp.left = true;
  } else {
    const dx = goalX - bot.x;
    if (dx > deadzoneX) {
      if (!keepFacing || bot.dir === 1) inp.right = true;
    } else if (dx < -deadzoneX) {
      if (!keepFacing || bot.dir === -1) inp.left = true;
    }
  }

  if (!opts.skipVertical) {
    const yTolDown = opts.yTolDown ?? 10;
    const yTolUp = opts.yTolUp ?? 12;
    const predY = bot.y + (bot.vy || 0) * 0.22;
    if (predY < goalY - yTolDown) inp.up = true;
    else if (predY > goalY + yTolUp) inp.down = true;
  }
}

function detectIncomingThreat(state, bot, botCfg = HELI_BOT_CONFIG) {
  const threatKinds = new Set(["sam_missile", "heli_missile", "p47_missile", "tank_shell", "howitzer_shell"]);
  const botCenterY = bot.y + 22;
  let best = null;

  for (const pr of state.projectiles) {
    if (pr.team === bot.team || !threatKinds.has(pr.kind)) continue;
    const dist = Math.hypot(pr.x - bot.x, pr.y - botCenterY);
    if (dist > 950) continue;

    const rx = bot.x - pr.x;
    const ry = botCenterY - pr.y;
    const rvx = (bot.vx || 0) - (pr.vx || 0);
    const rvy = (bot.vy || 0) - (pr.vy || 0);
    const rVelSq = rvx * rvx + rvy * rvy;
    if (rVelSq <= 1e-3) continue;

    const tCpa = clamp(-(rx * rvx + ry * rvy) / rVelSq, 0, botCfg.evadeLookaheadSec);
    if (tCpa <= 0.02) continue;

    const cpaDist = Math.hypot(rx + rvx * tCpa, ry + rvy * tCpa);
    if (cpaDist <= botCfg.evadeDangerRadius) {
      if (!best || tCpa < best.tCpa) {
        best = {
          tCpa,
          cpaDist,
          y: pr.y,
          vy: pr.vy || 0,
          fromSam: pr.kind === "sam_missile"
        };
      }
    }
  }

  if (!best && (bot.aaWarningTicks || 0) >= 60) {
    best = {
      tCpa: 1.1,
      cpaDist: 65,
      y: 34,
      vy: 180,
      fromSam: true
    };
  }

  return best;
}

function updateHeliEvasion(state, bot, ai, inp, frontlineX, forwardDir) {
  if (ai.evadeCooldown > 0) ai.evadeCooldown -= 1;

  const threat = detectIncomingThreat(state, bot);
  if (!threat || ai.evadeTicks > 0) {
    ai.threatNoticeTicks = 0;
  } else if (!threat.fromSam && threat.tCpa > 0.35) {
    ai.threatNoticeTicks = (ai.threatNoticeTicks || 0) + 1;
  } else {
    ai.threatNoticeTicks = 4;
  }
  const threatNoticed = Boolean(threat && (threat.fromSam || threat.tCpa <= 0.35 || ai.threatNoticeTicks >= 4));
  const canStartNew = ai.evadeTicks <= 0
    && (ai.evadeCooldown <= 0 || (threat && threat.tCpa <= 0.45 && threat.cpaDist <= 58));

  if (threatNoticed && canStartNew) {
    ai.threatNoticeTicks = 0;
    const deepPastFront = (bot.x - frontlineX) * forwardDir > 240;
    if (deepPastFront || bot.hp < bot.maxHp * 0.6 || (state.tick % 3 === 0 && threat.fromSam)) {
      ai.evadePattern = "break_turn";
      ai.evadeTicks = HELI_BOT_CONFIG.evadeBreakTurnTicks;
      ai.evadeDir = -forwardDir;
    } else if (bot.y >= 115 && (threat.vy > 35 || threat.y >= bot.y)) {
      ai.evadePattern = "drop";
      ai.evadeTicks = HELI_BOT_CONFIG.evadeDropTicks;
      ai.evadeDir = threat.vx >= 0 ? 1 : -1;
    } else {
      ai.evadePattern = "climb";
      ai.evadeTicks = HELI_BOT_CONFIG.evadeClimbTicks;
      ai.evadeDir = bot.dir;
    }
  }

  if (ai.evadeTicks <= 0) return false;

  ai.evadeTicks -= 1;
  if (ai.evadePattern === "drop") {
    const downSpeed = Math.max(0, -(bot.vy || 0));
    const pullAccel = Math.max(200, AIRCRAFT_CONFIG.heli.accelY || 560);
    const brakeBuffer = (downSpeed * downSpeed) / (2 * pullAccel) + 4;
    if (bot.y > HELI_BOT_CONFIG.evadeFloorY + brakeBuffer) inp.down = true;
    else inp.up = true;
    if (ai.evadeDir > 0) inp.right = true;
    else inp.left = true;
  } else if (ai.evadePattern === "climb") {
    if (bot.y < CEILING_Y) inp.up = true;
    if (ai.evadeDir > 0) inp.right = true;
    else inp.left = true;
  } else {
    // break_turn: pull back toward friendly airspace while jinking vertically
    if (forwardDir > 0) inp.left = true;
    else inp.right = true;
    if (bot.y <= HELI_BOT_CONFIG.evadeFloorY + 25 && (bot.vy || 0) < -60) {
      inp.up = true;
    } else if (bot.y < 145) {
      inp.up = true;
    } else if (bot.y > HELI_BOT_CONFIG.evadeFloorY + 6) {
      inp.down = true;
    }
  }

  if (ai.evadeTicks <= 0) {
    ai.evadeCooldown = HELI_BOT_CONFIG.evadeCooldownTicks;
    ai.evadePattern = "none";
  }
  return true;
}

function isInAerialBattle(state, bot) {
  const botCenterY = bot.y + 12;
  for (const ep of Object.values(state.players)) {
    if (ep.team === bot.team || !ep.alive || ep.crashing || ep.y <= 15) continue;
    const dist = Math.hypot(ep.x - bot.x, (ep.y + 22) - botCenterY);
    if (dist <= HELI_BOT_CONFIG.aerialBattleRange) return true;
    const closing = (bot.x - ep.x) * (ep.vx || 0) > 0 && Math.abs(ep.vx || 0) > 60;
    if (dist <= 1050 && closing) return true;
  }
  for (const b52 of state.b52s) {
    if (b52.team === bot.team || !b52.alive || b52.hp <= 0) continue;
    if (Math.hypot(b52.x - bot.x, b52.y - botCenterY) <= HELI_BOT_CONFIG.aerialBattleRange) return true;
  }
  for (const v2 of state.v2s) {
    if (v2.team === bot.team || !v2.alive || v2.hp <= 0) continue;
    if (Math.hypot(v2.x - bot.x, v2.y - botCenterY) <= HELI_BOT_CONFIG.aerialBattleRange) return true;
  }
  return false;
}

function selectAirTarget(state, bot, ai, frontlineX, forwardDir, enemyHqX) {
  const botCenterY = bot.y + 12;
  let best = null;
  let bestScore = -Infinity;

  for (const ep of Object.values(state.players)) {
    if (ep.team === bot.team || !ep.alive || ep.crashing || ep.y <= 15) continue;
    const dist = Math.hypot(ep.x - bot.x, (ep.y + 22) - botCenterY);
    const horizGap = Math.abs(ep.x - bot.x);
    const behindEnemyFront = (ep.x - frontlineX) * forwardDir;
    const hpRatio = ep.hp / Math.max(1, ep.maxHp);
    const nearEnemyHq = Math.abs(ep.x - enemyHqX) < HELI_BOT_CONFIG.enemyHqNoChaseDist;
    const alreadyEngaged = ai.engagedAirId === ep.id;

    const maxVis = alreadyEngaged
      ? HELI_BOT_CONFIG.airEngageHysteresisRange
      : HELI_BOT_CONFIG.airVisualRange;
    const normalEligible = dist <= maxVis && behindEnemyFront <= HELI_BOT_CONFIG.airMaxBehindFront;

    const maxPursuitGap = (ep.aircraftType === "p47" && (ep.vx || 0) * forwardDir > AIRCRAFT_CONFIG.heli.maxSpeedX + 10)
      ? HELI_BOT_CONFIG.airPursuitMaxGapFastP47
      : HELI_BOT_CONFIG.airPursuitMaxGap;
    const pursuitEligible = hpRatio <= HELI_BOT_CONFIG.airPursuitHpRatio
      && bot.hp >= bot.maxHp * HELI_BOT_CONFIG.pursuitMinHpRatio
      && (bot.aaWarningTicks || 0) <= 0
      && !nearEnemyHq
      && behindEnemyFront <= HELI_BOT_CONFIG.airPursuitMaxBehindFront
      && horizGap <= maxPursuitGap;

    if (!normalEligible && !pursuitEligible) continue;

    let score = 600 - dist * 0.45 + (1 - hpRatio) * 180;
    if (alreadyEngaged) score += 120;
    if (ep.aircraftType === "heli") score += 45;
    if (score > bestScore) {
      bestScore = score;
      best = {
        id: ep.id,
        kind: ep.aircraftType,
        isAir: true,
        isHighValue: true,
        x: ep.x,
        centerY: ep.y + 22,
        vx: ep.vx || 0,
        vy: ep.vy || 0,
        hitHalfH: 28,
        hp: ep.hp,
        maxHp: ep.maxHp
      };
    }
  }

  for (const v2 of state.v2s) {
    if (v2.team === bot.team || !v2.alive || v2.hp <= 0) continue;
    const dist = Math.hypot(v2.x - bot.x, v2.y - botCenterY);
    if (dist > HELI_BOT_CONFIG.airVisualRange) continue;
    const score = 700 - dist * 0.4 + (ai.engagedAirId === v2.id ? 120 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = {
        id: v2.id,
        kind: "v2",
        isAir: true,
        isHighValue: true,
        x: v2.x,
        centerY: v2.y,
        vx: v2.vx || 0,
        vy: v2.vy || 0,
        hitHalfH: 22,
        hp: v2.hp,
        maxHp: v2.maxHp
      };
    }
  }

  for (const b52 of state.b52s) {
    if (b52.team === bot.team || !b52.alive || b52.hp <= 0) continue;
    const dist = Math.hypot(b52.x - bot.x, b52.y - botCenterY);
    if (dist > 1050) continue;
    const score = 460 - dist * 0.3 + (ai.engagedAirId === b52.id ? 120 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = {
        id: b52.id,
        kind: "b52",
        isAir: true,
        isHighValue: true,
        x: b52.x,
        centerY: b52.y,
        vx: b52.vx || 0,
        vy: 0,
        hitHalfH: 38,
        hp: b52.hp,
        maxHp: b52.maxHp
      };
    }
  }

  ai.engagedAirId = best ? best.id : null;
  return best;
}

function selectGroundTarget(state, bot, front, forwardDir, botCfg = HELI_BOT_CONFIG) {
  const enemyTeam = bot.team === "allied" ? "enemy" : "allied";
  const skipAmb = !GROUND_BEHAVIOR_CONFIG.ambulanceTargetable;
  const highValueKinds = new Set([
    "aa_flak_truck",
    "main_battle_tank",
    "self_propelled_howitzer",
    "supply_truck",
    "bunker"
  ]);

  let best = null;
  let bestScore = -Infinity;

  const scoreCandidate = (cand, basePriority) => {
    const behindFront = Math.max(0, (cand.x - front.enemyFrontX) * forwardDir);
    const score = basePriority - 0.35 * Math.abs(cand.x - bot.x) - 0.30 * behindFront;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  };

  for (const u of state.units) {
    if (u.team === bot.team || u.hp <= 0 || (skipAmb && u.kind === "ambulance") || u.kind === "ambulance") continue;
    if ((u.x - front.enemyFrontX) * forwardDir > botCfg.groundMaxBehindFront) continue;
    const { hitH } = getGroundUnitHitbox(u.kind);
    let pri = 170;
    if (u.kind === "aa_flak_truck") pri = 560;
    else if (u.kind === "self_propelled_howitzer") pri = 430;
    else if (u.kind === "main_battle_tank") pri = 390;
    else if (u.kind === "supply_truck") pri = 250;
    else if (u.kind === "infantry") {
      const nearCapturable = state.bunkers.some(
        (b) => (b.owner === "neutral" || b.owner === bot.team) && Math.abs(b.x - u.x) <= 260
      );
      if (nearCapturable) pri = 290;
    }
    scoreCandidate({
      id: u.id,
      kind: u.kind,
      isAir: false,
      isHighValue: highValueKinds.has(u.kind),
      x: u.x,
      centerY: u.kind === "infantry" ? 15 : 26,
      minHitY: 0,
      hitH,
      hp: u.hp,
      maxHp: u.maxHp
    }, pri);
  }

  for (const t of state.targets) {
    if (t.team === bot.team || t.hp <= 0 || (skipAmb && t.kind === "ambulance") || t.kind === "ambulance") continue;
    if ((t.x - front.enemyFrontX) * forwardDir > botCfg.groundMaxBehindFront) continue;
    let pri = 280;
    if (t.kind === "aa_flak_truck") pri = 560;
    else if (t.kind === "self_propelled_howitzer") pri = 430;
    else if (t.kind === "main_battle_tank") pri = 390;
    scoreCandidate({
      id: t.id,
      kind: t.kind,
      isAir: false,
      isHighValue: highValueKinds.has(t.kind),
      x: t.x,
      centerY: 26,
      minHitY: 0,
      hitH: 52,
      hp: t.hp,
      maxHp: t.maxHp
    }, pri);
  }

  for (const p of state.paratroopers) {
    if (p.team === bot.team || p.y > 35) continue;
    if ((p.x - front.enemyFrontX) * forwardDir > botCfg.groundMaxBehindFront) continue;
    const nearCapturable = state.bunkers.some(
      (b) => (b.owner === "neutral" || b.owner === bot.team) && Math.abs(b.x - p.x) <= 260
    );
    scoreCandidate({
      id: p.id,
      kind: "paratrooper",
      isAir: false,
      isHighValue: false,
      x: p.x,
      centerY: p.y + 12,
      minHitY: Math.max(0, p.y - 4),
      hitH: p.y + 28,
      hp: p.hp ?? 40,
      maxHp: p.maxHp ?? 40
    }, nearCapturable ? 290 : 170);
  }

  for (const b of state.bunkers) {
    if (b.owner !== enemyTeam || b.hp <= 0) continue;
    if ((b.x - front.enemyFrontX) * forwardDir > botCfg.bunkerMaxBehindFront) continue;
    const pri = b.hp < b.maxHp * 0.6 ? 440 : 320;
    scoreCandidate({
      id: b.id,
      kind: "bunker",
      isAir: false,
      isHighValue: true,
      x: b.x,
      centerY: 38,
      minHitY: 0,
      hitH: 84,
      hp: b.hp,
      maxHp: b.maxHp
    }, pri);
  }

  return best;
}

function isRayClearOfFriendliesAndCivilians(state, bot, muzzleX, muzzleY, vx, vy, targetT, targetX) {
  if (Math.abs(vx) < 1e-3) return false;

  for (const c of state.civilians) {
    const objT = (c.x - muzzleX) / vx;
    if (objT <= 0) continue;
    if (objT <= targetT + 0.08 || Math.abs(c.x - targetX) <= 55) {
      const yAt = muzzleY + vy * objT;
      if (yAt >= -4 && yAt <= 36) return false;
    }
  }

  for (const u of state.units) {
    if (u.hp <= 0) continue;
    const objT = (u.x - muzzleX) / vx;
    if (objT <= 0) continue;
    const { hitH } = getGroundUnitHitbox(u.kind);
    if (u.kind === "ambulance") {
      if (objT <= targetT + 0.08 || Math.abs(u.x - targetX) <= 55) {
        const yAt = muzzleY + vy * objT;
        if (yAt >= -4 && yAt <= hitH + 8) return false;
      }
    } else if (u.team === bot.team && objT < targetT) {
      const yAt = muzzleY + vy * objT;
      if (yAt >= -4 && yAt <= hitH + 8) return false;
    }
  }

  for (const p of state.paratroopers) {
    if (p.team !== bot.team) continue;
    const objT = (p.x - muzzleX) / vx;
    if (objT > 0 && objT < targetT) {
      const yAt = muzzleY + vy * objT;
      if (yAt >= Math.max(0, p.y - 6) && yAt <= p.y + 32) return false;
    }
  }

  for (const b of state.bunkers) {
    if (b.owner !== bot.team || b.hp <= 0) continue;
    const objT = (b.x - muzzleX) / vx;
    if (objT > 0 && objT < targetT) {
      const yAt = muzzleY + vy * objT;
      if (yAt >= -4 && yAt <= 92) return false;
    }
  }

  return true;
}

function evaluateWeaponShot(bot, target, isMissile) {
  const cfg = AIRCRAFT_CONFIG.heli;
  const forwardCarry = Math.max(0, (bot.vx || 0) * bot.dir);

  if (isMissile) {
    const dropT = HELI_MISSILE_DROP_TICKS * DT;
    const boostT = HELI_MISSILE_BOOST_TICKS * DT;
    const dropVx = bot.dir * (forwardCarry * 0.85 + 45);
    const dropVy = Math.min(0, (bot.vy || 0) * 0.35) - 85;
    const igniteX = bot.x + bot.dir * 26 + dropVx * dropT;
    const igniteY = bot.y + 8 + dropVy * dropT - 0.5 * GRAVITY * dropT * dropT;
    if (igniteY <= 6) return null;

    const angle = bot.pitch;
    const boostStartSpeed = clamp(Math.abs(dropVx), 200, cfg.missileSpeed * 0.45);
    const boostDeficit = 0.5 * (cfg.missileSpeed - boostStartSpeed) * boostT;
    const vx = bot.dir * cfg.missileSpeed * Math.cos(angle);
    const vy = cfg.missileSpeed * Math.sin(angle);

    if (target.isAir) {
      if ((target.x - igniteX) * bot.dir <= 25) return null;
      const relVx = vx - (target.vx || 0);
      if ((target.x - igniteX) * relVx <= 0) return null;
      const effectiveX0 = igniteX - bot.dir * Math.cos(angle) * boostDeficit;
      const targetXAtIgnite = target.x + (target.vx || 0) * dropT;
      const tAfterIgnite = (targetXAtIgnite - effectiveX0) / relVx;
      const tTotal = dropT + tAfterIgnite;
      if (tAfterIgnite <= 0 || tTotal > 1.25) return null;
      const targetXAtHit = target.x + (target.vx || 0) * tTotal;
      const projY = igniteY + ((targetXAtHit - igniteX) * bot.dir) * Math.tan(angle);
      const targetY = target.centerY + (target.vy || 0) * tTotal;
      const tol = HELI_BOT_CONFIG.airSecondaryAimTolerance ?? (target.hitHalfH + 26);
      if (Math.abs(projY - targetY) > tol) return null;
      return { t: tAfterIgnite, muzzleX: igniteX, muzzleY: igniteY, vx, vy };
    }

    const boostDistX = Math.cos(angle) * 0.5 * (boostStartSpeed + cfg.missileSpeed) * boostT;
    const minGroundDx = Math.max(35, boostDistX);
    const dx = target.x - igniteX;
    if (dx * bot.dir <= minGroundDx || Math.abs(dx) > 780) return null;
    if (Math.abs(vx) < 1e-3) return null;
    const tAfterIgnite = (dx + bot.dir * Math.cos(angle) * boostDeficit) / vx;
    const tTotal = dropT + tAfterIgnite;
    if (tAfterIgnite <= 0 || tTotal > 1.4) return null;
    const projY = igniteY + (dx * bot.dir) * Math.tan(angle);
    const minHitY = target.minHitY ?? 0;
    if (projY < minHitY || projY > target.hitH + 2) return null;
    return { t: tAfterIgnite, muzzleX: igniteX, muzzleY: igniteY, vx, vy };
  }

  const muzzleX = bot.x + bot.dir * 38;
  const muzzleY = bot.y + 8;
  const angle = bot.pitch + (cfg.primaryAngleDeg * Math.PI) / 180;
  const muzzleSpeed = cfg.primarySpeed + forwardCarry;
  const vx = bot.dir * muzzleSpeed * Math.cos(angle);
  const vy = muzzleSpeed * Math.sin(angle);

  if (target.isAir) {
    if ((target.x - muzzleX) * bot.dir <= 25) return null;
    const relVx = vx - (target.vx || 0);
    if ((target.x - muzzleX) * relVx <= 0) return null;
    const t = (target.x - muzzleX) / relVx;
    if (t <= 0 || t > 1.15) return null;
    const projY = muzzleY + vy * t;
    const targetY = target.centerY + (target.vy || 0) * t;
    const tol = HELI_BOT_CONFIG.airPrimaryAimTolerance ?? (target.hitHalfH + 62);
    const rayAligned = Math.abs(projY - targetY) <= tol;
    const bandAligned = Math.abs(target.x - muzzleX) <= 520
      && Math.abs(muzzleY - targetY) <= tol * 0.85;
    if (!rayAligned && !bandAligned) return null;
    return { t, muzzleX, muzzleY, vx, vy };
  }

  const dx = target.x - muzzleX;
  if (dx * bot.dir <= 35 || Math.abs(dx) > 650) return null;
  if (Math.abs(vx) < 1e-3) return null;
  const t = dx / vx;
  if (t <= 0 || t > 1.2) return null;
  const projY = muzzleY + vy * t;
  const minHitY = target.minHitY ?? 0;
  if (projY < minHitY - 4 || projY > target.hitH + 6) return null;
  return { t, muzzleX, muzzleY, vx, vy };
}

function tryFireHeliWeapons(state, bot, inp, focusTarget) {
  if (bot.turnTimer > 0 || bot.landedAtBase) return;

  const candidates = [];
  if (focusTarget) candidates.push(focusTarget);

  for (const ep of Object.values(state.players)) {
    if (ep.team === bot.team || !ep.alive || ep.crashing || ep.y <= 15) continue;
    if (focusTarget && focusTarget.id === ep.id) continue;
    if (Math.abs(ep.x - bot.x) <= 800) {
      candidates.push({
        id: ep.id,
        kind: ep.aircraftType,
        isAir: true,
        isHighValue: true,
        x: ep.x,
        centerY: ep.y + 22,
        vx: ep.vx || 0,
        vy: ep.vy || 0,
        hitHalfH: 28
      });
    }
  }

  for (const v2 of state.v2s) {
    if (v2.team === bot.team || !v2.alive || v2.hp <= 0) continue;
    if (focusTarget && focusTarget.id === v2.id) continue;
    if (Math.abs(v2.x - bot.x) <= 800) {
      candidates.push({
        id: v2.id,
        kind: "v2",
        isAir: true,
        isHighValue: true,
        x: v2.x,
        centerY: v2.y,
        vx: v2.vx || 0,
        vy: v2.vy || 0,
        hitHalfH: 22
      });
    }
  }

  for (const b52 of state.b52s) {
    if (b52.team === bot.team || !b52.alive || b52.hp <= 0) continue;
    if (focusTarget && focusTarget.id === b52.id) continue;
    if (Math.abs(b52.x - bot.x) <= 800) {
      candidates.push({
        id: b52.id,
        kind: "b52",
        isAir: true,
        isHighValue: true,
        x: b52.x,
        centerY: b52.y,
        vx: b52.vx || 0,
        vy: 0,
        hitHalfH: 38
      });
    }
  }

  const skipAmb = !GROUND_BEHAVIOR_CONFIG.ambulanceTargetable;
  const highValueGround = new Set(["aa_flak_truck", "main_battle_tank", "self_propelled_howitzer", "supply_truck", "bunker"]);
  for (const u of state.units) {
    if (u.team === bot.team || u.hp <= 0 || (skipAmb && u.kind === "ambulance") || u.kind === "ambulance") continue;
    if (focusTarget && focusTarget.id === u.id) continue;
    if ((u.x - bot.x) * bot.dir > 35 && Math.abs(u.x - bot.x) <= 780) {
      const { hitH } = getGroundUnitHitbox(u.kind);
      candidates.push({
        id: u.id,
        kind: u.kind,
        isAir: false,
        isHighValue: highValueGround.has(u.kind),
        x: u.x,
        centerY: u.kind === "infantry" ? 15 : 26,
        minHitY: 0,
        hitH
      });
    }
  }

  for (const t of state.targets) {
    if (t.team === bot.team || t.hp <= 0 || (skipAmb && t.kind === "ambulance") || t.kind === "ambulance") continue;
    if (focusTarget && focusTarget.id === t.id) continue;
    if ((t.x - bot.x) * bot.dir > 35 && Math.abs(t.x - bot.x) <= 780) {
      candidates.push({
        id: t.id,
        kind: t.kind,
        isAir: false,
        isHighValue: highValueGround.has(t.kind),
        x: t.x,
        centerY: 26,
        minHitY: 0,
        hitH: 52
      });
    }
  }

  for (const b of state.bunkers) {
    if (b.owner === "neutral" || b.owner === bot.team || b.hp <= 0) continue;
    if (focusTarget && focusTarget.id === b.id) continue;
    if ((b.x - bot.x) * bot.dir > 35 && Math.abs(b.x - bot.x) <= 780) {
      candidates.push({
        id: b.id,
        kind: "bunker",
        isAir: false,
        isHighValue: true,
        x: b.x,
        centerY: 38,
        minHitY: 0,
        hitH: 84
      });
    }
  }

  const ai = ensureHeliBotAi(bot);
  let airShotReady = false;

  for (const tgt of candidates) {
    if (tgt.isAir) {
      const pShot = evaluateWeaponShot(bot, tgt, false);
      const pClear = pShot && isRayClearOfFriendliesAndCivilians(state, bot, pShot.muzzleX, pShot.muzzleY, pShot.vx, pShot.vy, pShot.t, tgt.x);
      const mShot = (bot.secondaryAmmo > 0 && tgt.isHighValue) ? evaluateWeaponShot(bot, tgt, true) : null;
      const mClear = mShot && isRayClearOfFriendliesAndCivilians(state, bot, mShot.muzzleX, mShot.muzzleY, mShot.vx, mShot.vy, mShot.t, tgt.x);
      if (pClear || mClear) {
        airShotReady = true;
        if (!inp.firePrimary && pClear && ai.airAimLockTicks + 1 >= ai.airFireDelayTicks) {
          inp.firePrimary = true;
          ai.airPrimaryBurstTicks = HELI_BOT_CONFIG.airPrimaryBurstHoldTicks;
        }
        if (!inp.fireSecondary && mClear && ai.airAimLockTicks + 1 >= ai.airFireDelayTicks + HELI_BOT_CONFIG.airMissileReactBonusTicks) {
          inp.fireSecondary = true;
        }
      }
      continue;
    }

    if (!inp.firePrimary) {
      const pShot = evaluateWeaponShot(bot, tgt, false);
      if (pShot && isRayClearOfFriendliesAndCivilians(state, bot, pShot.muzzleX, pShot.muzzleY, pShot.vx, pShot.vy, pShot.t, tgt.x)) {
        inp.firePrimary = true;
      }
    }
    if (!inp.fireSecondary && bot.secondaryAmmo > 0 && tgt.isHighValue) {
      const mShot = evaluateWeaponShot(bot, tgt, true);
      if (mShot && isRayClearOfFriendliesAndCivilians(state, bot, mShot.muzzleX, mShot.muzzleY, mShot.vx, mShot.vy, mShot.t, tgt.x)) {
        inp.fireSecondary = true;
      }
    }
    if (inp.firePrimary && (inp.fireSecondary || bot.secondaryAmmo <= 0)) break;
  }

  if ((ai.airPrimaryBurstTicks || 0) > 0) {
    ai.airPrimaryBurstTicks -= 1;
    if (!inp.firePrimary) {
      const cfg = AIRCRAFT_CONFIG.heli;
      const muzzleX = bot.x + bot.dir * 38;
      const muzzleY = bot.y + 8;
      const angle = bot.pitch + (cfg.primaryAngleDeg * Math.PI) / 180;
      const forwardCarry = Math.max(0, (bot.vx || 0) * bot.dir);
      const muzzleSpeed = cfg.primarySpeed + forwardCarry;
      const vx = bot.dir * muzzleSpeed * Math.cos(angle);
      const vy = muzzleSpeed * Math.sin(angle);
      const keepSpraying = candidates.some((c) => {
        if (!c.isAir) return false;
        const dx = (c.x - muzzleX) * bot.dir;
        if (dx <= 20 || dx > 780 || Math.abs(c.centerY - muzzleY) > 140) return false;
        const t = Math.max(0.05, (c.x - muzzleX) / vx);
        return isRayClearOfFriendliesAndCivilians(state, bot, muzzleX, muzzleY, vx, vy, t, c.x);
      });
      if (keepSpraying) inp.firePrimary = true;
    }
  }

  if (airShotReady) {
    ai.airAimLockTicks = Math.min(60, (ai.airAimLockTicks || 0) + 1);
  } else {
    ai.airAimLockTicks = Math.max(0, (ai.airAimLockTicks || 0) - 1);
    if (ai.airAimLockTicks === 0) {
      const span = HELI_BOT_CONFIG.airFireReactMaxTicks - HELI_BOT_CONFIG.airFireReactMinTicks + 1;
      ai.airFireDelayTicks = HELI_BOT_CONFIG.airFireReactMinTicks
        + Math.floor(botHash01(bot.id, state.tick, 41) * span);
    }
  }
}

function hasFriendlyBunkerCaptureInProgress(state, team, bunkerX, forwardDir) {
  for (const p of state.paratroopers) {
    if (p.team !== team) continue;
    const delta = (p.x - bunkerX) * forwardDir;
    if (delta >= -180 && delta <= 22) return true;
  }
  for (const u of state.units) {
    if (u.team !== team || u.hp <= 0 || u.kind !== "infantry") continue;
    const delta = (u.x - bunkerX) * forwardDir;
    if (delta >= -180 && delta <= 22) return true;
  }
  return false;
}

function selectOpportunisticBunker(state, bot, frontlineX, forwardDir) {
  const infCount = bot.passengers.filter((p) => p === "infantry").length;
  if (infCount === 0) return null;

  const hasNearbyGroundEnemies = state.units.some(
    (u) => u.team !== bot.team && u.hp > 0 && u.kind !== "ambulance" && Math.abs(u.x - bot.x) <= 1100
  ) || state.targets.some(
    (t) => t.team !== bot.team && t.hp > 0 && t.kind !== "ambulance" && Math.abs(t.x - bot.x) <= 1100
  );

  let best = null;
  let bestDist = Infinity;
  for (const b of state.bunkers) {
    if (b.owner !== "neutral" && !(b.owner !== bot.team && b.hp <= 0)) continue;
    if ((b.x - frontlineX) * forwardDir > 700) continue;
    if (hasFriendlyBunkerCaptureInProgress(state, bot.team, b.x, forwardDir)) continue;
    const aaNearby = state.units.some(
      (u) => u.team !== bot.team && u.hp > 0 && u.kind === "aa_flak_truck" && Math.abs(u.x - b.x) <= HELI_BOT_CONFIG.bunkerAaDangerDist
    );
    if (aaNearby) continue;

    const d = Math.abs(b.x - bot.x);
    if (d > HELI_BOT_CONFIG.bunkerDetourMaxDist && hasNearbyGroundEnemies) continue;
    if (d < bestDist) {
      bestDist = d;
      best = b;
    }
  }
  return best;
}

function selectOpportunisticCivilian(state, bot, frontlineX, forwardDir, enemyHqX, maxDist) {
  if (getHeliCivilianCount(bot) >= getHeliCivilianCapacity(bot)) return null;

  let best = null;
  let bestDist = Infinity;
  for (const c of state.civilians) {
    if (Math.abs(c.x - enemyHqX) <= 1400) continue;
    if ((c.x - frontlineX) * forwardDir > 250) continue;

    const enemyNear = state.units.some(
      (u) => u.team !== bot.team && u.hp > 0 && u.kind !== "ambulance" && Math.abs(u.x - c.x) <= HELI_BOT_CONFIG.civEnemyDangerDist
    ) || state.targets.some(
      (t) => t.team !== bot.team && t.hp > 0 && t.kind !== "ambulance" && Math.abs(t.x - c.x) <= HELI_BOT_CONFIG.civEnemyDangerDist
    );
    if (enemyNear) continue;

    const ambClaimed = state.units.some(
      (u) => u.team === bot.team
        && u.hp > 0
        && u.kind === "ambulance"
        && (u.passengers?.length || 0) < (u.cabinCapacity || 8)
        && Math.abs(u.x - c.x) <= HELI_BOT_CONFIG.civAmbulanceClaimDist
    );
    if (ambClaimed) continue;

    const d = Math.abs(c.x - bot.x);
    if (d <= maxDist && d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

function flyHeliToBase(state, bot, inp, homeX, ai, front, forwardDir) {
  if (ai.rtbReason !== "hp" && bot.hp >= bot.maxHp * 0.5) {
    const enRouteCiv = selectOpportunisticCivilian(
      state,
      bot,
      front.frontlineX,
      forwardDir,
      front.enemyHqX,
      HELI_BOT_CONFIG.civReturnDetourMaxDist
    );
    if (enRouteCiv) {
      const betweenBotAndHome = (enRouteCiv.x - homeX) * (bot.x - homeX) >= 0
        && Math.abs(enRouteCiv.x - homeX) <= Math.abs(bot.x - homeX) + 120;
      if (betweenBotAndHome) {
        const dxCiv = Math.abs(bot.x - enRouteCiv.x);
        steerHeliTo(bot, inp, enRouteCiv.x, dxCiv <= 85 ? 0 : 90, {
          deadzoneX: dxCiv <= 40 && bot.y <= 24 ? 40 : 24,
          keepFacing: dxCiv <= 35
        });
        if (dxCiv <= 40 && bot.y <= 24) {
          inp.left = false;
          inp.right = false;
          if (bot.vy < -70) inp.up = true;
          else if (bot.vy > -35) inp.down = true;
        }
        return;
      }
    }
  }

  const distHome = Math.abs(bot.x - homeX);
  if (distHome <= 120) {
    if (distHome > 70 && Math.abs(bot.vx) < 90) {
      steerHeliTo(bot, inp, homeX, 0, { deadzoneX: 24, skipVertical: true });
    }
    if (bot.vy < -70) inp.up = true;
    else if (bot.vy > -35) inp.down = true;
  } else {
    const approachY = distHome <= 280 ? 65 : 140;
    steerHeliTo(bot, inp, homeX, approachY, { deadzoneX: 28 });
  }
}

function updateAirTargetPerception(state, bot, ai, airTarget, botCfg = HELI_BOT_CONFIG) {
  const rawX = airTarget.x;
  const rawY = (airTarget.kind === "heli" || airTarget.kind === "p47")
    ? (airTarget.centerY - 22)
    : (airTarget.centerY - 10);
  const rawVx = airTarget.vx || 0;
  const rawVy = airTarget.vy || 0;

  if (ai.trackedAirId !== airTarget.id) {
    ai.trackedAirId = airTarget.id;
    const initNoise = (botHash01(bot.id, state.tick, 1) - 0.5) * 26;
    ai.trackedAirX = rawX;
    ai.trackedAirY = rawY + initNoise;
    ai.trackedAirVx = rawVx * 0.75;
    ai.trackedAirVy = 0;
    ai.pendingAirX = rawX;
    ai.pendingAirY = rawY;
    ai.pendingAirVx = rawVx;
    ai.pendingAirVy = rawVy;
    ai.hasPendingAir = true;
    const span = botCfg.airReactionMaxTicks - botCfg.airReactionMinTicks + 1;
    ai.senseCooldown = botCfg.airReactionMinTicks + Math.floor(botHash01(bot.id, state.tick, 2) * span);
    let wander = (botHash01(bot.id, state.tick, 3) - 0.5) * 2 * botCfg.airAimWanderMaxY;
    if (Math.abs(wander) < 4) wander = wander >= 0 ? 6 : -6;
    ai.aimWanderY = wander;
    ai.aimWanderTicks = 35 + Math.floor(botHash01(bot.id, state.tick, 4) * 45);
    ai.airTactic = "none";
    ai.airTacticTicks = 0;
    ai.airThreatTicks = 0;
    ai.airAimLockTicks = 0;
    return;
  }

  ai.trackedAirX += ai.trackedAirVx * DT;
  ai.trackedAirY += ai.trackedAirVy * DT * 0.35;

  ai.aimWanderTicks -= 1;
  if (ai.aimWanderTicks <= 0) {
    let wander = (botHash01(bot.id, state.tick, 5) - 0.5) * 2 * botCfg.airAimWanderMaxY;
    if (Math.abs(wander) < 4) wander = wander >= 0 ? 6 : -6;
    ai.aimWanderY = wander;
    ai.aimWanderTicks = 35 + Math.floor(botHash01(bot.id, state.tick, 6) * 45);
  }

  ai.senseCooldown -= 1;
  if (ai.senseCooldown <= 0) {
    if (ai.hasPendingAir) {
      ai.trackedAirX = ai.pendingAirX;
      ai.trackedAirY = ai.trackedAirY * 0.25 + ai.pendingAirY * 0.75;
      ai.trackedAirVx = ai.trackedAirVx * 0.30 + ai.pendingAirVx * 0.70;
      ai.trackedAirVy = ai.trackedAirVy * 0.35 + ai.pendingAirVy * 0.65;
    }
    const yNoise = (botHash01(bot.id, state.tick, 7) - 0.5) * 24;
    const vyNoise = (botHash01(bot.id, state.tick, 8) - 0.5) * 40;
    ai.pendingAirX = rawX;
    ai.pendingAirY = rawY + yNoise;
    ai.pendingAirVx = rawVx;
    ai.pendingAirVy = rawVy + vyNoise;
    ai.hasPendingAir = true;
    const span = botCfg.airReactionMaxTicks - botCfg.airReactionMinTicks + 1;
    ai.senseCooldown = botCfg.airReactionMinTicks + Math.floor(botHash01(bot.id, state.tick, 9) * span);
  }
}

function isInEnemyAirThreatCone(state, bot, airTarget) {
  const ep = state.players[airTarget.id];
  if (!ep || !ep.alive || ep.crashing || ep.turnTimer > 0) return false;
  const dx = (bot.x - ep.x) * ep.dir;
  if (dx <= 20 || dx > 850) return false;
  const noseAngle = ep.effectivePitch ?? ep.pitch ?? 0;
  const muzzleY = ep.y + (ep.aircraftType === "heli" ? 8 : 18);
  const aimYAtBot = muzzleY + dx * Math.tan(noseAngle);
  return Math.abs((bot.y + 22) - aimYAtBot) <= 78;
}

function isBehindAirTarget(state, bot, airTarget) {
  const ep = state.players[airTarget.id];
  return Boolean(ep && (bot.x - ep.x) * ep.dir < -30);
}

function chooseAirCombatTactic(state, bot, ai, airTarget, inCone, onTail) {
  if (airTarget.kind === "v2" || airTarget.kind === "b52") {
    ai.airTactic = "press_weave";
    ai.airTacticPhase = "commit";
    ai.airPassDir = ai.trackedAirX >= bot.x ? 1 : -1;
    ai.airWeaveSpeed = 2.6 + botHash01(bot.id, state.tick, 32) * 1.4;
    ai.airTacticTicks = HELI_BOT_CONFIG.airTacticMinTicks;
    return;
  }

  const toTargetDir = ai.trackedAirX >= bot.x ? 1 : -1;
  const horizDist = Math.abs(ai.trackedAirX - bot.x);
  const closingSpeed = ((bot.vx || 0) - ai.trackedAirVx) * toTargetDir;
  const ownMomentum = (bot.vx || 0) * toTargetDir;
  const isP47 = airTarget.kind === "p47";
  const isHeli = airTarget.kind === "heli";
  const enemyLowHp = (airTarget.hp / Math.max(1, airTarget.maxHp)) <= 0.30;
  const prevTactic = ai.airTactic;

  const scores = {
    slash_pass: 52
      + (isP47 && !onTail ? 52 : 0)
      + (closingSpeed > 220 ? 36 : 0)
      + (ownMomentum > 120 ? 22 : 0)
      + (inCone ? 26 : 0)
      + (horizDist < 520 && !onTail ? 18 : 0)
      + (ai.trackedAirY > CEILING_Y - 110 ? -45 : 0)
      + (onTail && horizDist > 260 ? -30 : 0)
      + (prevTactic === "slash_pass" ? -18 : 0)
      + botHash01(bot.id, state.tick, 21) * 30,

    under_cut: 30
      + (isP47 && !onTail ? 42 : 0)
      + (closingSpeed > 240 ? 28 : 0)
      + (inCone ? 34 : 0)
      + (ai.trackedAirVy > 50 ? 35 : 0)
      + (bot.hp < bot.maxHp * 0.65 || bot.secondaryAmmo === 0 ? 20 : 0)
      + (ai.trackedAirY >= 210 ? 28 : 0)
      + (ai.trackedAirY < 130 ? -95 : 0)
      + (onTail ? -50 : 0)
      + (prevTactic === "under_cut" ? -22 : 0)
      + botHash01(bot.id, state.tick, 22) * 30,

    press_weave: 50
      + (onTail ? 58 : 0)
      + (enemyLowHp ? 28 : 0)
      + (isHeli && closingSpeed <= 180 ? 28 : 0)
      + (isP47 && !onTail && closingSpeed > 180 ? -75 : 0)
      + (closingSpeed > 320 ? -35 : 0)
      + (inCone && ai.airThreatTicks >= 18 ? -38 : 0)
      + (prevTactic === "press_weave" ? -15 : 0)
      + botHash01(bot.id, state.tick, 23) * 30,

    feint_pop: 22
      + (inCone && horizDist <= 560 && Math.abs(bot.vx || 0) < 130 ? 58 : 0)
      + (bot.hp < bot.maxHp * 0.6 && inCone ? 24 : 0)
      + (onTail ? -60 : 0)
      + (prevTactic === "feint_pop" ? -35 : 0)
      + botHash01(bot.id, state.tick, 24) * 30
  };

  let best = "press_weave";
  let bestScore = -Infinity;
  for (const [tactic, sc] of Object.entries(scores)) {
    if (sc > bestScore) {
      bestScore = sc;
      best = tactic;
    }
  }

  ai.airTactic = best;
  ai.airTacticPhase = "commit";
  ai.airPassDir = toTargetDir;
  ai.airPassTargetY = clamp(ai.trackedAirY, 80, CEILING_Y);
  ai.airPassOvershoot = HELI_BOT_CONFIG.airPassThroughDist
    + Math.floor((botHash01(bot.id, state.tick, 31) - 0.5) * 90);
  ai.airFeintSign = ai.trackedAirY > CEILING_Y * 0.45 ? -1 : 1;
  ai.airWeaveSpeed = 2.6 + botHash01(bot.id, state.tick, 32) * 1.4;
  ai.airTacticTicks = best === "feint_pop"
    ? (28 + Math.floor(botHash01(bot.id, state.tick, 33) * 16))
    : (HELI_BOT_CONFIG.airTacticMinTicks
      + Math.floor(botHash01(bot.id, state.tick, 33) * (HELI_BOT_CONFIG.airTacticMaxTicks - HELI_BOT_CONFIG.airTacticMinTicks)));
}

function executeAirCombat(state, bot, ai, inp, airTarget) {
  updateAirTargetPerception(state, bot, ai, airTarget);

  const inCone = isInEnemyAirThreatCone(state, bot, airTarget);
  const onTail = isBehindAirTarget(state, bot, airTarget);
  ai.airThreatTicks = inCone ? ai.airThreatTicks + 1 : Math.max(0, ai.airThreatTicks - 2);

  const dirToTracked = ai.trackedAirX >= bot.x ? 1 : -1;
  const closingSpeed = ((bot.vx || 0) - ai.trackedAirVx) * dirToTracked;
  const shouldSwitchPress = ai.airTactic === "press_weave"
    && ((airTarget.kind === "p47" && !onTail && closingSpeed > 220) || ai.airThreatTicks >= 24);

  if (ai.airTactic === "none" || ai.airTacticTicks <= 0 || shouldSwitchPress) {
    chooseAirCombatTactic(state, bot, ai, airTarget, inCone, onTail);
  }
  ai.airTacticTicks -= 1;

  const vOpts = { yTolDown: 16, yTolUp: 18 };
  const maxAirY = CEILING_Y;

  if (ai.airTactic === "slash_pass") {
    if (ai.airTacticPhase === "commit") {
      const dxToTracked = (ai.trackedAirX - bot.x) * ai.airPassDir;
      const slashOffset = dxToTracked > 40
        ? clamp(dxToTracked * 0.20, 52, 105)
        : HELI_BOT_CONFIG.airSlashOffsetY;
      const refY = (ai.airPassTargetY || ai.trackedAirY) * 0.5 + ai.trackedAirY * 0.5;
      const goalY = clamp(refY + slashOffset + ai.aimWanderY * 0.6, 85, maxAirY);
      steerHeliTo(bot, inp, bot.x + ai.airPassDir * 600, goalY, {
        ...vOpts,
        forceDir: ai.airPassDir
      });
      if ((bot.x - airTarget.x) * ai.airPassDir >= ai.airPassOvershoot) {
        ai.airTacticPhase = "reengage";
        ai.airTacticTicks = Math.min(ai.airTacticTicks, 40);
      }
    } else {
      const goalY = clamp(ai.trackedAirY + ai.aimWanderY, 75, maxAirY);
      steerHeliTo(bot, inp, ai.trackedAirX, goalY, {
        ...vOpts,
        forceDir: -ai.airPassDir
      });
      if (bot.dir === -ai.airPassDir && bot.turnTimer === 0) {
        ai.airTacticTicks = 0;
      }
    }
    return;
  }

  if (ai.airTactic === "under_cut") {
    if (ai.airTacticPhase === "commit") {
      const goalY = clamp(
        ai.trackedAirY - HELI_BOT_CONFIG.airUndercutOffsetY + ai.aimWanderY * 0.4,
        64,
        maxAirY
      );
      steerHeliTo(bot, inp, bot.x + ai.airPassDir * 600, goalY, {
        ...vOpts,
        forceDir: ai.airPassDir
      });
      if ((bot.x - airTarget.x) * ai.airPassDir >= ai.airPassOvershoot) {
        ai.airTacticPhase = "reengage";
        ai.airTacticTicks = Math.min(ai.airTacticTicks, 40);
      }
    } else {
      const goalY = clamp(ai.trackedAirY + 15 + ai.aimWanderY, 75, maxAirY);
      steerHeliTo(bot, inp, ai.trackedAirX, goalY, {
        ...vOpts,
        forceDir: -ai.airPassDir
      });
      if (bot.dir === -ai.airPassDir && bot.turnTimer === 0) {
        ai.airTacticTicks = 0;
      }
    }
    return;
  }

  if (ai.airTactic === "feint_pop") {
    const goalY = clamp(ai.trackedAirY + ai.airFeintSign * 95, 68, maxAirY);
    steerHeliTo(bot, inp, ai.trackedAirX, goalY, {
      ...vOpts,
      forceDir: dirToTracked
    });
    return;
  }

  // "press_weave": active mid-to-close pursuit with sinusoidal vertical weave & brief firing pauses
  ai.airWeavePhase += ai.airWeaveSpeed * DT;
  const dx = (ai.trackedAirX - bot.x) * bot.dir;

  if (ai.airBurstPauseTicks > 0) {
    ai.airBurstPauseTicks -= 1;
  } else if (
    dx >= HELI_BOT_CONFIG.airPressMinRange
    && dx <= HELI_BOT_CONFIG.airPressMaxRange
    && botHash01(bot.id, state.tick, 35) < 0.04
  ) {
    ai.airBurstPauseTicks = 20 + Math.floor(botHash01(bot.id, state.tick, 36) * 16);
  }

  const weaveScale = ai.airBurstPauseTicks > 0 ? 0.35 : 1.0;
  const weaveY = Math.sin(ai.airWeavePhase) * HELI_BOT_CONFIG.airWeaveAmpY * weaveScale;
  const baseY = airTarget.kind === "heli" ? ai.trackedAirY : (ai.trackedAirY + 10);
  const goalY = clamp(baseY + weaveY + ai.aimWanderY, 68, maxAirY);

  if (bot.dir !== dirToTracked) {
    steerHeliTo(bot, inp, ai.trackedAirX, goalY, { ...vOpts, forceDir: dirToTracked });
  } else if (dx < 110 && !onTail) {
    ai.airTactic = "slash_pass";
    ai.airTacticPhase = "commit";
    ai.airPassDir = bot.dir;
    ai.airTacticTicks = Math.max(ai.airTacticTicks, 45);
    steerHeliTo(bot, inp, bot.x + bot.dir * 600, clamp(ai.trackedAirY + HELI_BOT_CONFIG.airSlashOffsetY, 85, maxAirY), {
      ...vOpts,
      forceDir: bot.dir
    });
  } else if (dx > HELI_BOT_CONFIG.airPressMaxRange) {
    steerHeliTo(bot, inp, ai.trackedAirX, goalY, { ...vOpts, deadzoneX: 25 });
  } else if (dx < HELI_BOT_CONFIG.airPressMinRange || ai.airBurstPauseTicks > 0) {
    steerHeliTo(bot, inp, ai.trackedAirX, goalY, { ...vOpts, keepFacing: true, deadzoneX: 9999 });
  } else {
    steerHeliTo(bot, inp, ai.trackedAirX, goalY, { ...vOpts, deadzoneX: 30 });
  }
}

function computeHeliBotInput(state, bot) {
  const inp = {
    left: false,
    right: false,
    up: false,
    down: false,
    firePrimary: false,
    fireSecondary: false
  };

  const ai = ensureHeliBotAi(bot);
  const forwardDir = bot.team === "allied" ? 1 : -1;
  const front = computeHeliFrontline(state, bot.team);
  const homeX = BASES[bot.team].padCenterX;
  const civCount = bot.passengers.filter((p) => p === "civilian").length;
  const infCount = bot.passengers.filter((p) => p === "infantry").length;

  // 1. Base refit & scramble check
  if (bot.landedAtBase) {
    ai.mode = "base";
    ai.trackedAirId = null;
    ai.airTactic = "none";
    ai.airTacticTicks = 0;
    const scrambleThreat = Object.values(state.players).some(
      (ep) => ep.team !== bot.team
        && ep.alive
        && !ep.crashing
        && ep.y > 15
        && Math.hypot(ep.x - bot.x, ep.y - bot.y) <= HELI_BOT_CONFIG.scrambleEnemyDist
    );
    const canScramble = scrambleThreat && bot.hp >= bot.maxHp * 0.5 && bot.secondaryAmmo >= 2;
    const readyToLaunch = bot.hp >= bot.maxHp * HELI_BOT_CONFIG.baseReadyHpRatio
      && bot.secondaryAmmo >= bot.maxSecondary;

    if (!canScramble && !readyToLaunch) {
      if (infCount < 4 && infCount < getHeliInfantryCapacity(bot) && state.tick % 15 === 0) {
        handlePlayerUtility(state, bot.id);
      }
      return inp;
    }

    if (!canScramble && infCount < 4 && infCount < getHeliInfantryCapacity(bot) && state.tick % 15 === 0) {
      handlePlayerUtility(state, bot.id);
      return inp;
    }

    ai.rtbCommitted = false;
    ai.rtbReason = "none";
    ai.strafePhase = "approach";
    inp.up = true;
    return inp;
  }

  // 2. Zero-detour en-route paratrooper drop over capturable bunkers
  if (bot.y > 40 && infCount > 0 && ai.evadeTicks <= 0) {
    const passBunker = state.bunkers.find((b) => {
      if (b.owner !== "neutral" && !(b.owner !== bot.team && b.hp <= 0)) return false;
      const delta = (bot.x - b.x) * forwardDir;
      return delta >= -95 && delta <= 12 && !hasFriendlyBunkerCaptureInProgress(state, bot.team, b.x, forwardDir);
    });
    if (passBunker) {
      handlePlayerUtility(state, bot.id);
    }
  }

  // 3. Threat evasion
  if (updateHeliEvasion(state, bot, ai, inp, front.frontlineX, forwardDir)) {
    ai.mode = "evade";
    ai.trackedAirId = null;
    ai.airTactic = "none";
    ai.airTacticTicks = 0;
    tryFireHeliWeapons(state, bot, inp, null);
    return inp;
  }

  // 4. Air combat context & strategic RTB decision
  const inAirBattle = isInAerialBattle(state, bot);
  const airTarget = selectAirTarget(state, bot, ai, front.frontlineX, forwardDir, front.enemyHqX);
  const groundTarget = selectGroundTarget(state, bot, front, forwardDir);
  const oppBunker = selectOpportunisticBunker(state, bot, front.frontlineX, forwardDir);
  const finishingWeakGround = groundTarget
    && groundTarget.hp <= 240
    && Math.abs(groundTarget.x - bot.x) <= 700
    && bot.hp >= bot.maxHp * 0.5;
  const immediateBunkerCapture = oppBunker
    && Math.abs(oppBunker.x - bot.x) <= 550
    && bot.hp >= bot.maxHp * 0.5;
  const lowHp = bot.hp <= bot.maxHp * HELI_BOT_CONFIG.lowHpRetreatRatio;
  const needAmmoRtb = bot.secondaryAmmo === 0 && !inAirBattle && !airTarget && !finishingWeakGround && !immediateBunkerCapture;
  const moreSafeCivs = selectOpportunisticCivilian(
    state,
    bot,
    front.frontlineX,
    forwardDir,
    front.enemyHqX,
    2400
  );
  const needCivRtb = !inAirBattle
    && !airTarget
    && (civCount >= 2
      || (civCount >= 1 && !moreSafeCivs)
      || (civCount >= 1 && civCount >= getHeliCivilianCapacity(bot)));

  if (lowHp) {
    ai.rtbCommitted = true;
    ai.rtbReason = "hp";
  } else if (ai.rtbCommitted && ai.rtbReason === "hp") {
    // Stay committed to low-HP retreat until landing on pad
  } else if (needAmmoRtb) {
    ai.rtbCommitted = true;
    ai.rtbReason = "ammo";
  } else if (needCivRtb) {
    ai.rtbCommitted = true;
    ai.rtbReason = "civilians";
  } else if (inAirBattle || airTarget) {
    ai.rtbCommitted = false;
    ai.rtbReason = "none";
  } else {
    ai.rtbCommitted = false;
    ai.rtbReason = "none";
  }

  // 5. Low-HP retreat overrides combat
  if (ai.rtbCommitted && ai.rtbReason === "hp") {
    ai.mode = "rtb";
    ai.trackedAirId = null;
    ai.airTactic = "none";
    ai.airTacticTicks = 0;
    flyHeliToBase(state, bot, inp, homeX, ai, front, forwardDir);
    tryFireHeliWeapons(state, bot, inp, null);
    return inp;
  }

  // 6. Air-to-air defense & limited pursuit
  if (airTarget) {
    ai.mode = "air_combat";
    executeAirCombat(state, bot, ai, inp, airTarget);
    tryFireHeliWeapons(state, bot, inp, airTarget);
    return inp;
  }

  ai.trackedAirId = null;
  ai.airTactic = "none";
  ai.airTacticTicks = 0;

  // 7. Safe strategic RTB (ammo reload or civilian dropoff)
  if (ai.rtbCommitted) {
    ai.mode = "rtb";
    flyHeliToBase(state, bot, inp, homeX, ai, front, forwardDir);
    tryFireHeliWeapons(state, bot, inp, null);
    return inp;
  }

  // 8. Gunship frontline attack vs opportunistic bunker capture & civilian rescue
  const oppCiv = selectOpportunisticCivilian(
    state,
    bot,
    front.frontlineX,
    forwardDir,
    front.enemyHqX,
    HELI_BOT_CONFIG.civDetourMaxDist
  );
  const urgentGroundThreat = groundTarget
    && (groundTarget.kind === "aa_flak_truck"
      || groundTarget.kind === "main_battle_tank"
      || groundTarget.kind === "self_propelled_howitzer")
    && Math.abs(groundTarget.x - bot.x) <= 700;

  if (!urgentGroundThreat && oppBunker && (Math.abs(oppBunker.x - bot.x) <= 900 || !groundTarget)) {
    ai.mode = "bunker_drop";
    const dropX = oppBunker.x - forwardDir * 40;
    steerHeliTo(bot, inp, dropX, 115, { deadzoneX: 25 });
  } else if (!urgentGroundThreat && oppCiv && (Math.abs(oppCiv.x - bot.x) <= 750 || !groundTarget)) {
    ai.mode = "rescue";
    const distCiv = Math.abs(bot.x - oppCiv.x);
    steerHeliTo(bot, inp, oppCiv.x, distCiv <= 85 ? 0 : 105, {
      deadzoneX: distCiv <= 40 && bot.y <= 24 ? 40 : 24,
      keepFacing: distCiv <= 45
    });
    if (distCiv <= 40 && bot.y <= 24) {
      inp.left = false;
      inp.right = false;
      if (bot.vy < -70) inp.up = true;
      else if (bot.vy > -35) inp.down = true;
    }
  } else if (groundTarget) {
    ai.mode = "ground_attack";
    if (ai.strafeTargetId !== groundTarget.id) {
      ai.strafeTargetId = groundTarget.id;
      ai.strafePhase = "approach";
    }
    const dxFromFriendly = (groundTarget.x - bot.x) * forwardDir;
    if (ai.strafePhase === "approach") {
      if (dxFromFriendly < HELI_BOT_CONFIG.strafeBreakDist) {
        ai.strafePhase = "breakaway";
        ai.strafeBreakX = clamp(
          groundTarget.x - forwardDir * HELI_BOT_CONFIG.strafeStandoffDist,
          front.minX + 180,
          front.maxX - 180
        );
        steerHeliTo(bot, inp, ai.strafeBreakX, 125, { deadzoneX: 30 });
      } else {
        const dxMuzzle = bot.dir === forwardDir
          ? Math.max(40, (groundTarget.x - (bot.x + bot.dir * 36)) * bot.dir)
          : Math.max(40, dxFromFriendly);
        const aimPitch = bot.pitch < -0.08 ? bot.pitch : -0.16;
        const goalY = clamp(
          groundTarget.centerY - dxMuzzle * Math.tan(aimPitch) - 10,
          HELI_BOT_CONFIG.minCombatY,
          HELI_BOT_CONFIG.maxCombatY
        );
        steerHeliTo(bot, inp, groundTarget.x, goalY, { forceDir: forwardDir, deadzoneX: 25 });
      }
    } else {
      steerHeliTo(bot, inp, ai.strafeBreakX, 125, { deadzoneX: 30 });
      if (
        Math.abs(bot.x - ai.strafeBreakX) <= 90
        || dxFromFriendly >= HELI_BOT_CONFIG.strafeStandoffDist - 60
      ) {
        ai.strafePhase = "approach";
      }
    }
  } else if (oppBunker) {
    ai.mode = "bunker_drop";
    steerHeliTo(bot, inp, oppBunker.x - forwardDir * 40, 115, { deadzoneX: 25 });
  } else if (oppCiv) {
    ai.mode = "rescue";
    const distCiv = Math.abs(bot.x - oppCiv.x);
    steerHeliTo(bot, inp, oppCiv.x, distCiv <= 85 ? 0 : 105, {
      deadzoneX: distCiv <= 40 && bot.y <= 24 ? 40 : 24,
      keepFacing: distCiv <= 45
    });
    if (distCiv <= 40 && bot.y <= 24) {
      inp.left = false;
      inp.right = false;
      if (bot.vy < -70) inp.up = true;
      else if (bot.vy > -35) inp.down = true;
    }
  } else {
    ai.mode = "patrol";
    const patrolX = clamp(front.frontlineX - forwardDir * 200, front.minX + 200, front.maxX - 200);
    steerHeliTo(bot, inp, patrolX, 125, { deadzoneX: 35 });
  }

  tryFireHeliWeapons(state, bot, inp, ai.mode === "ground_attack" ? groundTarget : null);
  return inp;
}

function ensureP47BotAi(bot) {
  if (!bot.botAi || typeof bot.botAi !== "object") {
    bot.botAi = {
      mode: "patrol",
      evadeTicks: 0,
      evadePattern: "none",
      evadeCooldown: 0,
      threatNoticeTicks: 0,
      strafePhase: "approach",
      strafeTargetId: null,
      strafeExtendX: 0,
      engagedAirId: null,
      airTactic: "none",
      airTacticPhase: "commit",
      airTacticTicks: 0,
      airPassDir: bot.team === "allied" ? 1 : -1,
      airPassOvershoot: P47_BOT_CONFIG.airPassThroughDist,
      airPassOffsetSign: 1,
      airThreatTicks: 0,
      senseCooldown: 0,
      trackedAirId: null,
      trackedAirX: 0,
      trackedAirY: 220,
      trackedAirVx: 0,
      trackedAirVy: 0,
      pendingAirX: 0,
      pendingAirY: 220,
      pendingAirVx: 0,
      pendingAirVy: 0,
      hasPendingAir: false,
      aimWanderY: 0,
      aimWanderTicks: 0,
      airAimLockTicks: 0,
      airFireDelayTicks: 2,
      airPrimaryBurstTicks: 0,
      rtbCommitted: false,
      rtbReason: "none",
      landingGoAround: false
    };
  }
  return bot.botAi;
}

function steerP47Heading(bot, inp, desiredDir) {
  if (bot.turnTimer > 0) return;
  if (bot.dir === desiredDir) {
    if (bot.dir === 1) inp.right = true;
    else inp.left = true;
  } else {
    if (bot.dir === 1) inp.left = true;
    else inp.right = true;
  }
}

function steerP47Altitude(bot, inp, goalY, opts = {}) {
  const minY = opts.minY ?? P47_BOT_CONFIG.minCombatY;
  const yTol = opts.yTol ?? 18;
  const targetY = clamp(goalY, minY, CEILING_Y);

  if (bot.y <= minY + 12 && (bot.vy || 0) < -30) {
    inp.up = true;
    return;
  }

  const predY = bot.y + (bot.vy || 0) * 0.24;
  if (predY < targetY - yTol) {
    inp.up = true;
  } else if (predY > targetY + yTol && bot.y > minY + 18) {
    inp.down = true;
  }
}

function updateP47Evasion(state, bot, ai, inp, frontlineX, forwardDir) {
  if (ai.evadeCooldown > 0) ai.evadeCooldown -= 1;

  const threat = detectIncomingThreat(state, bot, P47_BOT_CONFIG);
  if (!threat || ai.evadeTicks > 0) {
    ai.threatNoticeTicks = 0;
  } else if (!threat.fromSam && threat.tCpa > 0.35) {
    ai.threatNoticeTicks = (ai.threatNoticeTicks || 0) + 1;
  } else {
    ai.threatNoticeTicks = 4;
  }

  const threatNoticed = Boolean(threat && (threat.fromSam || threat.tCpa <= 0.35 || ai.threatNoticeTicks >= 4));
  const canStartNew = ai.evadeTicks <= 0
    && (ai.evadeCooldown <= 0 || (threat && threat.tCpa <= 0.45 && threat.cpaDist <= 62));

  if (threatNoticed && canStartNew) {
    ai.threatNoticeTicks = 0;
    const deepPastFront = (bot.x - frontlineX) * forwardDir > 350;
    if ((deepPastFront || bot.hp < bot.maxHp * 0.60) && bot.dir === forwardDir) {
      ai.evadePattern = "turn_break";
      ai.evadeTicks = P47_BOT_CONFIG.evadeTurnTicks;
    } else if (bot.y >= 220 && (threat.vy > 40 || threat.y >= bot.y)) {
      ai.evadePattern = "dive_break";
      ai.evadeTicks = P47_BOT_CONFIG.evadeTicks;
    } else {
      ai.evadePattern = "climb_break";
      ai.evadeTicks = P47_BOT_CONFIG.evadeTicks;
    }
  }

  if (ai.evadeTicks <= 0) return false;

  ai.evadeTicks -= 1;
  if (ai.evadePattern === "turn_break") {
    steerP47Heading(bot, inp, -forwardDir);
    if (bot.y < 220) inp.up = true;
  } else if (ai.evadePattern === "dive_break") {
    steerP47Heading(bot, inp, bot.dir);
    const brakeBuffer = Math.max(0, -(bot.vy || 0) * 0.20);
    if (bot.y > P47_BOT_CONFIG.evadeFloorY + brakeBuffer) inp.down = true;
    else inp.up = true;
  } else {
    steerP47Heading(bot, inp, bot.dir);
    if (bot.y < CEILING_Y) inp.up = true;
  }

  if (ai.evadeTicks <= 0) {
    ai.evadeCooldown = P47_BOT_CONFIG.evadeCooldownTicks;
    ai.evadePattern = "none";
  }
  return true;
}

function isP47InAerialBattle(state, bot) {
  const botCenterY = bot.y + 18;
  for (const ep of Object.values(state.players)) {
    if (ep.team === bot.team || !ep.alive || ep.crashing || ep.y <= 15) continue;
    if (Math.hypot(ep.x - bot.x, (ep.y + 22) - botCenterY) <= P47_BOT_CONFIG.aerialBattleRange) return true;
  }
  for (const b52 of state.b52s) {
    if (b52.team !== bot.team && b52.alive && b52.hp > 0 && Math.abs(b52.x - bot.x) <= 2200) return true;
  }
  for (const v2 of state.v2s) {
    if (v2.team !== bot.team && v2.alive && v2.hp > 0 && Math.hypot(v2.x - bot.x, v2.y - botCenterY) <= 1100) return true;
  }
  return false;
}

function selectP47AirTarget(state, bot, ai, frontlineX, forwardDir, enemyHqX) {
  const botCenterY = bot.y + 18;
  let best = null;
  let bestScore = -Infinity;

  for (const b52 of state.b52s) {
    if (b52.team === bot.team || !b52.alive || b52.hp <= 0) continue;
    const dist = Math.hypot(b52.x - bot.x, b52.y - botCenterY);
    if (dist > P47_BOT_CONFIG.b52InterceptRange) continue;
    const score = 950 - dist * 0.08 + (ai.engagedAirId === b52.id ? 120 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = {
        id: b52.id,
        kind: "b52",
        isAir: true,
        x: b52.x,
        centerY: b52.y,
        vx: b52.vx || 0,
        vy: 0,
        hitHalfH: 40,
        hp: b52.hp,
        maxHp: b52.maxHp
      };
    }
  }

  for (const v2 of state.v2s) {
    if (v2.team === bot.team || !v2.alive || v2.hp <= 0) continue;
    const dist = Math.hypot(v2.x - bot.x, v2.y - botCenterY);
    if (dist > P47_BOT_CONFIG.airVisualRange) continue;
    const score = 820 - dist * 0.3 + (ai.engagedAirId === v2.id ? 120 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = {
        id: v2.id,
        kind: "v2",
        isAir: true,
        x: v2.x,
        centerY: v2.y,
        vx: v2.vx || 0,
        vy: v2.vy || 0,
        hitHalfH: 24,
        hp: v2.hp,
        maxHp: v2.maxHp
      };
    }
  }

  for (const ep of Object.values(state.players)) {
    if (ep.team === bot.team || !ep.alive || ep.crashing || ep.y <= 15) continue;
    const dist = Math.hypot(ep.x - bot.x, (ep.y + 22) - botCenterY);
    const horizGap = Math.abs(ep.x - bot.x);
    const behindEnemyFront = (ep.x - frontlineX) * forwardDir;
    const hpRatio = ep.hp / Math.max(1, ep.maxHp);
    const nearEnemyHq = Math.abs(ep.x - enemyHqX) < P47_BOT_CONFIG.enemyHqNoChaseDist;
    const alreadyEngaged = ai.engagedAirId === ep.id;

    const maxVis = alreadyEngaged
      ? P47_BOT_CONFIG.airEngageHysteresisRange
      : P47_BOT_CONFIG.airVisualRange;
    const normalEligible = dist <= maxVis && behindEnemyFront <= P47_BOT_CONFIG.airMaxBehindFront;

    const pursuitEligible = hpRatio <= P47_BOT_CONFIG.airPursuitHpRatio
      && bot.hp >= bot.maxHp * P47_BOT_CONFIG.pursuitMinHpRatio
      && (bot.aaWarningTicks || 0) <= 0
      && !nearEnemyHq
      && behindEnemyFront <= P47_BOT_CONFIG.airPursuitMaxBehindFront
      && horizGap <= P47_BOT_CONFIG.airPursuitMaxGap;

    if (!normalEligible && !pursuitEligible) continue;

    let score = 620 - dist * 0.32 + (1 - hpRatio) * 180;
    if (alreadyEngaged) score += 120;
    if (ep.aircraftType === "p47") score += 35;
    if (score > bestScore) {
      bestScore = score;
      best = {
        id: ep.id,
        kind: ep.aircraftType,
        isAir: true,
        x: ep.x,
        centerY: ep.y + 22,
        vx: ep.vx || 0,
        vy: ep.vy || 0,
        hitHalfH: 30,
        hp: ep.hp,
        maxHp: ep.maxHp
      };
    }
  }

  ai.engagedAirId = best ? best.id : null;
  return best;
}

function flyP47ToBaseAndLand(state, bot, ai, inp, homeX, forwardDir) {
  const stripMinX = BASES[bot.team].stripMinX;
  const stripMaxX = BASES[bot.team].stripMaxX;
  const entryX = (forwardDir === 1 ? stripMaxX : stripMinX) + forwardDir * 140;

  if (bot.y <= 0.05 && isOnFriendlyPad(bot)) {
    if (isOnFriendlyServiceZone(bot)) {
      if (bot.speed > 18) {
        inp[bot.dir === 1 ? "left" : "right"] = true;
      }
      return;
    }
    const dxToCenter = homeX - bot.x;
    const desiredDir = dxToCenter >= 0 ? 1 : -1;
    const targetTaxiSpeed = clamp(Math.abs(dxToCenter) * 0.75, 45, 140);
    if (bot.dir !== desiredDir || bot.speed > targetTaxiSpeed + 12) {
      inp[bot.dir === 1 ? "left" : "right"] = true;
    } else if (bot.speed < targetTaxiSpeed - 12) {
      inp[bot.dir === 1 ? "right" : "left"] = true;
    }
    return;
  }

  if (bot.y > 20 && (bot.x - (homeX - forwardDir * 420)) * forwardDir < 0 && bot.dir === -forwardDir) {
    ai.landingGoAround = true;
  }

  if (ai.landingGoAround) {
    steerP47Heading(bot, inp, forwardDir);
    steerP47Altitude(bot, inp, 170, { minY: 95, yTol: 14 });
    if ((bot.x - homeX) * forwardDir >= 950) {
      ai.landingGoAround = false;
    }
    return;
  }

  const distFromHome = (bot.x - homeX) * forwardDir;
  if (bot.dir !== -forwardDir) {
    steerP47Heading(bot, inp, -forwardDir);
    steerP47Altitude(bot, inp, 150, { minY: 85, yTol: 14 });
    return;
  }

  if (distFromHome > Math.max(P47_BOT_CONFIG.landingApproachDist, 1650)) {
    steerP47Heading(bot, inp, -forwardDir);
    steerP47Altitude(bot, inp, 165, { minY: 95, yTol: 16 });
    return;
  }

  // Manage airspeed into the Blue safe landing zone using pitch flare drag (never opposite-key in air)
  const cfg = AIRCRAFT_CONFIG.p47;
  const safeMin = cfg.landingSafeMinSpeed ?? 330;
  const safeMax = cfg.landingSafeMaxSpeed ?? 430;
  const touchdownX = forwardDir === 1 ? stripMaxX - 240 : stripMinX + 240;
  const distToTouch = Math.max(0, (bot.x - touchdownX) * forwardDir);
  const overApproachStrip = (bot.x - (forwardDir === 1 ? stripMaxX : stripMinX)) * forwardDir <= 120;

  if (distToTouch <= 360) {
    if (bot.speed < safeMin + 15) {
      inp[bot.dir === 1 ? "right" : "left"] = true;
    }
    if (overApproachStrip && (bot.speed > safeMax - 22 || bot.y <= 54 || bot.vy < -95 || bot.pitch < 0.04)) {
      inp.up = true;
    } else if (bot.y < 36 || bot.vy < -110) {
      inp.up = true;
    }
  } else {
    const glideY = clamp(62 + (distToTouch - 360) * 0.09, 62, 170);
    if (bot.speed < safeMax + 10) {
      inp[bot.dir === 1 ? "right" : "left"] = true;
    }
    if (bot.y < glideY - 10 || bot.vy < -110) {
      inp.up = true;
    } else if (bot.y > glideY + 18 && bot.speed < safeMax + 60) {
      inp.down = true;
    }
  }
}

function chooseP47AirTactic(state, bot, ai, airTarget, inCone, onTail) {
  const toTargetDir = ai.trackedAirX >= bot.x ? 1 : -1;
  const horizDist = Math.abs(ai.trackedAirX - bot.x);
  const closingSpeed = ((bot.vx || 0) - ai.trackedAirVx) * toTargetDir;
  const isHeli = airTarget.kind === "heli";
  const prev = ai.airTactic;

  const scores = {
    tail_chase: 48
      + (onTail ? 64 : 0)
      + (closingSpeed < 120 ? 30 : 0)
      + (isHeli && closingSpeed > 260 ? -55 : 0)
      + (inCone && ai.airThreatTicks >= 16 ? -35 : 0)
      + (prev === "tail_chase" ? -14 : 0)
      + botHash01(bot.id, state.tick, 51) * 24,

    boom_zoom: 44
      + (isHeli && ai.trackedAirY < 260 ? 52 : 0)
      + (!onTail && horizDist > 380 ? 22 : 0)
      + (ai.trackedAirY > 380 ? -40 : 0)
      + (prev === "boom_zoom" ? -16 : 0)
      + botHash01(bot.id, state.tick, 52) * 24,

    offset_pass: 42
      + (!onTail && closingSpeed > 260 ? 50 : 0)
      + (inCone ? 32 : 0)
      + (horizDist < 620 && !onTail ? 20 : 0)
      + (onTail && horizDist > 320 ? -38 : 0)
      + (prev === "offset_pass" ? -16 : 0)
      + botHash01(bot.id, state.tick, 53) * 24
  };

  let best = "tail_chase";
  let bestScore = -Infinity;
  for (const [tactic, sc] of Object.entries(scores)) {
    if (sc > bestScore) {
      bestScore = sc;
      best = tactic;
    }
  }

  ai.airTactic = best;
  ai.airTacticPhase = "commit";
  ai.airPassDir = toTargetDir;
  ai.airPassOvershoot = P47_BOT_CONFIG.airPassThroughDist
    + Math.floor((botHash01(bot.id, state.tick, 54) - 0.5) * 140);
  ai.airPassOffsetSign = ai.trackedAirY > CEILING_Y * 0.5 ? -1 : 1;
  ai.airTacticTicks = 75 + Math.floor(botHash01(bot.id, state.tick, 55) * 55);
}

function executeP47AirCombat(state, bot, ai, inp, airTarget, front) {
  updateAirTargetPerception(state, bot, ai, airTarget, P47_BOT_CONFIG);

  if (airTarget.kind === "b52" || airTarget.kind === "v2") {
    const dirToTgt = ai.trackedAirX >= bot.x ? 1 : -1;
    const dx = (ai.trackedAirX - bot.x) * bot.dir;
    const desiredDir = dx < -450 ? dirToTgt : bot.dir;
    if (Math.abs(ai.trackedAirX - bot.x) > 450) {
      steerP47Heading(bot, inp, dirToTgt);
    } else {
      steerP47Heading(bot, inp, desiredDir);
    }
    const maxAirY = CEILING_Y;
    const goalY = clamp(airTarget.centerY + ai.aimWanderY * 0.5, 110, maxAirY);
    steerP47Altitude(bot, inp, goalY, { minY: 110, yTol: 22 });
    return;
  }

  const inCone = isInEnemyAirThreatCone(state, bot, airTarget);
  const onTail = isBehindAirTarget(state, bot, airTarget);
  ai.airThreatTicks = inCone ? ai.airThreatTicks + 1 : Math.max(0, ai.airThreatTicks - 2);

  if (ai.airTactic === "none" || ai.airTacticTicks <= 0) {
    chooseP47AirTactic(state, bot, ai, airTarget, inCone, onTail);
  }
  ai.airTacticTicks -= 1;

  const dirToTracked = ai.trackedAirX >= bot.x ? 1 : -1;

  if (ai.airTactic === "boom_zoom") {
    if (ai.airTacticPhase === "commit") {
      steerP47Heading(bot, inp, ai.airPassDir);
      const dxAhead = (ai.trackedAirX - bot.x) * ai.airPassDir;
      const goalY = (dxAhead >= 200 && dxAhead <= 680)
        ? clamp(ai.trackedAirY + 22 + ai.aimWanderY * 0.5, P47_BOT_CONFIG.minCombatY + 12, CEILING_Y)
        : clamp(Math.max(P47_BOT_CONFIG.airBnZClimbY, ai.trackedAirY + 110), 150, CEILING_Y);
      steerP47Altitude(bot, inp, goalY, { minY: P47_BOT_CONFIG.minCombatY + 10, yTol: 18 });
      if ((bot.x - airTarget.x) * ai.airPassDir >= ai.airPassOvershoot) {
        ai.airTacticPhase = "extend";
        ai.airTacticTicks = Math.min(ai.airTacticTicks, 45);
      }
    } else {
      steerP47Heading(bot, inp, -ai.airPassDir);
      steerP47Altitude(bot, inp, Math.min(CEILING_Y, Math.max(P47_BOT_CONFIG.airBnZClimbY, ai.trackedAirY + 95)), { minY: 130, yTol: 20 });
      if (bot.dir === -ai.airPassDir && bot.turnTimer === 0) {
        ai.airTacticTicks = 0;
      }
    }
    return;
  }

  if (ai.airTactic === "offset_pass") {
    if (ai.airTacticPhase === "commit") {
      steerP47Heading(bot, inp, ai.airPassDir);
      const goalY = clamp(
        ai.trackedAirY + ai.airPassOffsetSign * P47_BOT_CONFIG.airSlashOffsetY + ai.aimWanderY * 0.5,
        P47_BOT_CONFIG.minCombatY + 14,
        CEILING_Y
      );
      steerP47Altitude(bot, inp, goalY, { minY: P47_BOT_CONFIG.minCombatY + 12, yTol: 18 });
      if ((bot.x - airTarget.x) * ai.airPassDir >= ai.airPassOvershoot) {
        ai.airTacticPhase = "extend";
        ai.airTacticTicks = Math.min(ai.airTacticTicks, 45);
      }
    } else {
      steerP47Heading(bot, inp, -ai.airPassDir);
      steerP47Altitude(bot, inp, clamp(ai.trackedAirY + ai.aimWanderY, 120, CEILING_Y), { minY: 115, yTol: 20 });
      if (bot.dir === -ai.airPassDir && bot.turnTimer === 0) {
        ai.airTacticTicks = 0;
      }
    }
    return;
  }

  // "tail_chase"
  const dx = (ai.trackedAirX - bot.x) * bot.dir;
  if (dx < -380) {
    steerP47Heading(bot, inp, dirToTracked);
  } else {
    // Keep away from enemy HQ while dogfighting
    if (Math.abs(bot.x - front.enemyHqX) < P47_BOT_CONFIG.enemyHqNoChaseDist && bot.dir === (bot.team === "allied" ? 1 : -1)) {
      steerP47Heading(bot, inp, -bot.dir);
    } else {
      steerP47Heading(bot, inp, bot.dir);
    }
  }
  const goalY = clamp(ai.trackedAirY + ai.aimWanderY, 110, CEILING_Y);
  steerP47Altitude(bot, inp, goalY, { minY: P47_BOT_CONFIG.minCombatY + 12, yTol: 20 });
}

function executeP47GroundAttack(state, bot, ai, inp, groundTarget, front, forwardDir) {
  if (ai.strafeTargetId !== groundTarget.id) {
    ai.strafeTargetId = groundTarget.id;
    ai.strafePhase = "approach";
  }

  if (Math.abs(bot.x - front.enemyHqX) < P47_BOT_CONFIG.enemyHqNoChaseDist && bot.dir === forwardDir) {
    ai.strafePhase = "extend";
    ai.strafeExtendX = clamp(
      front.frontlineX - forwardDir * P47_BOT_CONFIG.extendAfterPassDist,
      front.minX + 600,
      front.maxX - 600
    );
  }

  if (ai.strafePhase === "approach") {
    const dirToTgt = groundTarget.x >= bot.x ? 1 : -1;
    const dxToTgt = (groundTarget.x - bot.x) * bot.dir;

    if (dxToTgt < -P47_BOT_CONFIG.extendAfterPassDist * 0.65) {
      steerP47Heading(bot, inp, dirToTgt);
      steerP47Altitude(bot, inp, P47_BOT_CONFIG.attackRunAltitude, { minY: 130, yTol: 18 });
      return;
    }

    if (dxToTgt <= P47_BOT_CONFIG.pulloutDist) {
      ai.strafePhase = "extend";
      let extX = clamp(
        groundTarget.x + bot.dir * P47_BOT_CONFIG.extendAfterPassDist,
        front.minX + 600,
        front.maxX - 600
      );
      if (Math.abs(extX - front.enemyHqX) < P47_BOT_CONFIG.enemyHqNoChaseDist) {
        extX = front.enemyHqX - forwardDir * P47_BOT_CONFIG.enemyHqNoChaseDist;
      }
      ai.strafeExtendX = extX;
      steerP47Heading(bot, inp, bot.dir);
      steerP47Altitude(bot, inp, P47_BOT_CONFIG.attackRunAltitude, { minY: 140, yTol: 16 });
      return;
    }

    steerP47Heading(bot, inp, bot.dir);
    const goalY = dxToTgt > P47_BOT_CONFIG.diveStartDist
      ? P47_BOT_CONFIG.attackRunAltitude
      : clamp(groundTarget.centerY + dxToTgt * 0.28, P47_BOT_CONFIG.minCombatY, 260);
    steerP47Altitude(bot, inp, goalY, { minY: P47_BOT_CONFIG.minCombatY, yTol: 14 });
    return;
  }

  // "extend": climb out to run altitude, extend to turnaround mark, then start fresh approach
  const extDir = ai.strafeExtendX >= bot.x ? 1 : -1;
  steerP47Heading(bot, inp, extDir);
  steerP47Altitude(bot, inp, P47_BOT_CONFIG.attackRunAltitude, { minY: 140, yTol: 16 });
  if (Math.abs(bot.x - ai.strafeExtendX) <= 180) {
    ai.strafePhase = "approach";
  }
}

function isBombImpactClear(state, bot, impactX) {
  for (const c of state.civilians) {
    if (Math.abs(c.x - impactX) <= 65) return false;
  }
  for (const u of state.units) {
    if (u.hp <= 0) continue;
    if (u.kind === "ambulance" && Math.abs(u.x - impactX) <= 72) return false;
    if (u.team === bot.team && Math.abs(u.x - impactX) <= 65) return false;
  }
  for (const p of state.paratroopers) {
    if (p.team === bot.team && Math.abs(p.x - impactX) <= 55) return false;
  }
  for (const b of state.bunkers) {
    if (b.owner === bot.team && b.hp > 0 && Math.abs(b.x - impactX) <= 80) return false;
  }
  return true;
}

function tryFireP47Weapons(state, bot, inp, focusAir, focusGround) {
  if (bot.turnTimer > 0 || bot.landedAtBase || bot.y <= 5) return;

  const ai = ensureP47BotAi(bot);
  const cfg = AIRCRAFT_CONFIG.p47;
  const angle = bot.effectivePitch ?? bot.pitch ?? 0;
  const muzzleX = bot.x + bot.dir * 38;
  const muzzleY = bot.y + 18;
  const forwardCarry = Math.max(0, bot.speed || Math.abs(bot.vx || 0));
  const muzzleSpeed = cfg.primarySpeed + forwardCarry;
  const pVx = bot.dir * muzzleSpeed * Math.cos(angle);
  const pVy = muzzleSpeed * Math.sin(angle);

  // 1. Air-to-air wing cannon candidates (never drop bombs on air targets)
  const airCandidates = [];
  if (focusAir) airCandidates.push(focusAir);
  for (const b52 of state.b52s) {
    if (b52.team === bot.team || !b52.alive || b52.hp <= 0) continue;
    if (focusAir && focusAir.id === b52.id) continue;
    if (Math.abs(b52.x - bot.x) <= 900) {
      airCandidates.push({ id: b52.id, isAir: true, x: b52.x, centerY: b52.y, vx: b52.vx || 0, vy: 0, hitHalfH: 40 });
    }
  }
  for (const ep of Object.values(state.players)) {
    if (ep.team === bot.team || !ep.alive || ep.crashing || ep.y <= 20) continue;
    if (focusAir && focusAir.id === ep.id) continue;
    if (Math.abs(ep.x - bot.x) <= 850) {
      airCandidates.push({ id: ep.id, isAir: true, x: ep.x, centerY: ep.y + 22, vx: ep.vx || 0, vy: ep.vy || 0, hitHalfH: 30 });
    }
  }
  for (const v2 of state.v2s) {
    if (v2.team === bot.team || !v2.alive || v2.hp <= 0) continue;
    if (focusAir && focusAir.id === v2.id) continue;
    if (Math.abs(v2.x - bot.x) <= 850) {
      airCandidates.push({ id: v2.id, isAir: true, x: v2.x, centerY: v2.y, vx: v2.vx || 0, vy: v2.vy || 0, hitHalfH: 24 });
    }
  }

  let airShotReady = false;
  for (const tgt of airCandidates) {
    if ((tgt.x - muzzleX) * bot.dir <= 25) continue;
    const relVx = pVx - (tgt.vx || 0);
    if ((tgt.x - muzzleX) * relVx <= 0) continue;
    const t = (tgt.x - muzzleX) / relVx;
    if (t <= 0 || t > 1.05) continue;
    const projY = muzzleY + pVy * t;
    const targetY = tgt.centerY + (tgt.vy || 0) * t;
    const tol = P47_BOT_CONFIG.airPrimaryAimTolerance;
    const rayAligned = Math.abs(projY - targetY) <= tol;
    const bandAligned = Math.abs(tgt.x - muzzleX) <= 560 && Math.abs(muzzleY - targetY) <= 88;
    if ((rayAligned || bandAligned) && isRayClearOfFriendliesAndCivilians(state, bot, muzzleX, muzzleY, pVx, pVy, t, tgt.x)) {
      airShotReady = true;
      if (!inp.firePrimary && ai.airAimLockTicks + 1 >= ai.airFireDelayTicks) {
        inp.firePrimary = true;
        ai.airPrimaryBurstTicks = P47_BOT_CONFIG.airPrimaryBurstHoldTicks;
      }
      break;
    }
  }

  if (airShotReady) {
    ai.airAimLockTicks = Math.min(60, (ai.airAimLockTicks || 0) + 1);
  } else {
    ai.airAimLockTicks = Math.max(0, (ai.airAimLockTicks || 0) - 1);
    if (ai.airAimLockTicks === 0) {
      const span = P47_BOT_CONFIG.airFireReactMaxTicks - P47_BOT_CONFIG.airFireReactMinTicks + 1;
      ai.airFireDelayTicks = P47_BOT_CONFIG.airFireReactMinTicks
        + Math.floor(botHash01(bot.id, state.tick, 61) * span);
    }
  }

  if ((ai.airPrimaryBurstTicks || 0) > 0) {
    ai.airPrimaryBurstTicks -= 1;
    if (!inp.firePrimary) {
      const keepSpraying = airCandidates.some((c) => {
        const dx = (c.x - muzzleX) * bot.dir;
        if (dx <= 20 || dx > 820 || Math.abs(c.centerY - muzzleY) > 150) return false;
        const t = Math.max(0.05, (c.x - muzzleX) / pVx);
        return isRayClearOfFriendliesAndCivilians(state, bot, muzzleX, muzzleY, pVx, pVy, t, c.x);
      });
      if (keepSpraying) inp.firePrimary = true;
    }
  }

  // 2. Ground dive-strafing (primary wing cannons, never HQ)
  const skipAmb = !GROUND_BEHAVIOR_CONFIG.ambulanceTargetable;
  const groundCandidates = [];
  if (focusGround) groundCandidates.push(focusGround);
  for (const u of state.units) {
    if (u.team === bot.team || u.hp <= 0 || (skipAmb && u.kind === "ambulance") || u.kind === "ambulance") continue;
    if (focusGround && focusGround.id === u.id) continue;
    if ((u.x - bot.x) * bot.dir > 35 && Math.abs(u.x - bot.x) <= 740) {
      groundCandidates.push({ id: u.id, x: u.x, hitH: getGroundUnitHitbox(u.kind).hitH });
    }
  }
  for (const t of state.targets) {
    if (t.team === bot.team || t.hp <= 0 || (skipAmb && t.kind === "ambulance") || t.kind === "ambulance") continue;
    if (focusGround && focusGround.id === t.id) continue;
    if ((t.x - bot.x) * bot.dir > 35 && Math.abs(t.x - bot.x) <= 740) {
      groundCandidates.push({ id: t.id, x: t.x, hitH: 52 });
    }
  }
  for (const b of state.bunkers) {
    if (b.owner === "neutral" || b.owner === bot.team || b.hp <= 0) continue;
    if (focusGround && focusGround.id === b.id) continue;
    if ((b.x - bot.x) * bot.dir > 35 && Math.abs(b.x - bot.x) <= 740) {
      groundCandidates.push({ id: b.id, x: b.x, hitH: 84 });
    }
  }

  if (!inp.firePrimary && bot.y < 360 && angle < -0.02 && Math.abs(pVx) > 1e-3) {
    for (const g of groundCandidates) {
      const dx = g.x - muzzleX;
      if (dx * bot.dir <= 35 || Math.abs(dx) > 700) continue;
      const t = dx / pVx;
      if (t <= 0 || t > 1.1) continue;
      const projY = muzzleY + pVy * t;
      if (projY >= -8 && projY <= g.hitH + 14 && isRayClearOfFriendliesAndCivilians(state, bot, muzzleX, muzzleY, pVx, pVy, t, g.x)) {
        inp.firePrimary = true;
        break;
      }
    }
  }

  // 3. Exact quadratic ballistic bomb drop (never HQ, never near civilians/friendlies)
  if (bot.secondaryAmmo > 0 && bot.secondaryCooldown <= 0 && bot.y >= 30 && bot.y < 420) {
    const dropHeight = Math.max(1, (bot.y + 4) - 20);
    const tFall = ((bot.vy || 0) + Math.sqrt(Math.max(0, (bot.vy || 0) * (bot.vy || 0) + 2 * GRAVITY * dropHeight))) / GRAVITY;
    const impactX = bot.x + (bot.vx || 0) * tFall;

    if (isBombImpactClear(state, bot, impactX)) {
      const tol = P47_BOT_CONFIG.bombReleaseTolX;
      const hitsGround = groundCandidates.some((g) => Math.abs(g.x - impactX) <= tol);
      if (hitsGround) {
        inp.fireSecondary = true;
      }
    }
  }
}

function computeP47BotInput(state, bot) {
  const inp = {
    left: false,
    right: false,
    up: false,
    down: false,
    firePrimary: false,
    fireSecondary: false
  };

  const ai = ensureP47BotAi(bot);
  const cfg = AIRCRAFT_CONFIG.p47;
  const liftoffSpeed = cfg.takeoffSpeed ?? 280;
  const forwardDir = bot.team === "allied" ? 1 : -1;
  const front = computeHeliFrontline(state, bot.team);
  const homeX = BASES[bot.team].stripCenterX;

  // 1. Base refit & scramble check
  if (bot.landedAtBase) {
    ai.mode = "base";
    ai.trackedAirId = null;
    ai.airTactic = "none";
    ai.airTacticTicks = 0;

    const scrambleThreat = Object.values(state.players).some(
      (ep) => ep.team !== bot.team
        && ep.alive
        && !ep.crashing
        && ep.y > 15
        && Math.hypot(ep.x - bot.x, ep.y - bot.y) <= P47_BOT_CONFIG.scrambleEnemyDist
    ) || state.b52s.some((b) => b.team !== bot.team && b.alive && b.hp > 0);
    const canScramble = scrambleThreat && bot.hp >= bot.maxHp * 0.5 && bot.secondaryAmmo >= 2;
    const readyToLaunch = bot.hp >= bot.maxHp * P47_BOT_CONFIG.baseReadyHpRatio
      && bot.secondaryAmmo >= bot.maxSecondary;

    if (!canScramble && !readyToLaunch) {
      if (!isOnFriendlyServiceZone(bot)) {
        ai.rtbCommitted = true;
        ai.rtbReason = bot.secondaryAmmo < bot.maxSecondary ? "ammo" : "hp";
        const dxToCenter = homeX - bot.x;
        const desiredDir = dxToCenter >= 0 ? 1 : -1;
        const targetTaxiSpeed = clamp(Math.abs(dxToCenter) * 0.75, 45, 110);
        if (bot.dir !== desiredDir || bot.speed > targetTaxiSpeed + 10) {
          inp[bot.dir === 1 ? "left" : "right"] = true;
        } else if (bot.speed < targetTaxiSpeed - 10) {
          inp[bot.dir === 1 ? "right" : "left"] = true;
        }
      }
      return inp;
    }

    ai.rtbCommitted = false;
    ai.rtbReason = "none";
    ai.landingGoAround = false;
    ai.strafePhase = "approach";
    steerP47Heading(bot, inp, forwardDir);
    if (bot.speed >= liftoffSpeed) inp.up = true;
    return inp;
  }

  // 2. Runway roll (touchdown brake on RTB vs takeoff roll)
  if (bot.y <= 2) {
    if (ai.rtbCommitted && isOnFriendlyPad(bot)) {
      ai.mode = "rtb";
      flyP47ToBaseAndLand(state, bot, ai, inp, homeX, forwardDir);
      return inp;
    }
    steerP47Heading(bot, inp, bot.dir);
    if (bot.speed >= liftoffSpeed) inp.up = true;
    return inp;
  }

  // 3. Threat evasion
  if (updateP47Evasion(state, bot, ai, inp, front.frontlineX, forwardDir)) {
    ai.mode = "evade";
    ai.trackedAirId = null;
    ai.airTactic = "none";
    ai.airTacticTicks = 0;
    tryFireP47Weapons(state, bot, inp, null, null);
    return inp;
  }

  // 4. Air combat context & strategic RTB decision
  const inAirBattle = isP47InAerialBattle(state, bot);
  const airTarget = selectP47AirTarget(state, bot, ai, front.frontlineX, forwardDir, front.enemyHqX);
  const lowHp = bot.hp <= bot.maxHp * P47_BOT_CONFIG.lowHpRetreatRatio;
  const needAmmoRtb = bot.secondaryAmmo === 0 && !inAirBattle && !airTarget;

  if (lowHp) {
    ai.rtbCommitted = true;
    ai.rtbReason = "hp";
  } else if (ai.rtbCommitted && ai.rtbReason === "hp") {
    // Stay committed to low-HP retreat until landing on pad
  } else if (needAmmoRtb) {
    ai.rtbCommitted = true;
    ai.rtbReason = "ammo";
  } else if (inAirBattle || airTarget) {
    ai.rtbCommitted = false;
    ai.rtbReason = "none";
  } else {
    ai.rtbCommitted = false;
    ai.rtbReason = "none";
  }

  // 5. Low-HP retreat overrides combat
  if (ai.rtbCommitted && ai.rtbReason === "hp") {
    ai.mode = "rtb";
    ai.trackedAirId = null;
    ai.airTactic = "none";
    ai.airTacticTicks = 0;
    flyP47ToBaseAndLand(state, bot, ai, inp, homeX, forwardDir);
    tryFireP47Weapons(state, bot, inp, null, null);
    return inp;
  }

  // 6. Air-to-air interception & dogfighting
  if (airTarget) {
    ai.mode = "air_combat";
    executeP47AirCombat(state, bot, ai, inp, airTarget, front);
    tryFireP47Weapons(state, bot, inp, airTarget, null);
    return inp;
  }

  ai.trackedAirId = null;
  ai.airTactic = "none";
  ai.airTacticTicks = 0;

  // 7. Safe strategic RTB for bomb reload
  if (ai.rtbCommitted) {
    ai.mode = "rtb";
    flyP47ToBaseAndLand(state, bot, ai, inp, homeX, forwardDir);
    tryFireP47Weapons(state, bot, inp, null, null);
    return inp;
  }

  // 8. Frontline dive-strafing & bombing
  const groundTarget = selectGroundTarget(state, bot, front, forwardDir, P47_BOT_CONFIG);
  if (groundTarget) {
    ai.mode = "ground_attack";
    executeP47GroundAttack(state, bot, ai, inp, groundTarget, front, forwardDir);
    tryFireP47Weapons(state, bot, inp, null, groundTarget);
    return inp;
  }

  // 9. Fallback frontline combat air patrol
  ai.mode = "patrol";
  const nearEnemyBase = Math.abs(bot.x - front.enemyHqX) < P47_BOT_CONFIG.enemyHqNoChaseDist && bot.dir === forwardDir;
  const pastFrontLeft = bot.x < front.frontlineX - 900 && bot.dir === -1;
  const pastFrontRight = bot.x > front.frontlineX + 900 && bot.dir === 1;
  const nearWorldEdge = (bot.x > front.maxX - 600 && bot.dir === 1) || (bot.x < front.minX + 600 && bot.dir === -1);
  if (nearEnemyBase || pastFrontLeft || pastFrontRight || nearWorldEdge) {
    steerP47Heading(bot, inp, -bot.dir);
  } else {
    steerP47Heading(bot, inp, bot.dir);
  }
  steerP47Altitude(bot, inp, P47_BOT_CONFIG.attackRunAltitude, { minY: 140, yTol: 20 });
  tryFireP47Weapons(state, bot, inp, null, null);
  return inp;
}

export function computeBotPilotInput(state, bot) {
  if (bot.aircraftType === "heli") {
    return computeHeliBotInput(state, bot);
  }
  return computeP47BotInput(state, bot);
}

const r2 = (n) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) / 100 : n);

export function createNetworkSnapshot(state, eventsOverride = null) {
  const players = {};
  for (const [id, p] of Object.entries(state.players)) {
    players[id] = {
      ...p,
      x: r2(p.x),
      y: r2(p.y),
      vx: r2(p.vx),
      vy: r2(p.vy),
      speed: r2(p.speed),
      pitch: r2(p.pitch),
      effectivePitch: r2(p.effectivePitch),
      throttle: r2(p.throttle ?? 0),
      turnHoldProgress: r2(p.turnHoldProgress ?? 0),
      aoa: r2(p.aoa ?? 0),
      liftRatio: r2(p.liftRatio ?? 1),
      hp: r2(p.hp),
      passengers: [...p.passengers],
      botAi: p.botAi ? { ...p.botAi } : null
    };
  }

  return {
    tick: state.tick,
    time: r2(state.time),
    phase: state.phase || "playing",
    roomId: state.roomId || "ALPHA",
    winner: state.winner,
    matchMode: state.matchMode,
    botsEnabled: state.botsEnabled,
    botAircraft: state.botAircraft || "auto",
    autoProduction: { ...(state.autoProduction || { allied: false, enemy: false }) },
    autoProdCooldown: { ...(state.autoProdCooldown || { allied: 0, enemy: 0 }) },
    autoProdCounter: { ...(state.autoProdCounter || { allied: 0, enemy: 0 }) },
    autoProdState: {
      allied: { ...(state.autoProdState?.allied || createTeamAutoProdState()) },
      enemy: { ...(state.autoProdState?.enemy || createTeamAutoProdState()) }
    },
    specialWeapons: {
      allied: { ...(state.specialWeapons?.allied || createTeamSpecialWeaponState()) },
      enemy: { ...(state.specialWeapons?.enemy || createTeamSpecialWeaponState()) }
    },
    includeCivilians: state.includeCivilians,
    ...(state.worldBounds ? { worldBounds: { ...state.worldBounds } } : {}),
    // Required by stepSimulation when clients run local prediction on received snapshots
    nextEntityId: state.nextEntityId,
    botThinkCooldown: { ...(state.botThinkCooldown || { allied: 0, enemy: 0 }) },
    baseAa: {
      allied: { ...(state.baseAa?.allied || { flakCooldown: 0, samCooldown: 0 }) },
      enemy: { ...(state.baseAa?.enemy || { flakCooldown: 0, samCooldown: 0 }) }
    },
    players,
    teamFunds: {
      allied: r2(state.teamFunds.allied),
      enemy: r2(state.teamFunds.enemy)
    },
    hqs: {
      allied: { ...state.hqs.allied, hp: r2(state.hqs.allied.hp) },
      enemy: { ...state.hqs.enemy, hp: r2(state.hqs.enemy.hp) }
    },
    bunkers: state.bunkers.map((b) => ({ ...b, hp: r2(b.hp) })),
    units: state.units.map((u) => ({
      ...u,
      x: r2(u.x),
      y: r2(u.y),
      vx: r2(u.vx),
      hp: r2(u.hp),
      samTrack: u.samTrack
        ? {
            ...u.samTrack,
            vx: r2(u.samTrack.vx),
            vy: r2(u.samTrack.vy),
            ax: r2(u.samTrack.ax),
            ay: r2(u.samTrack.ay)
          }
        : null,
      passengers: u.passengers ? [...u.passengers] : []
    })),
    targets: state.targets.map((t) => ({ ...t, x: r2(t.x), y: r2(t.y), vx: r2(t.vx), hp: r2(t.hp) })),
    paratroopers: state.paratroopers.map((p) => ({ ...p, x: r2(p.x), y: r2(p.y), vx: r2(p.vx), vy: r2(p.vy), hp: r2(p.hp) })),
    civilians: state.civilians.map((c) => ({ ...c, x: r2(c.x), y: r2(c.y), vx: r2(c.vx) })),
    offboardingCivilians: (state.offboardingCivilians || []).map((c) => ({ ...c, x: r2(c.x), y: r2(c.y), vx: r2(c.vx) })),
    civilianSpawner: state.civilianSpawner
      ? {
          activeSpots: (state.civilianSpawner.activeSpots || []).map((s) => ({ ...s })),
          totalSpawned: state.civilianSpawner.totalSpawned || 0,
          nextSpotId: state.civilianSpawner.nextSpotId || 1
        }
      : { activeSpots: [], totalSpawned: 0, nextSpotId: 1 },
    b52s: state.b52s.map((b) => ({ ...b, x: r2(b.x), y: r2(b.y), vx: r2(b.vx), hp: r2(b.hp) })),
    v2s: state.v2s.map((v) => ({ ...v, x: r2(v.x), y: r2(v.y), vx: r2(v.vx), vy: r2(v.vy), speed: r2(v.speed), pitch: r2(v.pitch), hp: r2(v.hp) })),
    projectiles: state.projectiles.map((pr) => ({ ...pr, x: r2(pr.x), y: r2(pr.y), vx: r2(pr.vx), vy: r2(pr.vy) })),
    flares: state.flares.map((f) => ({ ...f, x: r2(f.x), y: r2(f.y), vx: r2(f.vx), vy: r2(f.vy) })),
    stats: state.stats,
    events: eventsOverride ?? state.events
  };
}

export function reconcileClientState(localState, serverState, localPlayerId) {
  const localP = localState?.players?.[localPlayerId];
  const srvP = serverState?.players?.[localPlayerId];
  if (
    localP &&
    srvP &&
    srvP.alive &&
    localP.alive &&
    !srvP.crashing &&
    !localP.crashing &&
    srvP.aircraftType === localP.aircraftType &&
    !srvP.controllingV2Id
  ) {
    const dist = Math.hypot(srvP.x - localP.x, srvP.y - localP.y);
    if (dist < 180) {
      const blend = 0.35;
      srvP.x = localP.x + (srvP.x - localP.x) * blend;
      if (localP.y > 0 && srvP.y <= 0.5 && localP.vy > 0 && localP.y < 30) {
        srvP.y = localP.y;
        srvP.vy = localP.vy;
      } else {
        srvP.y = localP.y + (srvP.y - localP.y) * blend;
        srvP.vy = localP.vy + (srvP.vy - localP.vy) * blend;
      }
      srvP.vx = localP.vx + (srvP.vx - localP.vx) * blend;
      srvP.speed = localP.speed + (srvP.speed - localP.speed) * blend;
      srvP.pitch = localP.pitch + (srvP.pitch - localP.pitch) * blend;
      srvP.effectivePitch = localP.effectivePitch + (srvP.effectivePitch - localP.effectivePitch) * blend;
      srvP.dir = localP.dir;
      srvP.throttle = localP.throttle ?? srvP.throttle ?? 0;
      srvP.turnHoldProgress = localP.turnHoldProgress ?? srvP.turnHoldProgress ?? 0;
      srvP.turnFromWindup = Boolean(localP.turnFromWindup);
      srvP.aoa = localP.aoa ?? srvP.aoa ?? 0;
      srvP.liftRatio = localP.liftRatio ?? srvP.liftRatio ?? 1;
      srvP.throttleOffTime = localP.throttleOffTime;
      srvP.wavePhase = localP.wavePhase;
      srvP.oppHoldTime = localP.oppHoldTime;
      srvP.prevHInput = localP.prevHInput;
      srvP.rotorPhase = localP.rotorPhase;
      srvP.airborneTime = localP.airborneTime;
      if (localP.turnTimer > 0) {
        srvP.turnTimer = localP.turnTimer;
        srvP.turnDuration = localP.turnDuration;
        srvP.turnStartDir = localP.turnStartDir;
        srvP.turnStartSpeed = localP.turnStartSpeed;
      }
    }
  }
  return serverState;
}

export function stepSimulation(state, inputsByPlayer = {}) {
  if (state.phase === "lobby") {
    state.events = [];
    return state;
  }

  state.tick += 1;
  state.time = state.tick * DT;
  state.events = [];

  if (state.winner) {
    return state;
  }

  // 0. Passive Shared Team War Funds Income (every 1.0s / 60 ticks)
  if (state.tick % TICK_RATE === 0) {
    for (const team of ["allied", "enemy"]) {
      const ownedBunkers = state.bunkers.filter((b) => b.owner === team && b.hp > 0).length;
      const income = BASE_INCOME_PER_SEC + BUNKER_INCOME_PER_SEC * ownedBunkers;
      state.teamFunds[team] += income;
      ensureTeamStats(state, team).fundsEarned += income;
      state.events.push({ type: "income_tick", team, income, ownedBunkers, tick: state.tick });
    }
  }

  // 0a. Automatic Ground Troop Production (tanks & AA flaks)
  updateAutoProduction(state);

  // 0b. AI Bot Commanders
  if (state.botsEnabled) {
    updateAiCommanders(state);
  }

  // 1. Update Players
  const resolvedInputs = { ...inputsByPlayer };
  for (const player of Object.values(state.players)) {
    player.samWarningTicks = Math.max(0, (player.samWarningTicks || 0) - 1);
    player.aaWarningTicks = Math.max(0, (player.aaWarningTicks || 0) - 1);

    if (player.controllingV2Id) {
      const activeV2 = state.v2s.find((v) => v.id === player.controllingV2Id && v.alive);
      if (!activeV2) player.controllingV2Id = null;
    }

    if (!player.alive) {
      player.respawnTicks -= 1;
      if (player.respawnTicks <= 0) {
        const cfg = AIRCRAFT_CONFIG[player.aircraftType];
        player.alive = true;
        player.crashing = false;
        player.crashSlideTicks = 0;
        player.x = getBaseSpawnX(player.team, player.aircraftType);
        player.y = 0;
        player.vx = 0;
        player.vy = 0;
        player.speed = 0;
        player.stallVy = 0;
        player.pitch = 0;
        player.effectivePitch = 0;
        player.throttleOffTime = 0;
        player.throttle = 0;
        player.turnHoldProgress = 0;
        player.turnFromWindup = false;
        player.aoa = 0;
        player.liftRatio = player.aircraftType === "heli" ? 1 : 0;
        player.airborneTime = 0;
        player.wavePhase = 0;
        player.prevHInput = 0;
        player.oppHoldTime = 0;
        player.dir = player.team === "allied" ? 1 : -1;
        player.hp = cfg.maxHp;
        player.secondaryAmmo = cfg.maxSecondary;
        resetPlayerRaidAccuracy(player);
        player.burstReservoir = BURST_MAX_TICKS;
        player.turnTimer = 0;
        player.turnDuration = cfg.turnDuration;
        player.landedAtBase = true;
        player.inServiceZone = player.aircraftType === "heli";
        player.samWarningTicks = 0;
        player.aaWarningTicks = 0;
        player.botAi = null;
        if (player.aircraftType === "heli") {
          player.passengers = ["infantry", "infantry", "infantry", "infantry"];
        }
        state.events.push({ type: "player_respawned", playerId: player.id, tick: state.tick });
      }
      continue;
    }

    if (player.crashing) {
      updateCrashSlide(state, player, DT);
      continue;
    }

    // When steering a launched V2 cruise missile, aircraft coasts hands-off while arrow keys steer V2
    const rawInput = resolvedInputs[player.id] !== undefined
      ? resolvedInputs[player.id]
      : (player.isBot && state.botsEnabled ? computeBotPilotInput(state, player) : {});
    resolvedInputs[player.id] = rawInput;
    const aircraftInput = player.controllingV2Id ? {} : rawInput;
    const status = player.aircraftType === "heli"
      ? updateHeli(player, aircraftInput, DT)
      : updateP47(state, player, aircraftInput, DT);

    if (status === "crash") {
      killPlayerAircraft(state, player);
      continue;
    }

    player.landedAtBase = player.y <= 0.5 && isOnFriendlyPad(player) && Math.abs(player.vx) < 25;
    player.inServiceZone = player.y <= 0.5 && isOnFriendlyServiceZone(player) && Math.abs(player.vx) < 25;
    if (player.inServiceZone) {
      // Landing mid-raid (or rearming in service zone) resets single-raid accuracy streak
      if ((player.raidShotsFired || 0) > 0 && (player.raidShotsFired || 0) < (player.raidRequiredShots || AIRCRAFT_CONFIG[player.aircraftType]?.maxSecondary || 8)) {
        resetPlayerRaidAccuracy(player);
      }
      // Auto-repair, silent ammo reload & civilian evacuation payout (no modal!)
      if (player.hp < player.maxHp) {
        player.hp = Math.min(player.maxHp, player.hp + 100 * DT);
      }
      player.resupplyTicks += 1;
      if (player.resupplyTicks >= 30) {
        player.resupplyTicks = 0;
        if (player.secondaryAmmo < player.maxSecondary) {
          player.secondaryAmmo += 1;
          resetPlayerRaidAccuracy(player);
        }
      }

      const civCount = getHeliCivilianCount(player);
      if (civCount > 0) {
        player.passengers = player.passengers.filter((p) => p !== "civilian");
        startCivilianOffboard(state, {
          team: player.team,
          sourceX: player.x,
          count: civCount,
          by: "heli",
          playerId: player.id
        });
      }
    } else {
      player.resupplyTicks = 0;
    }

    updateWeapons(state, player, aircraftInput);
  }

  // 2. Update Practice Targets (simple patrol + respawn for Phase 1 combat testing)
  for (const t of state.targets) {
    if (t.hp <= 0) {
      t.respawnTimer -= DT;
      if (t.respawnTimer <= 0) {
        t.hp = t.maxHp;
      }
      continue;
    }
    t.x += t.vx * DT;
    if (t.x <= t.minX) { t.x = t.minX; t.vx = Math.abs(t.vx); t.dir = 1; }
    if (t.x >= t.maxX) { t.x = t.maxX; t.vx = -Math.abs(t.vx); t.dir = -1; }
  }

  // 3. Update Phase 2 Ground Units, Defenses, B-52 Raids & Steerable V2 Missiles
  updateGroundUnits(state);
  updateDefenses(state);
  updateB52s(state);
  updateV2s(state, resolvedInputs);

  // 4. Update Projectiles (straight-line fuel tracking, gravity & hit detection)
  updateProjectiles(state);

  // 5. Update Stranded Civilians, Base Offboarding & Helicopter/Ambulance Boarding
  updateCivilians(state);
  updateOffboardingCivilians(state);
  updateInfantryBoarding(state, resolvedInputs);

  // 7. Update Paratroopers (Descent -> Chute Collapse -> March to nearest Bunker)
  const { minX: paraMinX, maxX: paraMaxX } = getWorldBounds(state);
  for (let i = state.paratroopers.length - 1; i >= 0; i--) {
    const p = state.paratroopers[i];
    if ((p.pickupGraceTicks || 0) > 0) p.pickupGraceTicks -= 1;
    if (p.phase === "descent") {
      p.vx *= Math.pow(0.15, DT);
      p.x = clamp(p.x + p.vx * DT, paraMinX + 40, paraMaxX - 40);
      p.y += p.vy * DT;
      if (p.y <= 0) {
        p.y = 0;
        p.vy = 0;
        p.vx = 0;
        p.phase = "collapse";
        p.collapseTimer = 0.35;
      }
    } else if (p.phase === "collapse") {
      p.collapseTimer -= DT;
      if (p.collapseTimer <= 0) {
        p.phase = "march";
      }
    } else {
      const capturable = state.bunkers.find(
        (b) => Math.abs(b.x - p.x) <= 22 && b.owner !== p.team && (b.owner === "neutral" || b.hp <= 0)
      );
      if (capturable) {
        capturable.owner = p.team;
        capturable.hp = capturable.maxHp;
        ensureTeamStats(state, p.team).bunkersCaptured += 1;
        state.events.push({ type: "bunker_captured", bunkerId: capturable.id, team: p.team, tick: state.tick });
        state.paratroopers.splice(i, 1);
        continue;
      }

      if ((p.fireCooldown || 0) > 0) p.fireCooldown -= 1;
      const forwardDir = p.team === "allied" ? 1 : -1;
      const infCfg = UNIT_CONFIG.infantry;
      p.dir = forwardDir;
      const tgt = findGroundEnemyTarget(state, p.x, p.team, infCfg.range, { forwardOnly: true });
      if (tgt) {
        p.vx = 0;
        if ((p.fireCooldown || 0) <= 0) {
          fireGroundProjectile(state, p, "bullet", tgt.x, tgt.y, infCfg.damage, infCfg.projSpeed, { originY: 14, lifeTicks: 40 });
          p.fireCooldown = getGroundUnitFireCooldown(infCfg.fireCooldownTicks, p);
        }
      } else {
        const lowAirTgt = findLowAirEnemyTarget(state, p.x, 14, p.team, infCfg.range);
        if (lowAirTgt && (p.fireCooldown || 0) <= 0) {
          fireGroundProjectile(state, p, "bullet", lowAirTgt.x, lowAirTgt.y, infCfg.damage, infCfg.projSpeed, { originY: 14, lifeTicks: 45 });
          p.fireCooldown = getGroundUnitFireCooldown(infCfg.fireCooldownTicks, p);
        }
        const speedMult = getGroundUnitSpeedMultiplier(p);
        p.vx = forwardDir * infCfg.speed * speedMult;
        p.x = clamp(p.x + p.vx * DT, paraMinX + 60, paraMaxX - 60);
        p.walkPhase += DT * 10 * speedMult;
      }
    }
  }

  return state;
}
