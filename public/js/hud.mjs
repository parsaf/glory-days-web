import {
  BASES,
  BURST_MAX_TICKS,
  BURST_RECHARGE_DELAY,
  CEILING_Y,
  MAX_X,
  MIN_X,
  REQUISITION_MENU,
  SPECIAL_WEAPON_CIV_GOAL_BASE,
  SPECIAL_WEAPON_CIV_GOAL_MULTI_HELI,
  STRATEGIC_CONFIG,
  WORLD_WIDTH
} from "../../shared/constants.mjs";

export class TacticalHud {
  constructor() {
    this.elAlliedHq = document.getElementById("allied-hq-bar");
    this.elEnemyHq = document.getElementById("enemy-hq-bar");
    this.elFunds = document.getElementById("funds-label");
    this.elBunkerPips = document.getElementById("bunker-pips");
    this.elModeBadge = document.getElementById("mode-badge");
    this.elAutoProdBadge = document.getElementById("autoprod-badge");
    this.elAudioBadge = document.getElementById("audio-badge");
    this.elPos = document.getElementById("pos-readout");
    this.elNet = document.getElementById("net-status");
    this.elBaseBanner = document.getElementById("base-banner");
    this.elTacticalAlert = document.getElementById("tactical-alert");
    this.elVictoryBanner = document.getElementById("victory-banner");
    this.elVictoryTitle = document.getElementById("victory-title");
    this.elVictoryStats = document.getElementById("victory-stats");
    this.elVictorySub = document.getElementById("victory-sub");
    this.elVictoryRematchBtn = document.getElementById("victory-rematch-btn");
    this.elVictoryLobbyBtn = document.getElementById("victory-lobby-btn");
    this.elQDrawer = document.getElementById("q-drawer");
    this.elQAutoProdStatus = document.getElementById("q-autoprod-status");
    this.elQGrid = document.getElementById("q-grid");

    // Pre-Match Lobby Elements
    this.elLobbyOverlay = document.getElementById("lobby-overlay");
    this.elLobbyRooms = document.getElementById("lobby-rooms");
    this.elLobbyRoomInput = document.getElementById("lobby-room-input");
    this.elLobbyRoomJoin = document.getElementById("lobby-room-join");
    this.elLobbyModeBtns = Array.from(document.querySelectorAll(".mode-btn"));
    this.elLobbyBotsBtn = document.getElementById("lobby-bots-btn");
    this.elLobbyBotCraftBtns = Array.from(document.querySelectorAll(".bot-craft-btn"));
    this.elLobbyBotCraftNote = document.getElementById("lobby-bot-craft-note");
    this.elLobbyAutoProdBtn = document.getElementById("lobby-autoprod-btn");
    this.elLobbyCallsign = document.getElementById("lobby-callsign");
    this.elLobbyPanelAllied = document.getElementById("lobby-panel-allied");
    this.elLobbyPanelEnemy = document.getElementById("lobby-panel-enemy");
    this.elLobbyJoinAllied = document.getElementById("lobby-join-allied");
    this.elLobbyJoinEnemy = document.getElementById("lobby-join-enemy");
    this.elLobbyAlliedRoster = document.getElementById("lobby-allied-roster");
    this.elLobbyEnemyRoster = document.getElementById("lobby-enemy-roster");
    this.elLobbyCraftHeli = document.getElementById("lobby-craft-heli");
    this.elLobbyCraftP47 = document.getElementById("lobby-craft-p47");
    this.elLobbyReadyBtn = document.getElementById("lobby-ready-btn");
    this.elLobbyStartBtn = document.getElementById("lobby-start-btn");

    this.lastRoomsSig = "";
    this.lastRosterSig = "";
    this.lobbyHandlers = null;

    this.elCraftName = document.getElementById("craft-name");
    this.elHpText = document.getElementById("hp-text");
    this.elHpFill = document.getElementById("hp-fill");
    this.elBurstState = document.getElementById("burst-state");
    this.elBurstFill = document.getElementById("burst-fill");
    this.elSecPips = document.getElementById("sec-pips");
    this.elDeckRow4Label = document.getElementById("deck-row4-label");
    this.elCabinPips = document.getElementById("cabin-pips");
    this.elSpecialPanel = document.getElementById("special-weapon-panel");
    this.elSwTitle = document.getElementById("sw-title");
    this.elSwChoiceZ = document.getElementById("sw-choice-z");
    this.elSwChoiceX = document.getElementById("sw-choice-x");
    this.elCabinHudPill = document.getElementById("cabin-hud-pill");
    this.elHudParaCount = document.getElementById("hud-para-count");
    this.elHudCivCount = document.getElementById("hud-civ-count");
    this.elHudCabinCap = document.getElementById("hud-cabin-cap");
    this.elCabin = document.getElementById("cabin-readout");
    this.elTeamBadge = document.getElementById("team-badge");
    this.radar = document.getElementById("radar");
    this.rctx = this.radar.getContext("2d");

    this.toastMsg = "";
    this.toastVariant = "info";
    this.toastUntil = 0;

    this.buildQMenu();
  }

