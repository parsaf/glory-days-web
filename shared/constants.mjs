export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

export const MIN_X = -9583;
export const MAX_X = 9583;
export const WORLD_WIDTH = MAX_X - MIN_X; // 19166
export const GROUND_Y = 0;
export const CEILING_Y = 660;

// P-47 straight missile fuel distance: 4000m
export const MISSILE_FUEL_DISTANCE = 4000;
export const GRAVITY = 380;

// Unified air-to-air / SAM ordnance balance & Heli missile drop/boost mechanics
export const AIRCRAFT_ORDNANCE_DAMAGE = 100;
export const HELI_MISSILE_DROP_TICKS = 12;            // 0.20s drop under heli belly
export const HELI_MISSILE_BOOST_TICKS = 12;           // 0.20s rapid booster acceleration
export const HELI_MISSILE_UNBOOSTED_DAMAGE_MULT = 0.7;

// 60 Hz Primary Gun Burst-Fire Reservoir constants
export const BURST_MAX_TICKS = 80;         // 1.33s rapid fire buffer (16 shots)
export const BURST_FIRE_INTERVAL = 5;      // 12 shots/sec while reservoir > 0
export const SLOW_FIRE_INTERVAL = 30;      // 1 shot per 0.5s once empty
export const BURST_RECHARGE_DELAY = 120;   // 2.0s trigger-off wait before recharge
export const BURST_RECHARGE_RATE = 3;      // refills 80 ticks in 27 ticks (0.45s)

// Base & Map Landmarks
export const BASES = {
  allied: {
    team: "allied",
    hqX: -7583,
    padMinX: -7503,
    padMaxX: -7223,
    padCenterX: -7363,
    stripMinX: -8923,
    stripMaxX: -7723,
    stripCenterX: -8323,
    stripSpawnX: -8723,
    serviceMinX: -8418,
    serviceMaxX: -8228,
    siloX: -9103,
    maxHp: 5000
  },
  enemy: {
    team: "enemy",
    hqX: 7583,
    padMinX: 7223,
    padMaxX: 7503,
    padCenterX: 7363,
    stripMinX: 7723,
    stripMaxX: 8923,
    stripCenterX: 8323,
    stripSpawnX: 8723,
    serviceMinX: 8228,
    serviceMaxX: 8418,
    siloX: 9103,
    maxHp: 5000
  }
};

export const BUNKER_X_POSITIONS = [-6683, -4253, -1823, 1823, 4253, 6683];

// Aircraft Stats & Physics Tuning
export const AIRCRAFT_CONFIG = {
  heli: {
    id: "heli",
    label: "Attack & Transport Helicopter",
    maxHp: 350,
    maxSpeedX: 360,
    maxSpeedY: 270,
    accelX: 670,
    accelY: 560,
    horizDragRate: 2.53,
    groundDragRate: 4.6,
    verticalDamping: 2.5,
    maxTiltPitch: 0.5,
    tiltResponse: 9.5,
    maxSecondary: 8,
    secondaryCooldownTicks: 18,
    cabinCapacity: 8,
    civilianCapacity: 8,
    turnDuration: 0.31,
    turnSpeedThreshold: 35,
    turnDriftScale: 0.45,
    idleSinkSpeed: 72,
    crashLandingVy: 185,
    primarySpeed: 1000,
    primaryRange: 1100,
    primaryAngleDeg: 0, // straight out front of cockpit (tilts with pitch)
    primaryDamage: 14,
    missileSpeed: 910,
    missileDamage: 160,
    missileAirDamage: 100,
    secondaryDamage: 160,
    missileFuelDistance: 4000,
    pickupMaxAlt: 12,
    pickupMaxSpeed: 95,
    civAttractMaxAlt: 180,
    civAttractRadius: 400,
    paraDropVxFactor: 0.25,
    paraDescentSpeed: 65,
    hitRadius: 34
  },
  p47: {
    id: "p47",
    label: "P-47 Thunderbolt",
    maxHp: 200,
    cruiseSpeed: 510,
    maxSpeed: 720,
    speedTimeConst: 0.34,      // ~1.0s smooth accel/decel between cruiseSpeed & maxSpeed
    throttleSpoolTime: 0.24,   // Engine spool-up/down time constant (bell-shaped accel S-curve)
    idleThrust: 0,            // Tiny constant passive prop idle thrust (px/s^2; 0 = pure glider)
    parasiticDragAtCruise: 55, // Gentle level airframe drag at cruiseSpeed (px/s^2)
    realisticAuthority: false, // When true, wing lift & authority depend purely on airspeed (v^2), ignoring cruiseSpeed & throttle u
    groundAccelRate: 160,
    groundBrakeRate: 360,
    groundFriction: 180,
    gravity: 360,              // Downward gravity acceleration (px/s^2)
    liftSlope: 360,            // Dynamic AoA lift slope (smooth finite-wing curve)
    stallAoA: 0.32,            // Peak-lift angle of attack (rad)
    offThrottleBaseLift: 0.7, // Off-throttle baseline wing lift fraction at cruiseSpeed
    offThrottleAoALift: 0.56,  // Off-throttle dynamic AoA lift fraction (brief nose-up climb)
    inducedDragCoeff: 0.0022,  // AoA-squared drag along velocity (bleeds speed on nose-up climb/flare)
    verticalDragCoeff: 0.0095, // High-AoA belly drag opposing downward vy when nose-up
    noseDroopRate: 0.45,       // Gradual off-throttle nose-down droop rate (1/s, ~2.5-3.5s)
    noseDroopTarget: -0.48,    // Asymptotic off-throttle nose-down droop angle (rad)
    turnCommitTime: 0.3,      // Seconds holding opposite key to commit U-turn at any speed
    turnRevertTime: 0.22,      // Seconds to reverse turn-initiation animation if released early
    takeoffSpeed: 280,
    landingFatalLowSpeed: 275,
    landingSafeMinSpeed: 330,
    landingSafeMaxSpeed: 430,
    landingFatalHighSpeed: 560,
    landingMaxRedDamageFrac: 0.5,
    landingMinNoseDownPitch: 0.06,
    bounceElasticity: 0.55,
    bounceBaseVy: 38,
    bounceSpeedRetention: 0.78,
    crashSlideTicks: 66,
    crashSlideDecel: 210,
    maxPitch: 0.56,
    pitchRate: 1.9,
    pitchLevelRate: 2,
    maxSecondary: 12,
    secondaryCooldownTicks: 18,
    cabinCapacity: 0,
    civilianCapacity: 0,
    turnDuration: 0.48,
    sineOmega: 1.15,           // long horizontal wavelength
    sineAmpVel: 18,            // gentle vertical velocity wave
    sinePitchAmp: 0.032,       // subtle matching nose pitch
    primarySpeed: 1300,
    primaryRange: 1600,
    primaryDamage: 22,
    bombDamage: 220,
    bombAirDamage: 100,
    secondaryDamage: 220,
    hitRadius: 30
  }
};

export const DEFAULT_HELI_CONFIG = Object.freeze({ ...AIRCRAFT_CONFIG.heli });
export const DEFAULT_P47_CONFIG = Object.freeze({ ...AIRCRAFT_CONFIG.p47 });

