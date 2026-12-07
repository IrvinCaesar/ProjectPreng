import fs from "node:fs";
import path from "node:path";

const DIR_MAP = {
  "0": 0, E: 0, EAST: 0, TIMUR: 0,
  "1": 1, S: 1, SOUTH: 1, SELATAN: 1,
  "2": 2, W: 2, WEST: 2, BARAT: 2,
  "3": 3, N: 3, NORTH: 3, UTARA: 3
};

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
      } else if (text.startsWith("IF ")) {
        const condition = text.replace(/^IF\s+/, "").replace(":", "").trim();
        const body = parseBlockList(indent + 1);
        out.push({ type: "IF", condition, body });
      } else if (["MOVE", "TURN_LEFT", "TURN_RIGHT", "COLLECT", "CALL_F1"].includes(text)) {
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
  let section = null; // "map" | "demo" | "func" | null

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
    for (let y = 0; y < rows; y++) {
      if (grid[y].length !== cols) {
        throw new Error(`Level ${lv.id} row ${y} has length ${grid[y].length}, expected ${cols}.`);
      }
      for (let x = 0; x < cols; x++) {
        if (grid[y][x] === "S") start = { x, y };
        if (grid[y][x] === "G") goal = { x, y };
        if (grid[y][x] === "*") gems.push({ x, y });
      }
    }
    if (!start) throw new Error(`Level ${lv.id} is missing start 'S'.`);
    if (!goal) throw new Error(`Level ${lv.id} is missing goal 'G'.`);

    const demoMain = parseProgramDSL(lv._demoLines);
    const demoFunc = parseProgramDSL(lv._funcLines);
    const demoBlocks = countBlocks(demoMain) + countBlocks(demoFunc);

    levels.push({
      id: lv.id,
      name: lv.name || `Level ${lv.id}`,
      pillar: lv.pillar || "Computational Thinking",
      desc: lv.desc || "Arahkan robot mengumpulkan semua permata dan mencapai portal tujuan.",
      startDir: lv.startDir ?? 0,
      optimalBlocks: lv.optimalBlocks ?? (demoBlocks || 6),
      optimalSteps: lv.optimalSteps ?? 10,
      map: lv.map,
      grid,
      rows,
      cols,
      start,
      goal,
      gems,
      demoSolution: { main: demoMain, func: demoFunc }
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
        _funcLines: []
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

    if (section === "map") {
      if (/^[#.SG*]+$/.test(trimmed)) {
        current.map.push(trimmed);
        continue;
      } else {
        section = null;
      }
    }

    if (section === "demo") {
      if (/^(name|pillar|desc|dir|optimalBlocks|optimalSteps):/i.test(trimmed)) {
        section = null;
      } else {
        current._demoLines.push(rawLine);
        continue;
      }
    }

    if (section === "func") {
      if (/^(name|pillar|desc|dir|optimalBlocks|optimalSteps):/i.test(trimmed)) {
        section = null;
      } else {
        current._funcLines.push(rawLine);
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
  let steps = 0;

  const walkable = (tx, ty) => ty >= 0 && ty < lv.rows && tx >= 0 && tx < lv.cols && lv.grid[ty][tx] !== "#";
  const onGem = (tx, ty) => lv.gems.some(g => g.x === tx && g.y === ty) && !collected.has(`${tx},${ty}`);
  const checkWin = () => x === lv.goal.x && y === lv.goal.y && collected.size === lv.gems.length;
  const evalCond = (c) => {
    const fx = x + DX[dir], fy = y + DY[dir];
    const rd = (dir + 1) % 4, ld = (dir + 3) % 4;
    if (c === "WALL_AHEAD") return !walkable(fx, fy);
    if (c === "FRONT_CLEAR") return walkable(fx, fy);
    if (c === "ON_GEM") return onGem(x, y);
    if (c === "RIGHT_CLEAR") return walkable(x + DX[rd], y + DY[rd]);
    if (c === "LEFT_CLEAR") return walkable(x + DX[ld], y + DY[ld]);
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
    if (blk.type === "IF") {
      if (evalCond(blk.condition) && blk.body.length > 0) frames.push({ list: blk.body, index: 0, kind: "branch" });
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

    steps++;
    if (steps > maxSteps) return { ok: false, reason: `Exceeded maxSteps (${maxSteps}) at (${x},${y}), gems ${collected.size}/${lv.gems.length}` };

    if (blk.type === "MOVE") {
      const nx = x + DX[dir], ny = y + DY[dir];
      if (!walkable(nx, ny)) return { ok: false, reason: `Hit wall at (${nx},${ny}) on step ${steps}` };
      x = nx; y = ny;
    } else if (blk.type === "TURN_LEFT") {
      dir = (dir + 3) % 4;
    } else if (blk.type === "TURN_RIGHT") {
      dir = (dir + 1) % 4;
    } else if (blk.type === "COLLECT") {
      if (onGem(x, y)) collected.add(`${x},${y}`);
    }

    if (checkWin()) {
      return {
        ok: true,
        steps,
        blocks: countBlocks(program.main) + countBlocks(program.func),
        gems: collected.size
      };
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
    if (verbose || hasMismatch) {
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
  console.log(`  All ${levels.length} levels verified OK!`);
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
