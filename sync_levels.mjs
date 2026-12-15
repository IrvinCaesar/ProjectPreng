import fs from "node:fs";
import path from "node:path";

const DIR_MAP = {
  "0": 0, E: 0, EAST: 0, TIMUR: 0,
  "1": 1, S: 1, SOUTH: 1, SELATAN: 1,
  "2": 2, W: 2, WEST: 2, BARAT: 2,
  "3": 3, N: 3, NORTH: 3, UTARA: 3
};

const SIMPLE_ACTIONS = [
  "MOVE", "MOVE_BACK", "JUMP", "WAIT",
  "TURN_LEFT", "TURN_RIGHT", "TURN_AROUND",
  "COLLECT", "INTERACT",
  "CALL_F1", "CALL_F2"
];

export function parseProgramDSL(lines) {
  let idx = 0;
  function parseBlockList(minIndent) {
    const out = [];
    while (idx < lines.length) {
      const raw = lines[idx];
      if (!raw.trim() || raw.trim().startsWith("//")) {
        idx++;
        continue;
      }
      const indent = raw.match(/^ */)[0].length;
      if (indent < minIndent) break;

      const text = raw.trim();
      if (text === "ELSE:") break;

      idx++;
      if (text.startsWith("REPEAT_UNTIL_GOAL")) {
        const body = parseBlockList(indent + 1);
        out.push({ type: "REPEAT_UNTIL_GOAL", body });
      } else if (text.startsWith("REPEAT ")) {
        const count = parseInt(text.replace(/^REPEAT\s+/, "").replace(":", "").trim(), 10) || 1;
        const body = parseBlockList(indent + 1);
        out.push({ type: "REPEAT", count, body });
      } else if (text.startsWith("WHILE ")) {
        const condition = text.replace(/^WHILE\s+/, "").replace(":", "").trim();
        const body = parseBlockList(indent + 1);
        out.push({ type: "WHILE", condition, body });
      } else if (text.startsWith("IF_ELSE ")) {
        const condition = text.replace(/^IF_ELSE\s+/, "").replace(":", "").trim();
        const body = parseBlockList(indent + 1);
        let elseBody = [];
        if (idx < lines.length) {
          const nextRaw = lines[idx];
          const nextIndent = nextRaw.match(/^ */)[0].length;
          if (nextIndent === indent && nextRaw.trim() === "ELSE:") {
            idx++;
            elseBody = parseBlockList(indent + 1);
          }
        }
        out.push({ type: "IF_ELSE", condition, body, elseBody });
      } else if (text.startsWith("IF_NOT ")) {
        const condition = text.replace(/^IF_NOT\s+/, "").replace(":", "").trim();
        const body = parseBlockList(indent + 1);
        out.push({ type: "IF_NOT", condition, body });
      } else if (text.startsWith("IF ")) {
        const condition = text.replace(/^IF\s+/, "").replace(":", "").trim();
        const body = parseBlockList(indent + 1);
        out.push({ type: "IF", condition, body });
      } else if (SIMPLE_ACTIONS.includes(text)) {
        out.push({ type: text });
      } else {
        throw new Error(`Unknown DSL instruction: "${text}"`);
      }
    }
    return out;
  }
  return parseBlockList(0);
}

export function countBlocks(list) {
  let n = 0;
  for (const b of list) {
    n += 1;
    if (b.body) n += countBlocks(b.body);
    if (b.elseBody) n += countBlocks(b.elseBody);
  }
  return n;
}