export function evaluateP47LandingSpeed(speed, maxHp = AIRCRAFT_CONFIG.p47.maxHp, cfg = AIRCRAFT_CONFIG.p47) {
  const safeMin = cfg.landingSafeMinSpeed ?? 330;
  const safeMax = Math.max(safeMin + 10, cfg.landingSafeMaxSpeed ?? 430);
  const fatalLow = Math.min(safeMin - 5, cfg.landingFatalLowSpeed ?? 275);
  const fatalHigh = Math.max(safeMax + 5, cfg.landingFatalHighSpeed ?? 560);
  const rawFrac = cfg.landingMaxRedDamageFrac ?? 0.50;
  const maxRedFrac = rawFrac < 0.05 ? 0.05 : rawFrac > 0.95 ? 0.95 : rawFrac;

  let zone = "blue";
  let fatal = false;
  let severity = 0;
  let damage = 0;

  if (speed <= fatalLow) {
    zone = "fatal_low";
    fatal = true;
    severity = 1;
    damage = maxHp;
  } else if (speed < safeMin) {
    zone = "red_low";
    severity = (safeMin - speed) / (safeMin - fatalLow);
    damage = severity * maxHp * maxRedFrac;
  } else if (speed <= safeMax) {
    zone = "blue";
    severity = 0;
    damage = 0;
  } else if (speed < fatalHigh) {
    zone = "red_high";
    severity = (speed - safeMax) / (fatalHigh - safeMax);
    damage = severity * maxHp * maxRedFrac;
  } else {
    zone = "fatal_high";
    fatal = true;
    severity = 1;
    damage = maxHp;
  }

  const gaugeMin = Math.min(fatalLow - 25, 240);
  const gaugeMax = Math.max(fatalHigh + 60, cfg.maxSpeed ?? 720);
  let gaugePos = 0.5;
  if (speed <= fatalLow) {
    const span = Math.max(1, fatalLow - gaugeMin);
    gaugePos = ((speed - gaugeMin) / span) * 0.12;
  } else if (speed <= safeMin) {
    gaugePos = 0.12 + ((speed - fatalLow) / Math.max(1, safeMin - fatalLow)) * 0.18;
  } else if (speed <= safeMax) {
    gaugePos = 0.30 + ((speed - safeMin) / Math.max(1, safeMax - safeMin)) * 0.40;
  } else if (speed <= fatalHigh) {
    gaugePos = 0.70 + ((speed - safeMax) / Math.max(1, fatalHigh - safeMax)) * 0.18;
  } else {
    const span = Math.max(1, gaugeMax - fatalHigh);
    gaugePos = 0.88 + ((speed - fatalHigh) / span) * 0.12;
  }
  gaugePos = gaugePos < 0 ? 0 : gaugePos > 1 ? 1 : gaugePos;

  return {
    zone,
    fatal,
    severity,
    damage,
    gaugePos,
    safeMin,
    safeMax,
    fatalLow,
    fatalHigh
  };
}

// Shared Camera Framing & Elevation FOV (identical for Chopper & P-47)
export const CAMERA_CONFIG = {
  lowAltZoom: 1.08,
  highAltZoom: 0.65,
  lowAltThreshold: 220,
  zoomTransitionBand: 160,
  zoomLerpRate: 2.6,
  groundBaseFrac: 0.82,
  topFollowFrac: 0.28,
  ceilingHeadroomPx: 105,
  verticalLerpRate: 7,
  lookAheadVelFactor: 0.42,
  lookAheadDirOffset: 130
};

export const DEFAULT_CAMERA_CONFIG = Object.freeze({ ...CAMERA_CONFIG });

export const HELI_BOT_CONFIG = {
  // Air combat & pursuit
  airVisualRange: 950,            // Slant range to shift focus onto enemy aircraft
  airEngageHysteresisRange: 1150, // Keep tracking engaged air target slightly past visual range
  airMaxBehindFront: 800,         // Normal max distance behind frontline to chase healthy air targets
  airPursuitHpRatio: 0.20,        // Only pursue deep behind frontline if enemy HP <= 20%
  airPursuitMaxBehindFront: 1700, // Hard cap behind frontline even for <= 20% HP pursuit
  airPursuitMaxGap: 640,          // Max horizontal gap to chase a <= 20% HP enemy heli
  airPursuitMaxGapFastP47: 420,   // Max horizontal gap if chasing a fast-fleeing P-47 (vx > 290)
  enemyHqNoChaseDist: 1100,       // Never chase enemy aircraft into enemy HQ area
  aerialBattleRange: 850,         // Slant range defining active aerial battle (blocks ammo-only RTB)
  dogfightMinStandoff: 200,       // Preferred minimum horizontal distance in air combat
  dogfightMaxStandoff: 400,       // Preferred maximum horizontal distance in air combat

  // Strategic RTB & refit
  lowHpRetreatRatio: 0.35,        // Retreat even during combat when HP <= 35%
  pursuitMinHpRatio: 0.40,        // Do not pursue deep kills if own HP < 40%
  baseReadyHpRatio: 0.92,         // Repair threshold on pad before takeoff
  scrambleEnemyDist: 550,         // Scramble off pad early if enemy aircraft is right overhead

  // Frontline ground attack & bunker breaking
  groundMaxBehindFront: 1800,     // Focus on enemy frontline echelon
  bunkerMaxBehindFront: 2000,     // Break frontline bunkers & immediate support bunker, not deep rear
  strafeBreakDist: 195,           // Close-in distance to break off a gunship strafing pass
  strafeStandoffDist: 580,        // Pull-back distance on friendly side before re-attacking
  minCombatY: 52,                 // Stay above horizontal MBT/howitzer/infantry fire (y <= 38)
  maxCombatY: 175,                // Ceiling for ground strafe alignment

  // Opportunistic transport & rescue
  bunkerDetourMaxDist: 1300,      // Max distance for opportunistic bunker capture detour
  bunkerAaDangerDist: 500,        // Avoid capturing a bunker guarded by an AA truck within this range
  civDetourMaxDist: 950,          // Max distance for opportunistic civilian rescue detour
  civReturnDetourMaxDist: 420,    // Scoop safe civilian along return-to-base route
  civEnemyDangerDist: 520,        // Don't land for civilian if enemy ground combat unit is this close
  civAmbulanceClaimDist: 220,     // Let nearby friendly ambulance with cabin space handle it

  // Threat evasion
  evadeLookaheadSec: 1.35,        // Projectile CPA lookahead window
  evadeDangerRadius: 82,          // CPA threshold to trigger evasion
  evadeDropTicks: 32,             // Duration of dive/drop maneuver (~0.53s)
  evadeClimbTicks: 32,            // Duration of pop-up/climb maneuver (~0.53s)
  evadeBreakTurnTicks: 42,        // Duration of break-turn away from threat (~0.70s)
  evadeCooldownTicks: 18,         // Brief cooldown after maneuver unless imminent hit (< 0.45s)
  evadeFloorY: 48,                // Never dive below this altitude during evasion

  // Dynamic air-to-air tactics & humanization
  airPassThroughDist: 165,        // Base distance to fly past target before turning to re-engage
  airSlashOffsetY: 72,            // Altitude above target for high-speed downward nose-rake slash
  airUndercutOffsetY: 85,         // Altitude below target for defensive slip-under pass
  airWeaveAmpY: 58,               // Vertical weave amplitude during press_weave
  airPressMinRange: 170,          // Close-in press range during aggressive dogfighting
  airPressMaxRange: 340,          // Outer press range before surging closer
  airReactionMinTicks: 6,         // Min visual perception sample interval (~100ms)
  airReactionMaxTicks: 10,        // Max visual perception sample interval (~167ms)
  airAimWanderMaxY: 26,           // Max gentle vertical tracking imperfection (±px)
  airPrimaryAimTolerance: 95,     // Vertical tolerance (px) for air-to-air primary cannon bursts
  airSecondaryAimTolerance: 58,   // Vertical tolerance (px) for air-to-air missile shots
  airPrimaryBurstHoldTicks: 14,   // Follow-through burst duration (~0.23s) once primary fires at air
  airFireReactMinTicks: 1,        // Min trigger reaction delay on newly lined-up air target
  airFireReactMaxTicks: 4,        // Max trigger reaction delay
  airMissileReactBonusTicks: 2,   // Extra hesitation before launching air-to-air missiles
  airTacticMinTicks: 55,          // Min commitment to a chosen dogfight tactic (~0.9s)
  airTacticMaxTicks: 120          // Max commitment before re-scoring tactics (~2.0s)
};