  showToast(msg, variant = "info", durationMs = 2600) {
    this.toastMsg = msg;
    this.toastVariant = variant;
    this.toastUntil = performance.now() + durationMs;
  }

  ingestEvents(events) {
    for (const ev of events) {
      if (ev.type === "civilians_rescued") {
        this.showToast(`CIVILIAN RESCUED +$${ev.payout} (${ev.count})`, "success", 3200);
      } else if (ev.type === "bunker_captured") {
        this.showToast(`${ev.team.toUpperCase()} CAPTURED BUNKER`, ev.team === "allied" ? "success" : "info", 2200);
      } else if (ev.type === "civilian_killed") {
        const msg = ev.cause === "ambulance_destroyed"
          ? `AMBULANCE DESTROYED — CIVILIAN PENALTY -$${ev.penalty}`
          : `CIVILIAN PENALTY -$${ev.penalty}`;
        this.showToast(msg, "", 2600);
      } else if (ev.type === "special_weapon_unlocked") {
        const how = ev.reason === "civilians" ? `${ev.rescued} CIVILIANS RESCUED` : "100% BOMBING RAID";
        this.showToast(`★ SPECIAL WEAPON UNLOCKED (${how}) — PRESS Z (B-52) OR X (V2)`, "success", 4000);
      } else if (ev.type === "b52_raid_called") {
        this.showToast("B-52 CARPET RAID INBOUND", "info", 2600);
      } else if (ev.type === "v2_launched") {
        this.showToast("V2 CRUISE MISSILE LAUNCHED", "info", 2200);
      }
    }
  }

  buildQMenu() {
    this.elQGrid.innerHTML = "";
    this.qCards = {};
    for (const item of REQUISITION_MENU) {
      const card = document.createElement("div");
      card.className = `q-item ${item.unlocked ? "" : "phase2-locked"}`;
      card.innerHTML = `
        <div class="q-key">${item.key}</div>
        <div style="min-width:0;">
          <div style="font-weight:700;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${item.name}</div>
          <div style="color:#94a3b8;font-size:10px;">${item.cost > 0 ? `$${item.cost}` : "Free @ Base Pad"}</div>
        </div>
      `;
      this.elQGrid.appendChild(card);
      this.qCards[item.key] = card;
    }
  }

  setMenuOpen(open) {
    this.elQDrawer.classList.toggle("open", open);
  }

  setNetStatus(text, color) {
    this.elNet.textContent = text;
    this.elNet.style.color = color;
  }

  bindLobbyHandlers(handlers) {
    this.lobbyHandlers = handlers;
    this.elLobbyRoomJoin?.addEventListener("click", () => {
      const val = this.elLobbyRoomInput?.value.trim();
      if (val) handlers.onJoinRoom?.(val);
      this.elLobbyRoomJoin.blur();
    });
    this.elLobbyRoomInput?.addEventListener("keydown", (e) => {
      if (e.code === "Enter") {
        const val = this.elLobbyRoomInput.value.trim();
        if (val) handlers.onJoinRoom?.(val);
        this.elLobbyRoomInput.blur();
      }
    });
    for (const btn of this.elLobbyModeBtns) {
      btn.addEventListener("click", () => {
        handlers.onSelectMode?.(btn.dataset.mode);
        btn.blur();
      });
    }
    this.elLobbyBotsBtn?.addEventListener("click", () => {
      handlers.onToggleBots?.();
      this.elLobbyBotsBtn.blur();
    });
    for (const btn of this.elLobbyBotCraftBtns) {
      btn.addEventListener("click", () => {
        handlers.onSelectBotAircraft?.(btn.dataset.botCraft);
        btn.blur();
      });
    }
    this.elLobbyAutoProdBtn?.addEventListener("click", () => {
      handlers.onToggleAutoProduction?.();
      this.elLobbyAutoProdBtn.blur();
    });
    this.elLobbyCallsign?.addEventListener("change", () => {
      handlers.onCallsignChange?.(this.elLobbyCallsign.value);
    });
    this.elLobbyCallsign?.addEventListener("keydown", (e) => {
      if (e.code === "Enter") {
        handlers.onCallsignChange?.(this.elLobbyCallsign.value);
        this.elLobbyCallsign.blur();
      }
    });
    this.elLobbyJoinAllied?.addEventListener("click", () => {
      handlers.onSelectTeam?.("allied");
      this.elLobbyJoinAllied.blur();
    });
    this.elLobbyJoinEnemy?.addEventListener("click", () => {
      handlers.onSelectTeam?.("enemy");
      this.elLobbyJoinEnemy.blur();
    });
    this.elLobbyCraftHeli?.addEventListener("click", () => {
      handlers.onSelectAircraft?.("heli");
      this.elLobbyCraftHeli.blur();
    });
    this.elLobbyCraftP47?.addEventListener("click", () => {
      handlers.onSelectAircraft?.("p47");
      this.elLobbyCraftP47.blur();
    });
    this.elLobbyReadyBtn?.addEventListener("click", () => {
      handlers.onToggleReady?.();
      this.elLobbyReadyBtn.blur();
    });
    this.elLobbyStartBtn?.addEventListener("click", () => {
      handlers.onStartMatch?.();
      this.elLobbyStartBtn.blur();
    });
    this.elVictoryRematchBtn?.addEventListener("click", () => {
      handlers.onRematch?.();
      this.elVictoryRematchBtn.blur();
    });
    this.elVictoryLobbyBtn?.addEventListener("click", () => {
      handlers.onReturnToLobby?.();
      this.elVictoryLobbyBtn.blur();
    });
  }