export function parseLevelsText(rawText) {
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  const levels = [];
  let current = null;
  let section = null; // "map" | "demo" | "func" | "func2" | null

  const finalize = (lv) => {
    if (!lv) return;
    if (!lv.map || lv.map.length === 0) {
      throw new Error(`Level ${lv.id} is missing a map: section.`);
    }
    const grid = lv.map.map(r => r.split(""));
    const rows = grid.length;
    const cols = grid[0].length;
    let start = null;
    let goal = null;
    const gems = [];
    const keys = [];
    const batteries = [];
    const chargers = [];
    const teleporters = { "1": [], "2": [] };
    for (let y = 0; y < rows; y++) {
      if (grid[y].length !== cols) {
        throw new Error(`Level ${lv.id} row ${y} has length ${grid[y].length}, expected ${cols}.`);
      }
      for (let x = 0; x < cols; x++) {
        const ch = grid[y][x];
        if (ch === "S") start = { x, y };
        if (ch === "G") goal = { x, y };
        if (ch === "*") gems.push({ x, y });
        if (ch === "K") keys.push({ x, y });
        if (ch === "E") batteries.push({ x, y });
        if (ch === "C") chargers.push({ x, y });
        if (ch === "1" || ch === "2") teleporters[ch].push({ x, y });
      }
    }
    if (!start) throw new Error(`Level ${lv.id} is missing start 'S'.`);
    if (!goal) throw new Error(`Level ${lv.id} is missing goal 'G'.`);
    if (teleporters["1"].length !== 0 && teleporters["1"].length !== 2) {
      throw new Error(`Level ${lv.id}: Teleporter '1' must appear in a pair (found ${teleporters["1"].length}).`);
    }
    if (teleporters["2"].length !== 0 && teleporters["2"].length !== 2) {
      throw new Error(`Level ${lv.id}: Teleporter '2' must appear in a pair (found ${teleporters["2"].length}).`);
    }

    const demoMain = parseProgramDSL(lv._demoLines);
    const demoFunc = parseProgramDSL(lv._funcLines);
    const demoFunc2 = parseProgramDSL(lv._func2Lines);
    const demoBlocks = countBlocks(demoMain) + countBlocks(demoFunc) + countBlocks(demoFunc2);
    const maxEnergy = lv.energy ?? ((batteries.length > 0 || chargers.length > 0) ? 6 : 0);

    levels.push({
      id: lv.id,
      name: lv.name || `Level ${lv.id}`,
      pillar: lv.pillar || "Computational Thinking",
      desc: lv.desc || "Arahkan robot mengumpulkan semua permata dan mencapai portal tujuan.",
      startDir: lv.startDir ?? 0,
      optimalBlocks: lv.optimalBlocks ?? (demoBlocks || 6),
      optimalSteps: lv.optimalSteps ?? 10,
      maxEnergy,
      map: lv.map,
      grid,
      rows,
      cols,
      start,
      goal,
      gems,
      keys,
      batteries,
      chargers,
      teleporters,
      demoSolution: { main: demoMain, func: demoFunc, func2: demoFunc2 }
    });
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const headerMatch = trimmed.match(/^===\s*LEVEL\s+(\d+)\s*===$/i);
    if (headerMatch) {
      finalize(current);
      current = {
        id: parseInt(headerMatch[1], 10),
        map: [],
        _demoLines: [],
        _funcLines: [],
        _func2Lines: []
      };
      section = null;
      continue;
    }

    if (!current) continue;
    if (!trimmed) {
      if (section === "map" && current.map.length > 0) section = null;
      continue;
    }
    if (trimmed.startsWith("//") && section !== "map") continue;

    if (trimmed === "map:") { section = "map"; continue; }
    if (trimmed === "demo:") { section = "demo"; continue; }
    if (trimmed === "func:") { section = "func"; continue; }
    if (trimmed === "func2:") { section = "func2"; continue; }

    if (section === "map") {
      if (/^[#.SG*12^KDB=IL>v<AEC]+$/.test(trimmed)) {
        current.map.push(trimmed);
        continue;
      } else {
        section = null;
      }
    }

    if (section === "demo" || section === "func" || section === "func2") {
      if (/^(name|pillar|desc|dir|optimalBlocks|optimalSteps|energy):/i.test(trimmed)) {
        section = null;
      } else {
        if (section === "demo") current._demoLines.push(rawLine);
        else if (section === "func") current._funcLines.push(rawLine);
        else current._func2Lines.push(rawLine);
        continue;
      }
    }

    const kv = trimmed.match(/^([a-zA-Z]+)\s*:\s*(.*)$/);
    if (kv) {
      const key = kv[1].toLowerCase();
      const val = kv[2].trim();
      if (key === "name") current.name = val;
      else if (key === "pillar") current.pillar = val;
      else if (key === "desc") current.desc = val;
      else if (key === "dir") {
        const d = DIR_MAP[val.toUpperCase()];
        if (d === undefined) throw new Error(`Level ${current.id}: invalid dir "${val}"`);
        current.startDir = d;
      }
      else if (key === "optimalblocks") current.optimalBlocks = parseInt(val, 10);
      else if (key === "optimalsteps") current.optimalSteps = parseInt(val, 10);
      else if (key === "energy") current.energy = parseInt(val, 10);
    }
  }

  finalize(current);
  return levels;
}

// Headless VM simulator matching game_coding_visual_ct.html
function simulateLevel(lv, maxSteps = 1200) {
  const DX = [1, 0, -1, 0];
  const DY = [0, 1, 0, -1];
  const program = lv.demoSolution;
  if (!program.main.length) return { ok: false, reason: "No demoSolution main blocks" };

  let x = lv.start.x;
  let y = lv.start.y;
  let dir = lv.startDir;
  const collected = new Set();
  const collectedKeys = new Set();
  const collectedBatteries = new Set();
  const unlockedDoors = new Set();
  let keyCount = 0;
  let switchOn = false;
  let steps = 0;
  const maxEnergy = lv.maxEnergy || 0;
  let energy = maxEnergy;
  const CONVEYOR_DIR = { ">": 0, v: 1, "<": 2, A: 3 };

  const inBounds = (tx, ty) => ty >= 0 && ty < lv.rows && tx >= 0 && tx < lv.cols;
  const tileAt = (tx, ty) => (inBounds(tx, ty) ? lv.grid[ty][tx] : "#");
  const isBlocking = (tx, ty) => {
    if (!inBounds(tx, ty)) return true;
    const ch = lv.grid[ty][tx];
    if (ch === "#") return true;
    if (ch === "D" && !unlockedDoors.has(`${tx},${ty}`)) return true;
    if (ch === "=" && !switchOn) return true;
    return false;
  };
  const isHazardAt = (tx, ty, stepCount = steps) => {
    const ch = tileAt(tx, ty);
    return ch === "^" || (ch === "L" && stepCount % 2 === 0);
  };
  const isSafeWalkable = (tx, ty, stepCount = steps) => !isBlocking(tx, ty) && !isHazardAt(tx, ty, stepCount);
  const onGem = (tx, ty) => lv.gems.some(g => g.x === tx && g.y === ty) && !collected.has(`${tx},${ty}`);
  const onKey = (tx, ty) => lv.keys.some(k => k.x === tx && k.y === ty) && !collectedKeys.has(`${tx},${ty}`);
  const onBattery = (tx, ty) => (lv.batteries || []).some(b => b.x === tx && b.y === ty) && !collectedBatteries.has(`${tx},${ty}`);
  const checkWin = () => x === lv.goal.x && y === lv.goal.y && collected.size === lv.gems.length;

  const applyTileEffects = (moveDir, preStep) => {
    let effectGuard = 0;
    while (effectGuard < 30) {
      effectGuard++;
      const cur = tileAt(x, y);
      if (cur === "I") {
        const nx = x + DX[moveDir], ny = y + DY[moveDir];
        if (isBlocking(nx, ny)) break;
        x = nx; y = ny;
        if (isHazardAt(x, y, preStep)) return { ok: false, reason: `Slid into hazard at (${x},${y})` };
        continue;
      }
      if (CONVEYOR_DIR[cur] !== undefined) {
        const cDir = CONVEYOR_DIR[cur];
        const nx = x + DX[cDir], ny = y + DY[cDir];
        if (isBlocking(nx, ny)) break;
        x = nx; y = ny;
        moveDir = cDir;
        if (isHazardAt(x, y, preStep)) return { ok: false, reason: `Conveyor pushed into hazard at (${x},${y})` };
        continue;
      }
      if (cur === "C" && maxEnergy > 0) {
        energy = maxEnergy;
      }
      if (cur === "1" || cur === "2") {
        const pair = lv.teleporters[cur];
        if (pair && pair.length === 2) {
          const dest = (pair[0].x === x && pair[0].y === y) ? pair[1] : pair[0];
          x = dest.x; y = dest.y;
        }
      }
      break;
    }
    return { ok: true };
  };

  const evalCond = (c) => {
    const fx = x + DX[dir], fy = y + DY[dir];
    const bx = x - DX[dir], by = y - DY[dir];
    const rd = (dir + 1) % 4, ld = (dir + 3) % 4;
    if (c === "WALL_AHEAD") return isBlocking(fx, fy);
    if (c === "FRONT_CLEAR") return isSafeWalkable(fx, fy, steps);
    if (c === "BACK_CLEAR") return isSafeWalkable(bx, by, steps);
    if (c === "ON_GEM") return onGem(x, y);
    if (c === "ON_KEY") return onKey(x, y);
    if (c === "ON_BATTERY") return onBattery(x, y);
    if (c === "LOW_ENERGY") return maxEnergy > 0 && energy <= 2;
    if (c === "ON_SWITCH") return tileAt(x, y) === "B";
    if (c === "ON_TELEPORTER") return tileAt(x, y) === "1" || tileAt(x, y) === "2";
    if (c === "HAZARD_AHEAD") return isHazardAt(fx, fy, steps);
    if (c === "DOOR_AHEAD") return tileAt(fx, fy) === "D" && !unlockedDoors.has(`${fx},${fy}`);
    if (c === "HAS_KEY") return keyCount > 0;
    if (c === "RIGHT_CLEAR") return isSafeWalkable(x + DX[rd], y + DY[rd], steps);
    if (c === "LEFT_CLEAR") return isSafeWalkable(x + DX[ld], y + DY[ld], steps);
    return false;
  };

  const frames = [{ list: program.main, index: 0, kind: "main" }];
  let guard = 0;

  while (frames.length > 0 && guard < 50000) {
    guard++;
    const top = frames[frames.length - 1];
    if (top.index >= top.list.length) {
      if (top.kind === "repeat" && top.remaining > 1) {
        top.remaining--;
        top.index = 0;
        continue;
      }
      if (top.kind === "repeat_until" && !checkWin()) {
        top.index = 0;
        continue;
      }
      if (top.kind === "while" && evalCond(top.condition) && !checkWin()) {
        top.index = 0;
        continue;
      }
      frames.pop();
      continue;
    }

    const blk = top.list[top.index++];
    if (blk.type === "REPEAT") {
      if (blk.body.length > 0 && blk.count > 0) frames.push({ list: blk.body, index: 0, kind: "repeat", remaining: blk.count });
      continue;
    }
    if (blk.type === "REPEAT_UNTIL_GOAL") {
      if (blk.body.length > 0 && !checkWin()) frames.push({ list: blk.body, index: 0, kind: "repeat_until" });
      continue;
    }
    if (blk.type === "WHILE") {
      if (blk.body.length > 0 && evalCond(blk.condition) && !checkWin()) {
        frames.push({ list: blk.body, index: 0, kind: "while", condition: blk.condition });
      }
      continue;
    }
    if (blk.type === "IF") {
      if (evalCond(blk.condition) && blk.body.length > 0) frames.push({ list: blk.body, index: 0, kind: "branch" });
      continue;
    }
    if (blk.type === "IF_NOT") {
      if (!evalCond(blk.condition) && blk.body.length > 0) frames.push({ list: blk.body, index: 0, kind: "branch" });
      continue;
    }
    if (blk.type === "IF_ELSE") {
      const target = evalCond(blk.condition) ? blk.body : blk.elseBody;
      if (target.length > 0) frames.push({ list: target, index: 0, kind: "branch" });
      continue;
    }
    if (blk.type === "CALL_F1") {
      if (frames.length > 40) return { ok: false, reason: "Stack overflow in F1" };
      if (program.func.length > 0) frames.push({ list: program.func, index: 0, kind: "func" });
      continue;
    }
    if (blk.type === "CALL_F2") {
      if (frames.length > 40) return { ok: false, reason: "Stack overflow in F2" };
      if (program.func2 && program.func2.length > 0) frames.push({ list: program.func2, index: 0, kind: "func" });
      continue;
    }

    const preStep = steps;
    steps++;
    if (maxEnergy > 0) energy--;
    if (steps > maxSteps) return { ok: false, reason: `Exceeded maxSteps (${maxSteps}) at (${x},${y}), gems ${collected.size}/${lv.gems.length}` };

    if (blk.type === "MOVE") {
      const nx = x + DX[dir], ny = y + DY[dir];
      if (isBlocking(nx, ny)) return { ok: false, reason: `Hit obstacle at (${nx},${ny}) on step ${steps}` };
      if (isHazardAt(nx, ny, preStep)) return { ok: false, reason: `Hit hazard at (${nx},${ny}) on step ${steps}` };
      x = nx; y = ny;
      const eff = applyTileEffects(dir, preStep);
      if (!eff.ok) return eff;
    } else if (blk.type === "MOVE_BACK") {
      const bdir = (dir + 2) % 4;
      const nx = x + DX[bdir], ny = y + DY[bdir];
      if (isBlocking(nx, ny)) return { ok: false, reason: `Hit obstacle backing into (${nx},${ny}) on step ${steps}` };
      if (isHazardAt(nx, ny, preStep)) return { ok: false, reason: `Hit hazard backing into (${nx},${ny}) on step ${steps}` };
      x = nx; y = ny;
      const eff = applyTileEffects(bdir, preStep);
      if (!eff.ok) return eff;
    } else if (blk.type === "JUMP") {
      const mx = x + DX[dir], my = y + DY[dir];
      const lx = x + DX[dir] * 2, ly = y + DY[dir] * 2;
      if (isBlocking(mx, my)) return { ok: false, reason: `Cannot jump through solid obstacle at (${mx},${my})` };
      if (isBlocking(lx, ly)) return { ok: false, reason: `Jump landing blocked at (${lx},${ly})` };
      if (isHazardAt(lx, ly, preStep)) return { ok: false, reason: `Jumped onto hazard at (${lx},${ly})` };
      x = lx; y = ly;
      const eff = applyTileEffects(dir, preStep);
      if (!eff.ok) return eff;
    } else if (blk.type === "WAIT") {
      if (tileAt(x, y) === "C" && maxEnergy > 0) energy = maxEnergy;
    } else if (blk.type === "TURN_LEFT") {
      dir = (dir + 3) % 4;
    } else if (blk.type === "TURN_RIGHT") {
      dir = (dir + 1) % 4;
    } else if (blk.type === "TURN_AROUND") {
      dir = (dir + 2) % 4;
    } else if (blk.type === "COLLECT") {
      if (onGem(x, y)) collected.add(`${x},${y}`);
      else if (onKey(x, y)) { collectedKeys.add(`${x},${y}`); keyCount++; }
      else if (onBattery(x, y)) { collectedBatteries.add(`${x},${y}`); if (maxEnergy > 0) energy = Math.min(maxEnergy, energy + 5); }
    } else if (blk.type === "INTERACT") {
      const fx = x + DX[dir], fy = y + DY[dir];
      if (tileAt(x, y) === "B") {
        switchOn = !switchOn;
      } else if (tileAt(x, y) === "C" && maxEnergy > 0) {
        energy = maxEnergy;
      } else if (tileAt(fx, fy) === "D" && !unlockedDoors.has(`${fx},${fy}`) && keyCount > 0) {
        keyCount--;
        unlockedDoors.add(`${fx},${fy}`);
      }
    }

    if (checkWin()) {
      return {
        ok: true,
        steps,
        blocks: countBlocks(program.main) + countBlocks(program.func) + countBlocks(program.func2 || []),
        gems: collected.size
      };
    }

    if (maxEnergy > 0 && energy <= 0) {
      return { ok: false, reason: `Battery depleted at (${x},${y}) on step ${steps}` };
    }
  }

  return {
    ok: false,
    reason: `Ended at (${x},${y}), goal (${lv.goal.x},${lv.goal.y}), gems ${collected.size}/${lv.gems.length}`
  };
}

// Run when invoked directly
const txtPath = path.resolve("levels.txt");
const jsPath = path.resolve("levels.js");

const rawText = fs.readFileSync(txtPath, "utf8");
const levels = parseLevelsText(rawText);

let allPassed = true;
let mismatchCount = 0;
let maxStepsSeen = 0;
const uniqueMaps = new Set();
const verbose = levels.length <= 30;
console.log(`Parsed ${levels.length} levels from levels.txt:\n`);

for (const lv of levels) {
  uniqueMaps.add(`${lv.startDir}|${lv.map.join("\n")}`);
  const res = simulateLevel(lv);
  if (!res.ok) {
    console.error(`  [FAIL] Level ${lv.id} (${lv.name}): ${res.reason}`);
    allPassed = false;
  } else {
    if (res.steps > maxStepsSeen) maxStepsSeen = res.steps;
    const hasMismatch = res.blocks !== lv.optimalBlocks || res.steps !== lv.optimalSteps;
    if (hasMismatch) mismatchCount++;
    if (verbose || hasMismatch || lv.id > 1000) {
      const mismatch =
        (res.blocks !== lv.optimalBlocks ? ` [blocks mismatch: file=${lv.optimalBlocks}, actual=${res.blocks}]` : "") +
        (res.steps !== lv.optimalSteps ? ` [steps mismatch: file=${lv.optimalSteps}, actual=${res.steps}]` : "");
      console.log(
        `  [OK]   Level ${String(lv.id).padStart(4, " ")} | ${lv.cols}x${lv.rows} | gems=${res.gems} | blocks=${res.blocks} | steps=${res.steps} | ${lv.name}${mismatch}`
      );
    }
  }
}

if (!verbose && allPassed) {
  console.log(`\n  All ${levels.length} levels verified OK!`);
  console.log(`  Unique layouts: ${uniqueMaps.size} / ${levels.length}`);
  console.log(`  Mismatches: ${mismatchCount}`);
  console.log(`  Max optimal steps: ${maxStepsSeen}`);
}

if (!allPassed) {
  process.exit(1);
}

// Write levels.js so opening game_coding_visual_ct.html via file:// works without CORS issues
const escaped = JSON.stringify(rawText);
const jsContent = `// Auto-generated from levels.txt by sync_levels.mjs — do not edit manually.\nwindow.CODEBOT_LEVELS_TXT = ${escaped};\n`;
fs.writeFileSync(jsPath, jsContent, "utf8");
console.log(`\nGenerated levels.js (${(jsContent.length / 1024).toFixed(1)} KB) successfully.`);