export const P47_BOT_CONFIG = {
  // Air combat, interception & pursuit
  airVisualRange: 1150,           // Slant range to shift focus onto enemy aircraft
  airEngageHysteresisRange: 1400, // Keep tracking engaged air target slightly past visual range
  airMaxBehindFront: 950,         // Normal max distance behind enemy frontline to chase healthy air targets
  airPursuitHpRatio: 0.20,        // Only pursue deep behind frontline if enemy HP <= 20%
  airPursuitMaxBehindFront: 1850, // Hard cap behind frontline even for <= 20% HP pursuit
  airPursuitMaxGap: 900,          // Max horizontal gap to chase a <= 20% HP enemy aircraft
  enemyHqNoChaseDist: 1150,       // Never chase enemy aircraft into enemy HQ area
  aerialBattleRange: 1000,        // Slant range defining active aerial battle (blocks ammo-only RTB)
  b52InterceptRange: 5500,        // Dedicated high-altitude B-52 interception range

  // Dynamic air-to-air tactics & humanization
  airPassThroughDist: 420,        // Distance to fly past enemy aircraft before U-turning to re-engage
  airSlashOffsetY: 85,            // Altitude offset during high-speed head-on merge
  airBnZClimbY: 310,              // Boom-and-zoom perch altitude against low helicopters
  airReactionMinTicks: 6,         // Min visual perception sample interval (~100ms)
  airReactionMaxTicks: 10,        // Max visual perception sample interval (~167ms)
  airAimWanderMaxY: 28,           // Max gentle vertical tracking imperfection (±px)
  airPrimaryAimTolerance: 105,    // Generous vertical tolerance (px) for spammy wing cannon bursts
  airPrimaryBurstHoldTicks: 16,   // Follow-through burst duration (~0.27s) once primary fires at air
  airFireReactMinTicks: 1,        // Min trigger reaction delay on newly lined-up air target
  airFireReactMaxTicks: 4,        // Max trigger reaction delay

  // Strategic RTB & safe runway landing
  lowHpRetreatRatio: 0.35,        // Retreat even during combat when HP <= 35%
  pursuitMinHpRatio: 0.40,        // Do not pursue deep kills if own HP < 40%
  baseReadyHpRatio: 0.92,         // Repair threshold on pad before takeoff
  scrambleEnemyDist: 750,         // Scramble off pad early if enemy aircraft threatens base
  landingApproachDist: 1150,      // Distance from pad center to begin shallow landing glide

  // Frontline dive-strafing & bombing
  groundMaxBehindFront: 1800,     // Focus on enemy frontline echelon
  bunkerMaxBehindFront: 2000,     // Break frontline bunkers & immediate support bunker, not deep rear
  attackRunAltitude: 245,         // Cruise/setup altitude before diving onto ground targets
  diveStartDist: 660,             // Horizontal range to nose down onto ground target
  pulloutDist: 190,               // Pull up before passing directly over target
  minCombatY: 98,                 // Hard pull-out floor to prevent ground impact
  extendAfterPassDist: 560,       // Distance to extend past target before U-turning for next pass
  bombReleaseTolX: 78,            // Horizontal tolerance (px) around exact ballistic impact point

  // Threat evasion
  evadeLookaheadSec: 1.45,        // Projectile CPA lookahead window
  evadeDangerRadius: 88,          // CPA threshold to trigger evasion
  evadeTicks: 36,                 // Duration of climb/dive break (~0.60s)
  evadeTurnTicks: 48,             // Duration of defensive turn-back (~0.80s)
  evadeCooldownTicks: 20,         // Cooldown after maneuver unless imminent hit (< 0.45s)
  evadeFloorY: 105                // Never dive below this altitude during evasion
};

export const HELI_TUNING_SCHEMA = [
  {
    group: "Horizontal Flight & Tilt Aiming",
    items: [
      { key: "maxSpeedX", label: "Max Horizontal Speed", min: 100, max: 550, step: 10, unit: "px/s", desc: "Top forward or reverse horizontal flight speed." },
      { key: "accelX", label: "Horizontal Thrust Accel", min: 150, max: 1200, step: 10, unit: "px/s²", desc: "Horizontal thrust acceleration when holding Left/Right." },
      { key: "horizDragRate", label: "Airborne Horizontal Drag", min: 0.2, max: 8.0, step: 0.1, unit: "1/s", desc: "Exponential horizontal speed damping rate when Left/Right is released." },
      { key: "maxTiltPitch", label: "Max Nose Tilt Angle", min: 0.04, max: 0.60, step: 0.01, unit: "rad", desc: "Steepest forward/backward pitch tilt reached at full horizontal speed (affects cockpit weapon aim)." },
      { key: "tiltResponse", label: "Tilt Responsiveness", min: 1.0, max: 20.0, step: 0.5, unit: "1/s", desc: "How quickly the fuselage pitches toward its target tilt angle." }
    ]
  },
  {
    group: "Vertical Collective, Hover & Landing",
    items: [
      { key: "maxSpeedY", label: "Max Climb / Dive Speed", min: 80, max: 450, step: 10, unit: "px/s", desc: "Maximum vertical climb and descent speed." },
      { key: "accelY", label: "Collective Accel", min: 150, max: 1200, step: 10, unit: "px/s²", desc: "Vertical thrust acceleration when holding Up/Down." },
      { key: "idleSinkSpeed", label: "Hands-Off Idle Sink", min: 0, max: 120, step: 2, unit: "px/s", desc: "Gentle downward drift rate when airborne without Up/Down input (0 = true hover lock)." },
      { key: "verticalDamping", label: "Vertical Settle Damping", min: 0.5, max: 10.0, step: 0.2, unit: "1/s", desc: "How fast vertical velocity settles toward idle sink when Up/Down is released." },
      { key: "crashLandingVy", label: "Off-Pad Crash Threshold", min: 60, max: 350, step: 5, unit: "px/s", desc: "Downward impact speed magnitude off the friendly base pad that causes a fatal crash." }
    ]
  },
  {
    group: "Airborne Turnaround (Yaw)",
    items: [
      { key: "turnDuration", label: "Yaw Turn Duration", min: 0.15, max: 1.50, step: 0.02, unit: "s", desc: "Time taken to pivot 180° left/right using heli_turn frames." },
      { key: "turnSpeedThreshold", label: "Turn Trigger Forward Speed", min: -80, max: 200, step: 5, unit: "px/s", desc: "Max forward velocity (vx * dir) at which opposite input triggers an airborne 180° flip." },
      { key: "turnDriftScale", label: "Turnaround Drift Scale", min: 0, max: 1.2, step: 0.05, unit: "×", desc: "Horizontal drift multiplier preserved during the yaw turnaround arc." }
    ]
  },
  {
    group: "Weapons & Hull",
    items: [
      { key: "maxHp", label: "Hull Max HP", min: 100, max: 800, step: 10, unit: "HP", desc: "Maximum helicopter armor hit points." },
      { key: "primaryAngleDeg", label: "Gun Mount Depression", min: -35, max: 15, step: 1, unit: "deg", desc: "Static cockpit gun angle offset added to fuselage pitch (0° = straight ahead)." },
      { key: "primarySpeed", label: "Autocannon Muzzle Speed", min: 500, max: 1800, step: 25, unit: "px/s", desc: "Velocity of primary gun bullets." },
      { key: "primaryDamage", label: "Autocannon Damage", min: 4, max: 50, step: 1, unit: "dmg", desc: "Damage inflicted per primary gun round." },
      { key: "maxSecondary", label: "Missile Rack Capacity", min: 1, max: 16, step: 1, unit: "msl", desc: "Maximum secondary missiles carried before needing base reload." },
      { key: "secondaryCooldownTicks", label: "Missile Reload Cooldown", min: 5, max: 60, step: 1, unit: "ticks", desc: "60 Hz ticks between consecutive secondary missile shots." },
      { key: "missileSpeed", label: "Missile Flight Speed", min: 350, max: 1400, step: 20, unit: "px/s", desc: "Straight-line cruise velocity of secondary missiles." },
      { key: "missileDamage", label: "Missile Damage", min: 40, max: 350, step: 10, unit: "dmg", desc: "Impact damage dealt by each helicopter missile." },
      { key: "missileFuelDistance", label: "Missile Fuel Range", min: 400, max: 6000, step: 100, unit: "m", desc: "Straight-line powered distance before missile fuel burns out and drops under gravity." }
    ]
  },
  {
    group: "Transport, Paratroopers & Rescue",
    items: [
      { key: "cabinCapacity", label: "Paratrooper Cabin Capacity", min: 2, max: 16, step: 1, unit: "slots", desc: "Max paratroopers / friendly infantry carried onboard (independent of civilians)." },
      { key: "civilianCapacity", label: "Civilian Cabin Capacity", min: 1, max: 16, step: 1, unit: "civs", desc: "Max rescued civilians carried onboard (independent of paratroopers)." },
      { key: "pickupMaxAlt", label: "Max Infantry Pickup / Drop Alt", min: 5, max: 60, step: 1, unit: "m", desc: "Highest altitude allowing friendly infantry loading and low-hover troop dropoff." },
      { key: "pickupMaxSpeed", label: "Max Infantry Pickup Speed", min: 20, max: 220, step: 5, unit: "px/s", desc: "Fastest horizontal speed |vx| allowed when boarding friendly infantry." },
      { key: "civAttractMaxAlt", label: "Low-Flying Civ Attract Alt", min: 40, max: 350, step: 10, unit: "m", desc: "Maximum helicopter altitude at which stranded civilians run toward the chopper." },
      { key: "civAttractRadius", label: "Civilian Visual Attract Radius", min: 60, max: 600, step: 10, unit: "m", desc: "Horizontal distance from which stranded civilians notice a low chopper and sprint to board." },
      { key: "paraDropVxFactor", label: "Paratroop Drift Inherited", min: 0, max: 1.0, step: 0.05, unit: "×", desc: "Fraction of helicopter horizontal velocity inherited by dropped paratroopers." },
      { key: "paraDescentSpeed", label: "Paratroop Descent Speed", min: 25, max: 150, step: 5, unit: "px/s", desc: "Vertical parachute descent rate of dropped paratroopers." }
    ]
  }
];