  escapeHtml(text) {
    return String(text || "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[ch]));
  }

  updateLobby(state, localPlayerId, roomsList = []) {
    if (!this.elLobbyOverlay) return;
    const isLobby = state.phase === "lobby";
    this.elLobbyOverlay.style.display = isLobby ? "flex" : "none";
    if (!isLobby) {
      if (document.activeElement && this.elLobbyOverlay.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      return;
    }

    const activeRoomId = state.roomId || "ALPHA";
    const rooms = roomsList.length
      ? roomsList
      : [{ id: activeRoomId, phase: state.phase, matchMode: state.matchMode, humanCount: Object.values(state.players).filter((p) => !p.isBot).length }];

    const roomsSig = rooms.map((r) => `${r.id}:${r.humanCount}:${r.phase}:${r.id === activeRoomId}`).join("|");
    if (roomsSig !== this.lastRoomsSig && this.elLobbyRooms) {
      this.lastRoomsSig = roomsSig;
      this.elLobbyRooms.innerHTML = "";
      for (const r of rooms) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `lobby-btn ${r.id === activeRoomId ? "active" : ""}`;
        btn.textContent = `${r.id} (${r.humanCount})`;
        btn.addEventListener("click", () => {
          this.lobbyHandlers?.onJoinRoom?.(r.id);
          btn.blur();
        });
        this.elLobbyRooms.appendChild(btn);
      }
    }

    for (const btn of this.elLobbyModeBtns) {
      btn.classList.toggle("active", btn.dataset.mode === state.matchMode);
    }
    if (this.elLobbyBotsBtn) {
      this.elLobbyBotsBtn.textContent = `AI BOTS: ${state.botsEnabled ? "ON" : "OFF"}`;
      this.elLobbyBotsBtn.classList.toggle("active", Boolean(state.botsEnabled));
    }
    const botMode = state.botAircraft || "auto";
    for (const btn of this.elLobbyBotCraftBtns) {
      btn.classList.toggle("active", Boolean(state.botsEnabled) && btn.dataset.botCraft === botMode);
      btn.disabled = !state.botsEnabled;
    }
    if (this.elLobbyBotCraftNote) {
      if (!state.botsEnabled) {
        this.elLobbyBotCraftNote.textContent = "AI bots disabled";
        this.elLobbyBotCraftNote.style.color = "#64748b";
      } else if (botMode === "p47") {
        this.elLobbyBotCraftNote.textContent = "AI bots start with: P-47 FIGHTER";
        this.elLobbyBotCraftNote.style.color = "#fde047";
      } else if (botMode === "heli") {
        this.elLobbyBotCraftNote.textContent = "AI bots start with: HELICOPTER";
        this.elLobbyBotCraftNote.style.color = "#86efac";
      } else {
        this.elLobbyBotCraftNote.textContent = "AI bots start with: AUTO (MIXED)";
        this.elLobbyBotCraftNote.style.color = "#94a3b8";
      }
    }

    const localP = state.players[localPlayerId];
    const localTeam = localP?.team || "allied";
    if (this.elLobbyAutoProdBtn) {
      const autoOn = Boolean(state.autoProduction?.[localTeam]);
      this.elLobbyAutoProdBtn.textContent = `AUTO PROD: ${autoOn ? "ON" : "OFF"}`;
      this.elLobbyAutoProdBtn.classList.toggle("active", autoOn);
    }
    if (this.elLobbyCallsign && document.activeElement !== this.elLobbyCallsign && localP) {
      this.elLobbyCallsign.value = localP.callsign || "";
    }

    this.elLobbyPanelAllied?.classList.toggle("selected-allied", localP?.team === "allied");
    this.elLobbyPanelEnemy?.classList.toggle("selected-enemy", localP?.team === "enemy");
    this.elLobbyJoinAllied?.classList.toggle("active", localP?.team === "allied");
    this.elLobbyJoinEnemy?.classList.toggle("active", localP?.team === "enemy");
    this.elLobbyCraftHeli?.classList.toggle("selected-craft", localP?.aircraftType === "heli");
    this.elLobbyCraftP47?.classList.toggle("selected-craft", localP?.aircraftType === "p47");

    if (this.elLobbyReadyBtn) {
      const isReady = Boolean(localP?.ready);
      this.elLobbyReadyBtn.textContent = isReady ? "READY ✓" : "READY";
      this.elLobbyReadyBtn.classList.toggle("ready-on", isReady);
    }

    const rosterSig = Object.values(state.players)
      .map((p) => `${p.id}:${p.team}:${p.aircraftType}:${p.callsign}:${p.isBot}:${p.ready}`)
      .join("|");
    if (rosterSig !== this.lastRosterSig) {
      this.lastRosterSig = rosterSig;
      const renderRoster = (team, el) => {
        if (!el) return;
        const members = Object.values(state.players).filter((p) => p.team === team);
        if (!members.length) {
          el.innerHTML = `<div class="roster-slot" style="color:#64748b;">No pilots assigned</div>`;
          return;
        }
        el.innerHTML = members
          .map((p) => {
            const isLocal = p.id === localPlayerId;
            const tag = isLocal ? "YOU" : p.isBot ? "AI BOT" : p.ready ? "READY" : "PILOT";
            const tagColor = isLocal ? "#fde047" : p.isBot ? "#94a3b8" : p.ready ? "#4ade80" : "#cbd5e1";
            const craft = p.aircraftType === "p47" ? "P-47" : "HELI";
            const craftColor = p.aircraftType === "p47" ? "#fde047" : "#86efac";
            return `<div class="roster-slot"><span><strong>${this.escapeHtml(p.callsign || p.id)}</strong> <span style="color:${craftColor};font-weight:700;">(${craft})</span></span><span style="color:${tagColor};font-weight:800;font-size:10px;">${tag}</span></div>`;
          })
          .join("");
      };
      renderRoster("allied", this.elLobbyAlliedRoster);
      renderRoster("enemy", this.elLobbyEnemyRoster);
    }
  }

  update(state, localPlayerId, camX, b52Aiming = null, audioEnabled = true, roomsList = [], camView = null) {
    this.updateLobby(state, localPlayerId, roomsList);
    const p = state.players[localPlayerId];
    this.elAlliedHq.style.width = `${(state.hqs.allied.hp / state.hqs.allied.maxHp) * 100}%`;
    this.elEnemyHq.style.width = `${(state.hqs.enemy.hp / state.hqs.enemy.maxHp) * 100}%`;

    const team = p?.team || "allied";
    const funds = state.teamFunds[team] ?? 0;
    this.elFunds.textContent = `$${Math.floor(funds)}`;
    this.elTeamBadge.textContent = team.toUpperCase();
    this.elTeamBadge.style.color = team === "allied" ? "#60a5fa" : "#f87171";

    if (this.elModeBadge) {
      const modeLabel = (state.matchMode || "1v1").toUpperCase();
      this.elModeBadge.textContent = `${modeLabel} • BOTS ${state.botsEnabled ? "ON" : "OFF"}`;
    }
    const autoOn = Boolean(state.autoProduction?.[team]);
    if (this.elAutoProdBadge) {
      this.elAutoProdBadge.textContent = autoOn ? "AUTO ON" : "AUTO OFF";
      this.elAutoProdBadge.style.color = autoOn ? "#22c55e" : "#94a3b8";
    }
    if (this.elQAutoProdStatus) {
      this.elQAutoProdStatus.textContent = autoOn ? "T: AUTO PROD ON (INF, TANKS & AA)" : "T: AUTO PROD OFF";
      this.elQAutoProdStatus.style.color = autoOn ? "#22c55e" : "#94a3b8";
    }
    if (this.elAudioBadge) {
      this.elAudioBadge.textContent = audioEnabled ? "SFX ON" : "SFX OFF";
      this.elAudioBadge.style.color = audioEnabled ? "#22c55e" : "#94a3b8";
    }

    const sw = state.specialWeapons?.[team] || { available: 0, earnedCount: 0, civilianEarned: false, accuracyEarned: false };
    const heliCount = Object.values(state.players || {}).filter((pl) => pl.team === team && pl.aircraftType === "heli").length;
    const civGoal = heliCount > 1 ? SPECIAL_WEAPON_CIV_GOAL_MULTI_HELI : SPECIAL_WEAPON_CIV_GOAL_BASE;
    const civRescued = state.stats?.[team]?.civiliansRescued || 0;
    if (this.elSpecialPanel) {
      if ((sw.available || 0) > 0 && !state.winner) {
        this.elSpecialPanel.style.display = "flex";
        if (this.elSwTitle) {
          this.elSwTitle.textContent = sw.available > 1
            ? `★ SPECIAL WEAPONS READY (×${sw.available})`
            : "★ SPECIAL WEAPON UNLOCKED";
        }
        this.elSwChoiceZ?.classList.toggle("active", Boolean(b52Aiming?.active));
        this.elSwChoiceX?.classList.toggle("active", Boolean(p?.controllingV2Id));
      } else {
        this.elSpecialPanel.style.display = "none";
      }
    }

    // Bunker ownership pips
    if (this.elBunkerPips.childElementCount !== state.bunkers.length) {
      this.elBunkerPips.innerHTML = state.bunkers
        .map((_, idx) => `<div class="bunker-pip" data-b="${idx}">${idx + 1}</div>`)
        .join("");
    }
    state.bunkers.forEach((b, idx) => {
      const el = this.elBunkerPips.children[idx];
      el.className = `bunker-pip ${b.owner === "allied" ? "allied" : b.owner === "enemy" ? "enemy" : ""}`;
    });

    // Highlight affordable requisitions
    for (const item of REQUISITION_MENU) {
      const card = this.qCards[item.key];
      if (!card) continue;
      if (item.key === "0") {
        card.classList.toggle("active-ready", Boolean(p?.alive && p?.landedAtBase));
      } else {
        const affordable = !state.winner && funds >= item.cost;
        card.classList.toggle("active-ready", affordable);
        card.classList.toggle("phase2-locked", !affordable);
      }
    }

    if (p) {
      this.elPos.textContent = p.alive ? `X:${Math.round(p.x)}m Y:${Math.round(p.y)}m` : `RESPAWN ${(p.respawnTicks / 60).toFixed(1)}s`;
      this.elCraftName.textContent = p.aircraftType === "heli" ? "HELICOPTER" : "P-47 THUNDERBOLT";
      this.elHpText.textContent = `${Math.ceil(p.hp)} / ${p.maxHp} HP`;
      this.elHpFill.style.width = `${(p.hp / p.maxHp) * 100}%`;
      this.elHpFill.style.background = p.hp > p.maxHp * 0.35 ? "#22c55e" : "#ef4444";

      // Burst reservoir status
      const pct = (p.burstReservoir / BURST_MAX_TICKS) * 100;
      this.elBurstFill.style.width = `${pct}%`;
      if (p.burstReservoir > 0) {
        this.elBurstState.textContent = "BURST READY (12/s)";
        this.elBurstState.style.color = "#22c55e";
        this.elBurstFill.style.background = "#22c55e";
      } else if (p.primaryIdleTicks >= BURST_RECHARGE_DELAY) {
        this.elBurstState.textContent = "RECHARGING...";
        this.elBurstState.style.color = "#38bdf8";
        this.elBurstFill.style.background = "#38bdf8";
      } else {
        this.elBurstState.textContent = "SUSTAINED SLOW (1/0.5s)";
        this.elBurstState.style.color = "#f59e0b";
        this.elBurstFill.style.background = "#f59e0b";
      }

      // Secondary ordnance & cabin / raid-accuracy readout
      this.renderPips(this.elSecPips, p.secondaryAmmo, p.maxSecondary, "pip");

      if (p.aircraftType === "heli") {
        const infCount = p.passengers.filter((u) => u === "infantry").length;
        const civCount = p.passengers.filter((u) => u === "civilian").length;
        const infCap = p.cabinCapacity ?? 8;
        const civCap = p.civilianCapacity ?? 8;

        if (this.elCabinHudPill) {
          this.elCabinHudPill.style.display = "flex";
          if (this.elHudParaCount) this.elHudParaCount.textContent = `${infCount}/${infCap} PARATROOPERS`;
          if (this.elHudCivCount) this.elHudCivCount.textContent = `${civCount}/${civCap} CIVILIANS`;
          if (this.elHudCabinCap) this.elHudCabinCap.textContent = "";
        }

        if (this.elDeckRow4Label) {
          this.elDeckRow4Label.innerHTML = `Cabin <span class="kbd">E</span>/<span class="kbd">↓</span>`;
        }
        if (this.elCabinPips) {
          let html = "";
          for (let i = 0; i < infCap; i++) {
            const cls = i < infCount ? "pip troop on" : "pip";
            html += `<div class="${cls}"></div>`;
          }
          html += `<span style="width:6px;display:inline-block;"></span>`;
          for (let i = 0; i < civCap; i++) {
            const cls = i < civCount ? "pip on" : "pip";
            html += `<div class="${cls}"></div>`;
          }
          this.elCabinPips.innerHTML = html;
        }
        const civTag = sw.civilianEarned ? "CIV ★" : `CIV ${Math.min(civRescued, civGoal)}/${civGoal}`;
        this.elCabin.textContent = `ONBOARD: ${infCount}/${infCap} PARA • ${civCount}/${civCap} CIV • ${civTag}`;
      } else {
        if (this.elCabinHudPill) this.elCabinHudPill.style.display = "none";
        const req = p.raidRequiredShots || p.maxSecondary || 12;
        const hits = p.raidHits || 0;
        if (this.elDeckRow4Label) {
          this.elDeckRow4Label.textContent = p.raidFailed ? "Raid Acc. (Missed)" : `Raid Acc. (${hits}/${req})`;
        }
        if (this.elCabinPips) {
          this.renderPips(this.elCabinPips, p.raidFailed ? 0 : hits, req, "pip flare");
        }
        const civTag = sw.civilianEarned ? "CIV ★" : `RESCUED ${Math.min(civRescued, civGoal)}/${civGoal}`;
        this.elCabin.textContent = `P-47 BOMBS • ${civTag}`;
      }

      // Base pad passive indicator (no modal!)
      const showBaseBanner = Boolean(p.alive && p.landedAtBase);
      this.elBaseBanner.style.display = showBaseBanner ? "block" : "none";
      if (showBaseBanner) {
        if (p.aircraftType === "p47") {
          this.elBaseBanner.innerHTML = p.inServiceZone
            ? `RUNWAY SERVICE ZONE — REPAIRING &amp; REARMING • PRESS <span class="kbd">Q</span> → <span class="kbd">0</span> TO SWAP AIRCRAFT`
            : `LANDED ON RUNWAY — TAXI TO FLASHING CENTER PATCH TO REPAIR &amp; REARM • PRESS <span class="kbd">Q</span> → <span class="kbd">0</span> TO SWAP`;
        } else {
          this.elBaseBanner.innerHTML = `LANDED ON HELIPAD — REPAIRING &amp; REARMING • PRESS <span class="kbd">Q</span> → <span class="kbd">0</span> TO SWAP AIRCRAFT • <span class="kbd">E</span> / <span class="kbd">↓</span> LOAD/DROP TROOPS`;
        }
      }
    }

    // Diegetic Tactical Alert Banner (never render behind the lobby overlay)
    if (this.elTacticalAlert) {
      if (state.phase === "lobby") {
        this.elTacticalAlert.style.display = "none";
      } else {
        let alertText = "";
        let alertClass = "";
        const p47Stalling = p?.aircraftType === "p47" && p?.alive && !p?.landedAtBase && !p?.turnTimer && (p?.throttle || 0) < 0.2 && ((p?.vy < -150) || ((p?.liftRatio ?? 1) < 0.72 && p?.y < 140) || (p?.y < 55 && p?.vy < -45));
        if (b52Aiming?.active) {
          alertText = `B-52 TARGETING (X: ${Math.round(b52Aiming.targetX)}m) — ←/→ MOVE • Z/S/ENTER LAUNCH • Q/ESC CANCEL`;
          alertClass = "info";
        } else if (p?.controllingV2Id) {
          alertText = "STEERING V2 CRUISE MISSILE — ←/→ SPEED • ↑/↓ PITCH";
          alertClass = "info";
        } else if (p?.aaWarningTicks > 0) {
          alertText = "INCOMING AA SAM — EVADE!";
          alertClass = "";
        } else if (p47Stalling) {
          alertText = "STALL / DESCENDING — HOLD ←/→ THRUST";
          alertClass = "";
        } else if (this.toastMsg && performance.now() < this.toastUntil) {
          alertText = this.toastMsg;
          alertClass = this.toastVariant;
        }

        if (alertText) {
          this.elTacticalAlert.textContent = alertText;
          this.elTacticalAlert.className = alertClass;
          this.elTacticalAlert.style.display = "block";
        } else {
          this.elTacticalAlert.style.display = "none";
        }
      }
    }

    // Match Victory / Scoreboard & Rematch Overlay
    if (this.elVictoryBanner) {
      if (state.winner) {
        this.elVictoryBanner.style.display = "block";
        this.elVictoryTitle.textContent = `${state.winner.toUpperCase()} VICTORY`;
        this.elVictoryTitle.style.color = state.winner === "allied" ? "#60a5fa" : "#f87171";
        if (this.elVictoryStats) {
          const secs = Math.max(0, Math.floor(state.time || 0));
          const mins = Math.floor(secs / 60);
          const rem = String(secs % 60).padStart(2, "0");
          const alliedBunkers = state.bunkers.filter((b) => b.owner === "allied").length;
          const enemyBunkers = state.bunkers.filter((b) => b.owner === "enemy").length;
          const stA = state.stats?.allied || { unitsBought: 0, civiliansRescued: 0, fundsEarned: 500 };
          const stE = state.stats?.enemy || { unitsBought: 0, civiliansRescued: 0, fundsEarned: 500 };
          this.elVictoryStats.innerHTML = `
            <div><span class="v-stat-label">Duration:</span> <span class="v-stat-val">${mins}:${rem} (${(state.matchMode || "1v1").toUpperCase()})</span></div>
            <div><span class="v-stat-label">Bunkers Held:</span> <span class="v-stat-val">${alliedBunkers} Allied / ${enemyBunkers} Enemy</span></div>
            <div><span class="v-stat-label">Units Deployed:</span> <span class="v-stat-val">${stA.unitsBought} / ${stE.unitsBought}</span></div>
            <div><span class="v-stat-label">Civilians Rescued:</span> <span class="v-stat-val">${stA.civiliansRescued} / ${stE.civiliansRescued}</span></div>
            <div><span class="v-stat-label">Allied Funds Earned:</span> <span class="v-stat-val">$${Math.round(stA.fundsEarned)}</span></div>
            <div><span class="v-stat-label">Enemy Funds Earned:</span> <span class="v-stat-val">$${Math.round(stE.fundsEarned)}</span></div>
          `;
        }
        this.elVictorySub.innerHTML = `${state.winner === "allied" ? "ENEMY" : "ALLIED"} HQ DESTROYED • PRESS <span class="kbd">R</span> FOR REMATCH • <span class="kbd">L</span> LOBBY`;
      } else {
        this.elVictoryBanner.style.display = "none";
      }
    }

    this.drawRadar(state, localPlayerId, camX, b52Aiming, camView);
  }

  renderPips(container, current, max, cls) {
    let html = "";
    for (let i = 0; i < max; i++) {
      html += `<div class="${cls} ${i < current ? "on" : ""}"></div>`;
    }
    container.innerHTML = html;
  }

  drawRadar(state, localPlayerId, camX, b52Aiming = null, camView = null) {
    const rect = this.radar.getBoundingClientRect();
    const w = Math.max(200, Math.floor(rect.width));
    const h = 104;
    if (this.radar.width !== w || this.radar.height !== h) {
      this.radar.width = w;
      this.radar.height = h;
    }
    const ctx = this.rctx;
    ctx.clearRect(0, 0, w, h);

    const toRx = (wx) => ((wx - MIN_X) / WORLD_WIDTH) * w;
    const toRy = (wy) => h - 14 - (wy / CEILING_Y) * (h - 24);

    // Ground & Bases
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(0, h - 14, w, 14);
    ctx.fillStyle = "#94a3b8";
    for (const side of ["allied", "enemy"]) {
      const base = BASES[side];
      const sx1 = toRx(base.stripMinX);
      const sx2 = toRx(base.stripMaxX);
      ctx.fillRect(sx1, h - 15, Math.max(2, sx2 - sx1), 2);
      const px1 = toRx(base.serviceMinX);
      const px2 = toRx(base.serviceMaxX);
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(px1, h - 16, Math.max(3, px2 - px1), 3);
      ctx.fillStyle = "#94a3b8";
    }
    ctx.fillStyle = "#3b82f6";
    ctx.fillRect(toRx(BASES.allied.hqX) - 5, h - 24, 10, 10);
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(toRx(BASES.enemy.hqX) - 5, h - 24, 10, 10);

    // B-52 Aiming Strip Reticle
    if (b52Aiming?.active) {
      const stripHalf = STRATEGIC_CONFIG.b52_raid.stripWidth * 0.5;
      const sx1 = toRx(b52Aiming.targetX - stripHalf);
      const sx2 = toRx(b52Aiming.targetX + stripHalf);
      ctx.fillStyle = "rgba(245, 158, 11, 0.24)";
      ctx.fillRect(sx1, 4, sx2 - sx1, h - 18);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sx1, 4, sx2 - sx1, h - 18);
    }

    // Active B-52 Target Zones & Bomber Blips
    for (const b52 of state.b52s || []) {
      const stripHalf = (b52.stripWidth || 1500) * 0.5;
      const sx1 = toRx(b52.targetX - stripHalf);
      const sx2 = toRx(b52.targetX + stripHalf);
      ctx.fillStyle = b52.team === "allied" ? "rgba(96, 165, 250, 0.14)" : "rgba(248, 113, 113, 0.14)";
      ctx.fillRect(sx1, 8, sx2 - sx1, h - 22);

      const bx = toRx(b52.x);
      const by = toRy(b52.y);
      ctx.fillStyle = b52.team === "allied" ? "#93c5fd" : "#fca5a5";
      ctx.fillRect(bx - 6, by - 2, 12, 4);
    }

    // Bunkers
    for (const b of state.bunkers) {
      ctx.fillStyle = b.owner === "allied" ? "#3b82f6" : b.owner === "enemy" ? "#ef4444" : "#94a3b8";
      ctx.fillRect(toRx(b.x) - 3, h - 19, 6, 6);
    }

    // Civilians (blinking orange distress beacons)
    const blink = Math.floor(state.time * 4) % 2 === 0;
    ctx.fillStyle = blink ? "#fb923c" : "#fdba74";
    for (const c of state.civilians || []) {
      ctx.fillRect(toRx(c.x) - 1.5, h - 21, 3, 4);
    }

    // Practice Targets
    ctx.fillStyle = "#f97316";
    for (const t of state.targets) {
      if (t.hp <= 0) continue;
      ctx.fillRect(toRx(t.x) - 2, h - 17, 4, 3);
    }

    // RTS Ground Units
    for (const u of state.units || []) {
      if (u.hp <= 0) continue;
      ctx.fillStyle = u.kind === "ambulance" ? "#fef08a" : u.team === "allied" ? "#60a5fa" : "#f87171";
      const size = u.kind === "infantry" ? 2.5 : 4;
      ctx.fillRect(toRx(u.x) - size * 0.5, h - 17, size, 3);
    }

    // Paratroopers
    ctx.fillStyle = "#4ade80";
    for (const p of state.paratroopers) {
      ctx.fillRect(toRx(p.x) - 1.5, toRy(p.y) - 1.5, 3, 3);
    }

    // Projectiles (highlights straight 1/3-map missiles & SAMs)
    for (const pr of state.projectiles) {
      if (pr.kind === "heli_missile" || pr.kind === "p47_missile") {
        ctx.fillStyle = pr.fuelBurnedOut ? "#94a3b8" : "#fde047";
        ctx.fillRect(toRx(pr.x) - 2, toRy(pr.y) - 1.5, 4, 3);
      } else if (pr.kind === "sam_missile") {
        ctx.fillStyle = "#f87171";
        ctx.fillRect(toRx(pr.x) - 1.5, toRy(pr.y) - 1.5, 3, 3);
      }
    }

    // Steerable V2 Cruise Missiles
    for (const v2 of state.v2s || []) {
      ctx.fillStyle = "#e879f9";
      ctx.beginPath();
      ctx.arc(toRx(v2.x), toRy(v2.y), 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Players
    for (const pl of Object.values(state.players)) {
      if (!pl.alive) continue;
      const rx = toRx(pl.x);
      const ry = toRy(pl.y);
      ctx.fillStyle = pl.id === localPlayerId ? "#fde047" : pl.team === "allied" ? "#60a5fa" : "#f87171";
      ctx.beginPath();
      ctx.arc(rx, ry, pl.id === localPlayerId ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Camera Viewport Indicator
    const camRx = toRx(camX);
    const viewW = ((camView?.widthWorld || 1400) / WORLD_WIDTH) * w;
    ctx.strokeStyle = "rgba(248, 250, 252, 0.45)";
    ctx.lineWidth = 1;
    if (camView && Number.isFinite(camView.minY) && Number.isFinite(camView.maxY)) {
      const topY = Math.max(2, toRy(Math.min(CEILING_Y, camView.maxY)));
      const botY = Math.min(h - 4, toRy(Math.max(0, camView.minY)));
      ctx.strokeRect(camRx - viewW * 0.5, topY, viewW, Math.max(8, botY - topY));
    } else {
      ctx.strokeRect(camRx - viewW * 0.5, 4, viewW, h - 8);
    }
  }
}