export const P47_TUNING_SCHEMA = [
  {
    group: "Cruise, Thrust & Reversible Turnaround",
    items: [
      { key: "maxSpeed", label: "Top Speed (Thrust)", min: 250, max: 900, step: 10, unit: "px/s", desc: "Top airspeed reached smoothly over ~1s while holding thrust." },
      { key: "cruiseSpeed", label: "Cruise Speed", min: 200, max: 750, step: 10, unit: "px/s", desc: "Baseline airspeed to which air drag smoothly decays over ~1s off-throttle." },
      { key: "speedTimeConst", label: "Speed Response Time", min: 0.12, max: 1.0, step: 0.02, unit: "s", desc: "Exponential time constant governing ~1s smooth accel/decel between cruise and max speed." },
      { key: "throttleSpoolTime", label: "Engine Spool Time", min: 0.05, max: 0.60, step: 0.01, unit: "s", desc: "Throttle spool-up/down lag shaping the bell-curve acceleration and softening short thrust bursts." },
      { key: "idleThrust", label: "Passive Idle Thrust", min: 0, max: 60, step: 1, unit: "px/s²", desc: "Tiny constant prop idle force when thrust is released (0 = pure glider; never enough to climb)." },
      { key: "takeoffSpeed", label: "Runway Takeoff Speed", min: 100, max: 400, step: 5, unit: "px/s", desc: "Runway speed needed before Up lifts off with forward thrust." },
      { key: "groundAccelRate", label: "Runway Ground Accel", min: 50, max: 500, step: 10, unit: "px/s²", desc: "Runway rolling acceleration (slower than flight throttle)." },
      { key: "turnCommitTime", label: "Turn Hold Commit Time", min: 0.08, max: 0.80, step: 0.02, unit: "s", desc: "Seconds holding opposite key at any airspeed to commit a U-turn (releasing sooner reverses)." },
      { key: "turnRevertTime", label: "Turn Cancel Unwind Time", min: 0.06, max: 0.60, step: 0.02, unit: "s", desc: "Seconds for partial turn sprite animation to unwind if opposite key is released early." },
      { key: "turnDuration", label: "Committed U-Turn Arc", min: 0.2, max: 1.5, step: 0.02, unit: "s", desc: "Duration of the post-commit U-turn reversal arc through broadside." }
    ]
  },
  {
    group: "2D Aerodynamics (Lift, Drag & Gravity)",
    items: [
      { key: "realisticAuthority", kind: "checkbox", label: "Realistic Airspeed Authority (Ignore Cruise/Throttle)", desc: "When enabled, wing lift & control authority depend purely on airspeed (v²) and AoA rather than cruiseSpeed or throttle u." },
      { key: "gravity", label: "Gravity", min: 100, max: 700, step: 10, unit: "px/s²", desc: "Downward gravitational pull when airborne." },
      { key: "liftSlope", label: "Dynamic AoA Lift Slope", min: 150, max: 1000, step: 10, unit: "px/s²", desc: "Strength of angle-of-attack lift turning the flight path toward the nose." },
      { key: "stallAoA", label: "Peak-Lift Stall AoA", min: 0.12, max: 0.55, step: 0.01, unit: "rad", desc: "Angle of attack of maximum wing lift before smooth stall rolloff." },
      { key: "offThrottleBaseLift", label: "Off-Throttle Wing Lift", min: 0.4, max: 1.1, step: 0.02, unit: "×g", desc: "Baseline wing camber support at cruise speed off-throttle (values <1 cause natural sink)." },
      { key: "offThrottleAoALift", label: "Off-Throttle Flare Lift", min: 0.1, max: 1.0, step: 0.02, unit: "×", desc: "Dynamic AoA lift remaining off-throttle for brief nose-up elevation gain." },
      { key: "inducedDragCoeff", label: "Induced AoA Speed Drag", min: 0, max: 0.006, step: 0.0001, unit: "1/m", desc: "Airspeed drag proportional to sin²(AoA); bleeds speed during nose-up climb & landing flare." },
      { key: "verticalDragCoeff", label: "Nose-Up Belly Descent Drag", min: 0, max: 0.025, step: 0.0005, unit: "1/m", desc: "High-AoA vertical air drag resisting downward sink (makes nose-up descend slower than nose-down)." },
      { key: "parasiticDragAtCruise", label: "Level Airframe Drag", min: 0, max: 140, step: 5, unit: "px/s²", desc: "Baseline airframe drag at cruiseSpeed (gradually bleeds airspeed when gliding level off-throttle)." }
    ]
  },
  {
    group: "Pitch, Nose Droop & Cruise Wave",
    items: [
      { key: "pitchRate", label: "Pitch Rate", min: 0.4, max: 5.0, step: 0.1, unit: "rad/s", desc: "Nose rotation responsiveness on Up/Down." },
      { key: "maxPitch", label: "Max Manual Pitch", min: 0.2, max: 1.2, step: 0.02, unit: "rad", desc: "Steepest climb/dive angle commanded by Up/Down." },
      { key: "pitchLevelRate", label: "Powered Auto-Level Rate", min: 0, max: 8.0, step: 0.1, unit: "1/s", desc: "How fast nose returns to level when Up/Down is released under thrust." },
      { key: "noseDroopRate", label: "Off-Throttle Nose Droop Rate", min: 0.1, max: 2.0, step: 0.05, unit: "1/s", desc: "Gradual rate at which nose pitches downward off-throttle over a few seconds." },
      { key: "noseDroopTarget", label: "Nose Droop Target Angle", min: -0.9, max: -0.1, step: 0.02, unit: "rad", desc: "Asymptotic downward nose angle reached off-throttle hands-off." },
      { key: "sineOmega", label: "Sine Wave Freq", min: 0, max: 4.0, step: 0.05, unit: "rad/s", desc: "Frequency of the powered level cruise vertical oscillation." },
      { key: "sineAmpVel", label: "Sine Wave Vertical Vel", min: 0, max: 80, step: 1, unit: "px/s", desc: "Gentle vertical speed amplitude of cruise bobbing." },
      { key: "sinePitchAmp", label: "Sine Wave Pitch Bob", min: 0, max: 0.15, step: 0.004, unit: "rad", desc: "Nose tilt amplitude paired with the cruise sine wave." }
    ]
  },
  {
    group: "Bounce & Crash Slide",
    items: [
      { key: "bounceElasticity", label: "Bounce Elasticity", min: 0, max: 1.2, step: 0.05, unit: "×", desc: "Vertical speed restitution multiplier on survivable impact." },
      { key: "bounceBaseVy", label: "Bounce Min Impulse", min: 0, max: 120, step: 2, unit: "px/s", desc: "Base upward kick added on survivable ground bounce." },
      { key: "bounceSpeedRetention", label: "Bounce Speed Kept", min: 0.2, max: 1.0, step: 0.02, unit: "×", desc: "Fraction of horizontal speed retained after bouncing." },
      { key: "crashSlideTicks", label: "Crash Slide Duration", min: 10, max: 180, step: 2, unit: "ticks", desc: "Max 60 Hz ticks the fatal wreck drags along the ground." },
      { key: "crashSlideDecel", label: "Crash Slide Friction", min: 40, max: 500, step: 10, unit: "px/s²", desc: "How fast the burning wreck slows while bulldozing units." }
    ]
  },
  {
    group: "Runway Landing & Speed Scale",
    items: [
      { key: "landingFatalLowSpeed", label: "Fatal Low Speed (Left Far-Red)", min: 180, max: 360, step: 5, unit: "px/s", desc: "Touchdown speed at or below this stalls out and explodes immediately." },
      { key: "landingSafeMinSpeed", label: "Safe Zone Min Speed (Blue Left)", min: 220, max: 450, step: 5, unit: "px/s", desc: "Minimum runway touchdown speed for zero-damage Blue-zone landing." },
      { key: "landingSafeMaxSpeed", label: "Safe Zone Max Speed (Blue Right)", min: 280, max: 550, step: 5, unit: "px/s", desc: "Maximum runway touchdown speed for zero-damage Blue-zone landing." },
      { key: "landingFatalHighSpeed", label: "Fatal High Speed (Right Far-Red)", min: 400, max: 700, step: 5, unit: "px/s", desc: "Touchdown speed at or above this overspeed-explodes immediately." },
      { key: "landingMaxRedDamageFrac", label: "Inner-Red Max Damage Ratio", min: 0.1, max: 0.9, step: 0.05, unit: "×HP", desc: "Max fraction of hull HP lost at the outer edge of the inner red warning zones." },
      { key: "landingMinNoseDownPitch", label: "Horizontal Nose Tolerance", min: 0, max: 0.25, step: 0.01, unit: "rad", desc: "Max slight nose-down angle still accepted as horizontal (any nose-up angle is always safe)." },
      { key: "groundBrakeRate", label: "Runway Brake Rate", min: 100, max: 700, step: 10, unit: "px/s²", desc: "Deceleration while holding opposite key on the tarmac." },
      { key: "groundFriction", label: "Runway Coast Friction", min: 40, max: 400, step: 10, unit: "px/s²", desc: "Passive rolling deceleration on the landing strip with no throttle/brake." }
    ]
  },
  {
    group: "Weapons & Hull",
    items: [
      { key: "maxHp", label: "Hull Max HP", min: 100, max: 800, step: 10, unit: "HP", desc: "Maximum P-47 airframe armor hit points." },
      { key: "primarySpeed", label: "Wing Cannon Muzzle Speed", min: 500, max: 2200, step: 25, unit: "px/s", desc: "Velocity of primary wing cannon rounds." },
      { key: "primaryRange", label: "Wing Cannon Range", min: 400, max: 3000, step: 50, unit: "m", desc: "Maximum travel distance of primary wing cannon bullets." },
      { key: "primaryDamage", label: "Wing Cannon Damage", min: 4, max: 50, step: 1, unit: "dmg", desc: "Damage inflicted per primary wing cannon round." },
      { key: "maxSecondary", label: "Bomb Rack Capacity", min: 1, max: 24, step: 1, unit: "bombs", desc: "Maximum dumb bombs carried before needing base reload." },
      { key: "secondaryCooldownTicks", label: "Bomb Release Cooldown", min: 5, max: 60, step: 1, unit: "ticks", desc: "60 Hz ticks between consecutive bomb drops." },
      { key: "bombDamage", label: "Bomb Ground Damage", min: 40, max: 350, step: 5, unit: "dmg", desc: "Impact damage dealt by each P-47 bomb against ground targets and bunkers." },
      { key: "bombAirDamage", label: "Bomb Air Damage", min: 40, max: 350, step: 5, unit: "dmg", desc: "Direct-hit damage dealt by a P-47 bomb against enemy aircraft." }
    ]
  }
];

export const CAMERA_TUNING_SCHEMA = [
  {
    group: "Shared Camera & Elevation FOV (Chopper + P-47)",
    items: [
      { key: "lowAltZoom", label: "Low-Alt Close Support Zoom", min: 0.80, max: 1.45, step: 0.02, unit: "×", desc: "Camera zoom while flying low in the bottom elevation band (slightly closer for aiming/CAS)." },
      { key: "highAltZoom", label: "High-Alt Wide FOV Zoom", min: 0.45, max: 1.10, step: 0.02, unit: "×", desc: "Camera zoom when climbing above the threshold for wide map & threat visibility." },
      { key: "lowAltThreshold", label: "Low/High Transition Alt", min: 80, max: 520, step: 10, unit: "m", desc: "Elevation threshold (bottom ~1/3 at 220m of 660m ceiling) above which camera begins zooming out." },
      { key: "zoomTransitionBand", label: "Zoom Transition Band", min: 40, max: 400, step: 10, unit: "m", desc: "Vertical altitude span over which zoom smoothly interpolates from low to high." },
      { key: "zoomLerpRate", label: "Zoom Response Rate", min: 0.5, max: 10.0, step: 0.2, unit: "1/s", desc: "How quickly camera zoom settles toward the target altitude zoom." },
      { key: "groundBaseFrac", label: "Ground Baseline Height", min: 0.65, max: 0.92, step: 0.01, unit: "×H", desc: "Resting ground screen position fraction from top of canvas at low altitude." },
      { key: "topFollowFrac", label: "High-Alt Player Screen Pos", min: 0.16, max: 0.50, step: 0.02, unit: "×H", desc: "Target fraction from top of canvas where high-climbing aircraft are framed." },
      { key: "ceilingHeadroomPx", label: "Ceiling Top Headroom", min: 60, max: 220, step: 5, unit: "px", desc: "Minimum sky headroom reserved above CEILING_Y (and B-52 bombers) at max altitude." },
      { key: "verticalLerpRate", label: "Vertical Tracking Rate", min: 2.0, max: 15.0, step: 0.5, unit: "1/s", desc: "Vertical camera follow responsiveness during climbs and dives." },
      { key: "lookAheadVelFactor", label: "Velocity Look-Ahead", min: 0.0, max: 0.8, step: 0.02, unit: "s", desc: "Horizontal lead time ahead of aircraft velocity." },
      { key: "lookAheadDirOffset", label: "Nose Facing Offset", min: 0, max: 280, step: 10, unit: "m", desc: "Static horizontal camera offset in the direction the aircraft faces." }
    ]
  }
];

// Canonical Section 9 Render Pixel Heights at 1.0x Camera Zoom
export const RENDER_HEIGHTS = {
  infantry: 22,
  civilian: 22,
  civilianFlare: 26.4,
  paratrooper: 62,
  paraCollapse: 26,
  heliFly: 74,
  heliTurn: 70,
  p47Fly: 54,
  p47Turn1: 86,
  p47Turn2: 108,
  p47Turn3: 114,
  b52: 90,
  mbt: 46,
  howitzer: 68,
  apc: 50,
  aaTruck: 58,
  ambulance: 52,
  supplyTruck: 50,
  bunker: 96,
  baseHq: 155,
  v2Silo: 135
};

// Requisition Menu Catalog (Keys 1-6 & 0)
export const REQUISITION_MENU = [
  { key: "1", id: "infantry", name: "Infantry Squad", cost: 50, phase: 2, unlocked: true },
  { key: "2", id: "aa_truck", name: "AA Flak / SAM Truck", cost: 150, phase: 2, unlocked: true },
  { key: "3", id: "mbt", name: "Main Battle Tank", cost: 400, phase: 2, unlocked: true },
  { key: "4", id: "howitzer", name: "Self-Propelled Howitzer", cost: 650, phase: 2, unlocked: true },
  { key: "5", id: "ambulance", name: "Field Ambulance", cost: 120, phase: 2, unlocked: true },
  { key: "6", id: "supply_truck", name: "Supply / Ammo Truck", cost: 200, phase: 2, unlocked: true },
  { key: "0", id: "swap_aircraft", name: "Swap Aircraft (at Base)", cost: 0, phase: 1, unlocked: true }
];

// Phase 2 Economy & Village Sectors
export const BASE_INCOME_PER_SEC = 10;
export const BUNKER_INCOME_PER_SEC = 6;
export const CIVILIAN_KILL_PENALTY = 100;
export const VILLAGE_X_POSITIONS = [-5468, -3038, -910, 910, 3038, 5468];
// 5 allowed civilian spawn zones: 4 inner bunkers (excluding base-adjacent -6683 and +6683) + center of no man's land
export const CIVILIAN_SPAWN_X_POSITIONS = [-4253, -1823, 0, 1823, 4253];
export const CIVILIAN_SPAWN_MAX_ACTIVE_SPOTS = 2;
export const CIVILIAN_SPAWN_PER_SPOT_TOTAL = 10;
export const CIVILIAN_SPAWN_INITIAL_PER_SPOT = 6;
export const CIVILIAN_GAME_HARD_CAP = 60;
export const CIVILIAN_SPAWN_INTERVALS = {
  slow: 600,   // 10s per civilian at 60 Hz
  medium: 300  // 5s per civilian at 60 Hz
};

// Special Weapon Unlock Goals (Z = B-52, X = V2; max 2 per game: 1 civilian rescue + 1 accuracy raid)
export const SPECIAL_WEAPON_CIV_GOAL_BASE = 10;
export const SPECIAL_WEAPON_CIV_GOAL_MULTI_HELI = 20;

// Ground Troop Auto-Production, Crossfire & Damage Degradation
export const AUTO_PRODUCTION_PATTERN = ["mbt", "infantry", "mbt", "aa_truck", "mbt"];
export const AUTO_PRODUCTION_COOLDOWN_TICKS = 30;
export const AUTO_PRODUCTION_GATE_CLEARANCE = 150;
export const AUTO_PRODUCTION_COLUMN_SIZE = 5;
export const AUTO_PRODUCTION_COLUMN_PAUSE_TICKS = 420;
export const AMBULANCE_CROSSFIRE_RATIO = 0.5;
export const GROUND_DAMAGE_MIN_SPEED_FACTOR = 0.45;
export const GROUND_DAMAGE_MAX_COOLDOWN_MULT = 2.0;

export const GROUND_BEHAVIOR_CONFIG = {
  damageDegradationEnabled: true,
  minDamagedSpeedFactor: 0.45,
  maxDamagedCooldownMult: 2,
  damagedAaSlowOnly: true,
  supplyReloadBoost: true,
  ambulanceTargetable: false,
  ambulanceCrossfireRatio: 0.5,
  rearHitMultiplier: 1.75
};

export const DEFAULT_GROUND_BEHAVIOR_CONFIG = Object.freeze({ ...GROUND_BEHAVIOR_CONFIG });

export const GROUND_UNIT_ORDER = [
  "infantry",
  "aa_truck",
  "mbt",
  "howitzer",
  "ambulance",
  "supply_truck"
];

// Phase 2 Ground Unit Configurations
export const UNIT_CONFIG = {
  infantry: {
    key: "1",
    id: "infantry",
    kind: "infantry",
    sprite: "infantry",
    name: "Infantry Squad",
    cost: 50,
    hp: 40,
    maxHp: 40,
    speed: 52,
    range: 210,
    damage: 9,
    fireCooldownTicks: 26,
    projSpeed: 620,
    canCaptureBunker: true
  },
  aa_truck: {
    key: "2",
    id: "aa_truck",
    kind: "aa_flak_truck",
    sprite: "aa_flak_truck",
    name: "AA Flak / SAM Truck",
    cost: 150,
    hp: 140,
    maxHp: 140,
    speed: 78,
    visualRange: 750,
    samRange: 750,
    samDamage: 55,
    samCooldownTicks: 150,
    samMaxFlightTime: 2.6,
    samSpeeds: { slow: 360, medium: 600, fast: 960 },
    groundRange: 210,
    groundDamage: 9,
    groundFireCooldownTicks: 26,
    groundProjSpeed: 620
  },
  mbt: {
    key: "3",
    id: "mbt",
    kind: "main_battle_tank",
    sprite: "main_battle_tank",
    name: "Main Battle Tank",
    cost: 400,
    hp: 650,
    maxHp: 650,
    speed: 48,
    range: 420,
    damage: 65,
    fireCooldownTicks: 54,
    projSpeed: 680,
    heavyArmor: true
  },
  howitzer: {
    key: "4",
    id: "howitzer",
    kind: "self_propelled_howitzer",
    sprite: "self_propelled_howitzer",
    name: "Self-Propelled Howitzer",
    cost: 650,
    hp: 1000,
    maxHp: 1000,
    speed: 32,
    range: 720,
    damage: 135,
    splashRadius: 65,
    fireCooldownTicks: 84,
    projSpeed: 560,
    heavyArmor: true
  },
  ambulance: {
    key: "5",
    id: "ambulance",
    kind: "ambulance",
    sprite: "ambulance",
    name: "Field Ambulance",
    cost: 120,
    hp: 150,
    maxHp: 150,
    speed: 82,
    cabinCapacity: 8
  },
  supply_truck: {
    key: "6",
    id: "supply_truck",
    kind: "supply_truck",
    sprite: "supply_truck",
    name: "Supply / Ammo Truck",
    cost: 200,
    hp: 180,
    maxHp: 180,
    speed: 56,
    auraRadius: 240,
    healRate: 25
  }
};

export const DEFAULT_UNIT_CONFIG = Object.freeze(
  Object.fromEntries(
    Object.entries(UNIT_CONFIG).map(([key, cfg]) => [
      key,
      Object.freeze({
        ...cfg,
        ...(cfg.samSpeeds ? { samSpeeds: Object.freeze({ ...cfg.samSpeeds }) } : {})
      })
    ])
  )
);

// Phase 2 Strategic Call-Ins
export const STRATEGIC_CONFIG = {
  b52_raid: {
    id: "b52_raid",
    cost: 750,
    hp: 900,
    maxHp: 900,
    altitude: 560,
    speed: 340,
    stripWidth: 1500,
    bombCount: 24,
    bombDamage: 185,
    bombSplashRadius: 95
  },
  v2_missile: {
    id: "v2_missile",
    cost: 850,
    hp: 120,
    maxHp: 120,
    speed: 520,
    maxSpeed: 640,
    minSpeed: 360,
    pitchRate: 2.1,
    damage: 650,
    splashRadius: 180,
    maxFuelTicks: 600
  }
};

// Phase 2 Defensive Structures
export const DEFENSE_CONFIG = {
  bunker: {
    maxHp: 1000,
    range: 440,
    maxAirY: 250,
    damage: 14,
    fireCooldownTicks: 24,
    projSpeed: 680
  },
  baseAa: {
    flakRange: 1050,
    flakDamage: 15,
    flakCooldownTicks: 20,
    flakSpeed: 780,
    samRange: 1100,
    samDamage: 100,
    samCooldownTicks: 120,
    samSpeed: 470
  }
};

export const DEFAULT_BUNKER_CONFIG = Object.freeze({ ...DEFENSE_CONFIG.bunker });

export const GROUND_UNIT_TUNING_SCHEMA = {
  infantry: [
    {
      group: "Survivability & Mobility",
      items: [
        { key: "maxHp", label: "Max Health", min: 10, max: 300, step: 5, unit: "HP", desc: "Total squad hit points before elimination." },
        { key: "speed", label: "March Speed", min: 10, max: 180, step: 2, unit: "px/s", desc: "Forward advance speed when no enemy target is in range." },
        { key: "cost", label: "Requisition Cost", min: 10, max: 500, step: 5, unit: "$", desc: "War funds required to deploy an Infantry Squad." },
        { key: "canCaptureBunker", kind: "checkbox", label: "Can Capture Neutral Bunkers", desc: "When enabled, infantry capture neutral/0-HP bunkers on contact." }
      ]
    },
    {
      group: "Rifle Combat & Rate of Fire",
      items: [
        { key: "range", label: "Engagement Range", min: 60, max: 600, step: 10, unit: "m", desc: "Forward standoff distance where infantry halt to fire." },
        { key: "damage", label: "Damage Dealt", min: 1, max: 80, step: 1, unit: "dmg", desc: "Damage inflicted per rifle shot." },
        { key: "fireCooldownTicks", kind: "rate", label: "Rate of Fire", min: 0.3, max: 12, step: 0.1, unit: "shots/s", desc: "Rifle firing cadence (converted internally to 60 Hz cooldown ticks)." },
        { key: "projSpeed", label: "Bullet Speed", min: 200, max: 1400, step: 20, unit: "px/s", desc: "Muzzle velocity of infantry rounds." }
      ]
    }
  ],
  aa_truck: [
    {
      group: "Chassis & Economy",
      items: [
        { key: "maxHp", label: "Max Health", min: 20, max: 600, step: 10, unit: "HP", desc: "Hull durability before destruction." },
        { key: "speed", label: "Drive Speed", min: 10, max: 180, step: 2, unit: "px/s", desc: "Forward driving speed when not engaging ground threats." },
        { key: "cost", label: "Requisition Cost", min: 25, max: 600, step: 10, unit: "$", desc: "War funds required to deploy an AA Flak / SAM Truck." }
      ]
    },
    {
      group: "Anti-Air SAM Launcher",
      items: [
        { key: "visualRange", label: "SAM Visual / Lock Range", min: 200, max: 1400, step: 25, unit: "m", desc: "Slant-range dome within which airborne threats are tracked and engaged." },
        { key: "samDamage", label: "SAM Damage Dealt", min: 10, max: 250, step: 5, unit: "dmg", desc: "Damage dealt on direct unguided SAM air impact." },
        { key: "samCooldownTicks", kind: "rate", label: "SAM Rate of Fire", min: 0.2, max: 6, step: 0.1, unit: "shots/s", desc: "Missile launcher firing cadence against aircraft." },
        { key: "samMaxFlightTime", label: "Max Intercept Flight Time", min: 0.5, max: 6.0, step: 0.1, unit: "s", desc: "Maximum predicted time-to-intercept considered valid before firing." },
        { key: "samSpeeds.slow", label: "Slow SAM Speed Profile", min: 150, max: 600, step: 10, unit: "px/s", desc: "Missile speed used for slow/hovering targets (and damaged AA fallback)." },
        { key: "samSpeeds.medium", label: "Medium SAM Speed Profile", min: 250, max: 900, step: 10, unit: "px/s", desc: "Missile speed used for cruising aircraft." },
        { key: "samSpeeds.fast", label: "Fast SAM Speed Profile", min: 400, max: 1300, step: 20, unit: "px/s", desc: "High-velocity missile profile for fast jets and evading targets." }
      ]
    },
    {
      group: "Ground Defense Light Gun",
      items: [
        { key: "groundRange", label: "Ground Gun Range", min: 60, max: 500, step: 10, unit: "m", desc: "Forward engagement distance for the AA truck's light ground weapon." },
        { key: "groundDamage", label: "Ground Gun Damage", min: 1, max: 60, step: 1, unit: "dmg", desc: "Damage per shot against enemy ground troops and bunkers." },
        { key: "groundFireCooldownTicks", kind: "rate", label: "Ground Gun Rate of Fire", min: 0.3, max: 12, step: 0.1, unit: "shots/s", desc: "Light gun firing cadence against ground targets." },
        { key: "groundProjSpeed", label: "Ground Bullet Speed", min: 200, max: 1400, step: 20, unit: "px/s", desc: "Velocity of light ground defense rounds." }
      ]
    }
  ],
  mbt: [
    {
      group: "Armor & Mobility",
      items: [
        { key: "maxHp", label: "Max Health", min: 100, max: 2000, step: 25, unit: "HP", desc: "Heavy tank armor hit points." },
        { key: "speed", label: "Drive Speed", min: 10, max: 150, step: 2, unit: "px/s", desc: "Forward tank speed when advancing." },
        { key: "heavyArmor", kind: "checkbox", label: "Heavy Armor Plating", desc: "Marks MBT as heavy armor (eligible for rear-hit bonus and unarmored-only filtering)." },
        { key: "cost", label: "Requisition Cost", min: 100, max: 1200, step: 25, unit: "$", desc: "War funds required to deploy a Main Battle Tank." }
      ]
    },
    {
      group: "Main Cannon",
      items: [
        { key: "range", label: "Cannon Range", min: 100, max: 900, step: 10, unit: "m", desc: "Forward engagement distance for the main tank cannon." },
        { key: "damage", label: "Shell Damage Dealt", min: 10, max: 300, step: 5, unit: "dmg", desc: "Direct-hit kinetic damage per tank shell." },
        { key: "fireCooldownTicks", kind: "rate", label: "Rate of Fire", min: 0.2, max: 6, step: 0.1, unit: "shots/s", desc: "Main cannon reload cadence." },
        { key: "projSpeed", label: "Shell Speed", min: 250, max: 1400, step: 20, unit: "px/s", desc: "Velocity of fired tank shells." }
      ]
    }
  ],
  howitzer: [
    {
      group: "Heavy Chassis & Mobility",
      items: [
        { key: "maxHp", label: "Max Health", min: 150, max: 2500, step: 25, unit: "HP", desc: "Self-propelled artillery hull hit points." },
        { key: "speed", label: "Drive Speed", min: 8, max: 120, step: 2, unit: "px/s", desc: "Forward speed while moving into artillery range." },
        { key: "heavyArmor", kind: "checkbox", label: "Heavy Armor Plating", desc: "Marks Howitzer as heavy armor." },
        { key: "cost", label: "Requisition Cost", min: 150, max: 1500, step: 25, unit: "$", desc: "War funds required to deploy a Self-Propelled Howitzer." }
      ]
    },
    {
      group: "Ballistic Artillery & Splash",
      items: [
        { key: "range", label: "Standoff Range", min: 200, max: 1400, step: 20, unit: "m", desc: "Long-range firing distance ahead of frontline armor." },
        { key: "damage", label: "Shell Damage Dealt", min: 20, max: 500, step: 5, unit: "dmg", desc: "Base explosive damage at shell impact." },
        { key: "splashRadius", label: "Splash Radius", min: 0, max: 220, step: 5, unit: "m", desc: "Area-of-effect blast radius around shell detonation." },
        { key: "fireCooldownTicks", kind: "rate", label: "Rate of Fire", min: 0.15, max: 4, step: 0.05, unit: "shots/s", desc: "Artillery loading and firing cadence." },
        { key: "projSpeed", label: "Shell Ballistic Reference", min: 200, max: 1200, step: 20, unit: "px/s", desc: "Reference shell speed parameter stored for howitzer ordnance." }
      ]
    }
  ],
  ambulance: [
    {
      group: "Medevac Chassis & Capacity",
      items: [
        { key: "maxHp", label: "Max Health", min: 30, max: 600, step: 10, unit: "HP", desc: "Hull hit points (absorbs crossfire if fighting near combat units)." },
        { key: "speed", label: "Drive Speed", min: 15, max: 200, step: 2, unit: "px/s", desc: "Bidirectional travel speed toward stranded civilians and back to HQ." },
        { key: "cabinCapacity", label: "Civilian Cabin Capacity", min: 1, max: 12, step: 1, unit: "civs", desc: "Max stranded civilians carried before returning to HQ for payout." },
        { key: "cost", label: "Requisition Cost", min: 25, max: 500, step: 10, unit: "$", desc: "War funds required to deploy a Field Ambulance." }
      ]
    }
  ],
  supply_truck: [
    {
      group: "Logistics Chassis & Support Aura",
      items: [
        { key: "maxHp", label: "Max Health", min: 40, max: 800, step: 10, unit: "HP", desc: "Support truck hull hit points." },
        { key: "speed", label: "Drive Speed", min: 10, max: 160, step: 2, unit: "px/s", desc: "Forward speed while escorting frontline combat vehicles." },
        { key: "auraRadius", label: "Repair & Resupply Aura", min: 60, max: 600, step: 10, unit: "m", desc: "Horizontal radius around the truck where allies are repaired and reloaded." },
        { key: "healRate", label: "Repair Rate", min: 0, max: 150, step: 5, unit: "HP/s", desc: "Health restored per second to each friendly unit inside the aura." },
        { key: "cost", label: "Requisition Cost", min: 50, max: 600, step: 10, unit: "$", desc: "War funds required to deploy a Supply / Ammo Truck." }
      ]
    }
  ]
};

export const GROUND_BEHAVIOR_TUNING_SCHEMA = [
  {
    group: "Damage Degradation & Logistics Rules",
    items: [
      { key: "damageDegradationEnabled", kind: "checkbox", label: "Damage Degrades Speed & Fire Rate", desc: "Damaged ground units slow down and reload more slowly proportionally to missing HP." },
      { key: "minDamagedSpeedFactor", label: "Min Damaged Speed Floor", min: 0.1, max: 1.0, step: 0.05, unit: "×", desc: "Lowest speed multiplier at near-0 HP when degradation is enabled." },
      { key: "maxDamagedCooldownMult", label: "Max Damaged Reload Slowdown", min: 1.0, max: 4.0, step: 0.1, unit: "×", desc: "Longest fire-cooldown multiplier at near-0 HP when degradation is enabled." },
      { key: "damagedAaSlowOnly", kind: "checkbox", label: "Damaged AA Fires Slow SAMs Only", desc: "When damaged below max HP, AA trucks fall back strictly to slow SAM intercepts." },
      { key: "supplyReloadBoost", kind: "checkbox", label: "Supply Aura Boosts Weapon Reload", desc: "Friendly units inside Supply Truck aura reduce fire cooldowns twice as fast." },
      { key: "ambulanceTargetable", kind: "checkbox", label: "Ambulances Directly Targetable", desc: "Allow enemy ground units and weapons to directly target ambulances (normally exempt)." },
      { key: "ambulanceCrossfireRatio", label: "Ambulance Crossfire Ratio", min: 0, max: 1.0, step: 0.05, unit: "×", desc: "Fraction of damage shared with ambulances overlapping a struck target hitbox." },
      { key: "rearHitMultiplier", label: "Armor Rear-Hit Multiplier", min: 1.0, max: 3.0, step: 0.05, unit: "×", desc: "Damage multiplier when non-bullet ordnance strikes armored vehicles from behind." }
    ]
  }
];

export const BUNKER_TUNING_SCHEMA = [
  {
    group: "Defensive Bunker Parameters",
    items: [
      { key: "maxHp", label: "Bunker Max Health", min: 100, max: 3000, step: 50, unit: "HP", desc: "Hit points of a captured bunker before returning to neutral." },
      { key: "range", label: "Bunker Fire Range", min: 100, max: 900, step: 20, unit: "m", desc: "Horizontal/slant engagement radius for captured bunker turrets." },
      { key: "maxAirY", label: "Max Air Target Altitude", min: 50, max: 600, step: 10, unit: "m", desc: "Maximum aircraft height a bunker turret will engage." },
      { key: "damage", label: "Bunker Damage Dealt", min: 2, max: 100, step: 1, unit: "dmg", desc: "Damage per bunker defensive round." },
      { key: "fireCooldownTicks", kind: "rate", label: "Bunker Rate of Fire", min: 0.3, max: 12, step: 0.1, unit: "shots/s", desc: "Bunker turret firing cadence." },
      { key: "projSpeed", label: "Bunker Bullet Speed", min: 200, max: 1400, step: 20, unit: "px/s", desc: "Muzzle velocity of bunker defensive fire." }
    ]
  }
];

// Phase 3 Multiplayer Match Modes & 20 Hz Network Snapshots
export const SNAPSHOT_RATE = 20;
export const SNAPSHOT_INTERVAL_TICKS = Math.round(TICK_RATE / SNAPSHOT_RATE); // 3 ticks (50ms)

export const BOT_AIRCRAFT_MODES = ["auto", "heli", "p47"];

export const MATCH_MODES = {
  "1v1": { id: "1v1", label: "1v1 Duel", teamSize: 1 },
  "2v2": { id: "2v2", label: "2v2 Wingmen", teamSize: 2 },
  "3v3": { id: "3v3", label: "3v3 Total War", teamSize: 3 }
};
