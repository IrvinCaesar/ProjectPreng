import fs from "node:fs";
import path from "node:path";

// Deterministic PRNG (Mulberry32) so generation is 100% reproducible
function createRNG(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];
const DIR_CHARS = ["E", "S", "W", "N"];

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}
function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

// Rotate a grid (array of strings) and startDir 90 deg clockwise `times` (0..3)
function rotateLevel(map, dir, times) {
  let g = map.map(r => r.split(""));
  let d = dir;
  for (let t = 0; t < (times % 4); t++) {
    const rows = g.length;
    const cols = g[0].length;
    const ng = Array.from({ length: cols }, () => Array(rows).fill("#"));
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        ng[x][rows - 1 - y] = g[y][x];
      }
    }
    g = ng;
    d = (d + 1) % 4;
  }
  return { map: g.map(r => r.join("")), dir: d };
}

// Serialize AST program back to indented DSL text
function astToDSL(list, indent = 0) {
  const pad = "  ".repeat(indent);
  const lines = [];
  for (const b of list) {
    if (b.type === "REPEAT") {
      lines.push(`${pad}REPEAT ${b.count}:`);
      lines.push(...astToDSL(b.body, indent + 1));
    } else if (b.type === "REPEAT_UNTIL_GOAL") {
      lines.push(`${pad}REPEAT_UNTIL_GOAL:`);
      lines.push(...astToDSL(b.body, indent + 1));
    } else if (b.type === "IF") {
      lines.push(`${pad}IF ${b.condition}:`);
      lines.push(...astToDSL(b.body, indent + 1));
    } else if (b.type === "IF_ELSE") {
      lines.push(`${pad}IF_ELSE ${b.condition}:`);
      lines.push(...astToDSL(b.body, indent + 1));
      lines.push(`${pad}ELSE:`);
      lines.push(...astToDSL(b.elseBody, indent + 1));
    } else {
      lines.push(`${pad}${b.type}`);
    }
  }
  return lines;
}

function countBlocks(list) {
  let n = 0;
  for (const b of list) {
    n += 1;
    if (b.body) n += countBlocks(b.body);
    if (b.elseBody) n += countBlocks(b.elseBody);
  }
  return n;
}

// Headless VM simulator matching game_coding_visual_ct.html
function simulate(map, startDir, demoMain, demoFunc = [], maxSteps = 900) {
  const grid = map.map(r => r.split(""));
  const rows = grid.length;
  const cols = grid[0].length;
  let start = null, goal = null;
  const gems = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (grid[y][x] === "S") start = { x, y };
      if (grid[y][x] === "G") goal = { x, y };
      if (grid[y][x] === "*") gems.push({ x, y });
    }
  }
  if (!start || !goal) return { ok: false, reason: "Missing S or G" };

  let x = start.x, y = start.y, dir = startDir;
  const collected = new Set();
  const visitedOrder = [{ x, y }];
  let steps = 0;

  const walkable = (tx, ty) => ty >= 0 && ty < rows && tx >= 0 && tx < cols && grid[ty][tx] !== "#";
  const onGem = (tx, ty) => gems.some(g => g.x === tx && g.y === ty) && !collected.has(`${tx},${ty}`);
  const checkWin = () => x === goal.x && y === goal.y && collected.size === gems.length;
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

  const frames = [{ list: demoMain, index: 0, kind: "main" }];
  let guard = 0;
  while (frames.length > 0 && guard < 40000) {
    guard++;
    const top = frames[frames.length - 1];
    if (top.index >= top.list.length) {
      if (top.kind === "repeat" && top.remaining > 1) { top.remaining--; top.index = 0; continue; }
      if (top.kind === "repeat_until" && !checkWin()) { top.index = 0; continue; }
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
      if (frames.length > 40) return { ok: false, reason: "Stack overflow" };
      if (demoFunc.length > 0) frames.push({ list: demoFunc, index: 0, kind: "func" });
      continue;
    }

    steps++;
    if (steps > maxSteps) return { ok: false, reason: "Max steps exceeded" };

    if (blk.type === "MOVE") {
      const nx = x + DX[dir], ny = y + DY[dir];
      if (!walkable(nx, ny)) return { ok: false, reason: `Hit wall (${nx},${ny})` };
      x = nx; y = ny;
      visitedOrder.push({ x, y });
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
        blocks: countBlocks(demoMain) + countBlocks(demoFunc),
        gems: collected.size,
        visitedOrder
      };
    }
  }
  return { ok: false, reason: "Did not reach goal" };
}

// Helper: build a padded grid from carved cells + start/goal/gems
function cellsToGrid(cells, start, goal, gemsSet, minW = 7, minH = 6) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const key of cells) {
    const [x, y] = key.split(",").map(Number);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const innerW = maxX - minX + 1;
  const innerH = maxY - minY + 1;
  const padLeft = 1 + Math.max(0, Math.floor((minW - 2 - innerW) / 2));
  const padTop = 1 + Math.max(0, Math.floor((minH - 2 - innerH) / 2));
  const cols = Math.max(minW, innerW + 2);
  const rows = Math.max(minH, innerH + 2);
  const grid = Array.from({ length: rows }, () => Array(cols).fill("#"));

  for (const key of cells) {
    const [x, y] = key.split(",").map(Number);
    grid[y - minY + padTop][x - minX + padLeft] = ".";
  }
  for (const key of gemsSet) {
    const [x, y] = key.split(",").map(Number);
    grid[y - minY + padTop][x - minX + padLeft] = "*";
  }
  grid[start.y - minY + padTop][start.x - minX + padLeft] = "S";
  grid[goal.y - minY + padTop][goal.x - minX + padLeft] = "G";
  return grid.map(r => r.join(""));
}

// Helper: compress repeated MOVE sequences into REPEAT when >= 3 moves
function compressMoves(actions) {
  const out = [];
  let i = 0;
  while (i < actions.length) {
    if (actions[i].type === "MOVE") {
      let run = 0;
      while (i + run < actions.length && actions[i + run].type === "MOVE") run++;
      if (run >= 3) {
        out.push({ type: "REPEAT", count: run, body: [{ type: "MOVE" }] });
      } else {
        for (let k = 0; k < run; k++) out.push({ type: "MOVE" });
      }
      i += run;
    } else {
      out.push(actions[i]);
      i++;
    }
  }
  return out;
}

// ============================================================================
// WORLD GENERATORS
// ============================================================================

// WORLD 1 (11–100): Algorithmic Sequence (multi-segment paths with gems)
function genSequenceLevel(rng, idx) {
  const progress = (idx - 11) / 89;
  const numSegs = progress < 0.3 ? randInt(rng, 2, 3) : progress < 0.7 ? randInt(rng, 3, 4) : randInt(rng, 4, 5);
  const maxSegLen = progress < 0.4 ? 3 : 4;

  let x = 0, y = 0;
  let dir = randInt(rng, 0, 3);
  const startDir = dir;
  const cells = new Set(["0,0"]);
  const path = [{ x: 0, y: 0 }];
  const actions = [];

  for (let s = 0; s < numSegs; s++) {
    if (s > 0) {
      // Try left or right turn without colliding or creating unwanted adjacency
      const turnChoices = rng() < 0.5 ? [1, 3] : [3, 1];
      let chosenTurn = null;
      for (const dt of turnChoices) {
        const nd = (dir + dt) % 4;
        const nx = x + DX[nd], ny = y + DY[nd];
        if (!cells.has(`${nx},${ny}`)) {
          // Check orthogonal neighbors of (nx,ny) except (x,y)
          let adj = 0;
          for (let d = 0; d < 4; d++) {
            const ax = nx + DX[d], ay = ny + DY[d];
            if ((ax !== x || ay !== y) && cells.has(`${ax},${ay}`)) adj++;
          }
          if (adj === 0) { chosenTurn = dt; break; }
        }
      }
      if (chosenTurn === null) break;
      dir = (dir + chosenTurn) % 4;
      actions.push({ type: chosenTurn === 1 ? "TURN_RIGHT" : "TURN_LEFT" });
    }

    const len = randInt(rng, 2, maxSegLen);
    let moved = 0;
    for (let step = 0; step < len; step++) {
      const nx = x + DX[dir], ny = y + DY[dir];
      if (cells.has(`${nx},${ny}`)) break;
      let adj = 0;
      for (let d = 0; d < 4; d++) {
        const ax = nx + DX[d], ay = ny + DY[d];
        if ((ax !== x || ay !== y) && cells.has(`${ax},${ay}`)) adj++;
      }
      if (adj > 0) break;
      x = nx; y = ny;
      cells.add(`${x},${y}`);
      path.push({ x, y });
      actions.push({ type: "MOVE" });
      moved++;
    }
    if (moved === 0) return null;
  }

  if (path.length < 5) return null;

  // Place 1–3 gems along intermediate tiles
  const gemCount = randInt(rng, 1, Math.min(3, Math.floor((path.length - 2) / 2)));
  const gemIndices = new Set();
  let tries = 0;
  while (gemIndices.size < gemCount && tries < 40) {
    tries++;
    gemIndices.add(randInt(rng, 1, path.length - 2));
  }
  const gemsSet = new Set();
  for (const gi of gemIndices) gemsSet.add(`${path[gi].x},${path[gi].y}`);

  // Insert COLLECT right after the MOVE that lands on a gem
  const fullActions = [];
  let pathPos = 0;
  for (const a of actions) {
    fullActions.push(a);
    if (a.type === "MOVE") {
      pathPos++;
      if (gemIndices.has(pathPos)) fullActions.push({ type: "COLLECT" });
    }
  }

  const demoMain = progress > 0.55 ? compressMoves(fullActions) : fullActions;
  const map = cellsToGrid(cells, path[0], path[path.length - 1], gemsSet, 8, 7);
  if (map.length > 12 || map[0].length > 13) return null;

  const titles = [
    "Jalur Navigasi", "Lintasan Dasar", "Rute Permata", "Langkah Terukur",
    "Belokan Presisi", "Misi Sekuensial", "Koridor Awal", "Peta Pemula"
  ];
  return {
    name: `${pick(rng, titles)} #${idx}`,
    pillar: "Algorithmic Sequence",
    desc: `Susun urutan langkah yang tepat untuk mengambil ${gemsSet.size} permata dan mencapai portal tujuan.`,
    dir: startDir,
    map,
    demoMain,
    demoFunc: []
  };
}

// WORLD 2 (101–200): Pattern Recognition (Repeating Loops / Stairs / Zigzags)
function genLoopLevel(rng, idx) {
  const progress = (idx - 101) / 99;
  const variant = randInt(rng, 0, 2);
  const repeats = progress < 0.35 ? randInt(rng, 3, 4) : progress < 0.75 ? randInt(rng, 4, 5) : randInt(rng, 4, 6);
  const flipLeft = rng() < 0.5;
  const turnA = flipLeft ? "TURN_LEFT" : "TURN_RIGHT";
  const turnB = flipLeft ? "TURN_RIGHT" : "TURN_LEFT";

  let x = 0, y = 0, dir = 0;
  const cells = new Set(["0,0"]);
  const gemsSet = new Set();

  const unitBody = [];
  const stepA = variant === 0 ? 1 : randInt(rng, 1, 2);
  const stepB = variant === 2 ? randInt(rng, 2, 3) : randInt(rng, 1, 2);
  const gemAfterA = variant !== 0 || rng() < 0.55;
  const gemAfterB = variant !== 1 || rng() < 0.7;

  // Build loop body AST
  if (stepA >= 3) unitBody.push({ type: "REPEAT", count: stepA, body: [{ type: "MOVE" }] });
  else for (let i = 0; i < stepA; i++) unitBody.push({ type: "MOVE" });
  if (gemAfterA) unitBody.push({ type: "COLLECT" });
  unitBody.push({ type: turnA });
  if (stepB >= 3) unitBody.push({ type: "REPEAT", count: stepB, body: [{ type: "MOVE" }] });
  else for (let i = 0; i < stepB; i++) unitBody.push({ type: "MOVE" });
  if (gemAfterB) unitBody.push({ type: "COLLECT" });
  unitBody.push({ type: turnB });

  // Trace coordinates for repeats
  const execUnit = (collect) => {
    for (let i = 0; i < stepA; i++) {
      x += DX[dir]; y += DY[dir];
      cells.add(`${x},${y}`);
    }
    if (collect && gemAfterA) gemsSet.add(`${x},${y}`);
    dir = (dir + (flipLeft ? 3 : 1)) % 4;
    for (let i = 0; i < stepB; i++) {
      x += DX[dir]; y += DY[dir];
      cells.add(`${x},${y}`);
    }
    if (collect && gemAfterB) gemsSet.add(`${x},${y}`);
    dir = (dir + (flipLeft ? 1 : 3)) % 4;
  };

  for (let r = 0; r < repeats; r++) execUnit(true);

  const tailMoves = randInt(rng, 1, 2);
  for (let t = 0; t < tailMoves; t++) {
    x += DX[dir]; y += DY[dir];
    cells.add(`${x},${y}`);
  }
  const goal = { x, y };
  gemsSet.delete(`${goal.x},${goal.y}`);
  gemsSet.delete("0,0");
  if (gemsSet.size === 0) return null;

  const rawMap = cellsToGrid(cells, { x: 0, y: 0 }, goal, gemsSet, 8, 7);
  if (rawMap.length > 15 || rawMap[0].length > 15) return null;

  const rot = rotateLevel(rawMap, 0, randInt(rng, 0, 3));
  const demoMain = [
    { type: "REPEAT", count: repeats, body: unitBody },
    ...Array.from({ length: tailMoves }, () => ({ type: "MOVE" }))
  ];

  const titles = [
    "Tangga Pola", "Undakan Loop", "Zig-Zag Berulang", "Irama Permata",
    "Siklus Berpola", "Pola Diagonal", "Seri Perulangan"
  ];
  return {
    name: `${pick(rng, titles)} #${idx}`,
    pillar: "Pattern Recognition (Loop)",
    desc: `Temukan pola gerakan yang berulang ${repeats} kali untuk mengumpulkan ${gemsSet.size} permata lalu melangkah ke portal tujuan!`,
    dir: rot.dir,
    map: rot.map,
    demoMain,
    demoFunc: []
  };
}

// WORLD 3 (201–300): Conditional Spirals (WALL_AHEAD / FRONT_CLEAR + ON_GEM)
function genSpiralLevel(rng, idx) {
  const progress = (idx - 201) / 99;
  const w = randInt(rng, progress < 0.3 ? 7 : 8, progress < 0.6 ? 11 : 14);
  const h = randInt(rng, progress < 0.3 ? 7 : 8, progress < 0.6 ? 11 : 13);
  const cw = rng() < 0.5;
  const withGems = progress > 0.25 || rng() < 0.6;

  // Carve an inward spiral cleanly with 1-tile walls between rings
  const grid = Array.from({ length: h }, () => Array(w).fill("#"));
  const path = [];
  let x = 1, y = 1;
  let dir = cw ? 0 : 1; // E for CW, S for CCW
  const turnDelta = cw ? 1 : 3;

  const inBounds = (cx, cy) => cx >= 1 && cx <= w - 2 && cy >= 1 && cy <= h - 2;
  const canCarve = (cx, cy, prevX, prevY) => {
    if (!inBounds(cx, cy) || grid[cy][cx] !== "#") return false;
    // Must not touch any already-carved cell except (prevX, prevY)
    for (let d = 0; d < 4; d++) {
      const nx = cx + DX[d], ny = cy + DY[d];
      if ((nx !== prevX || ny !== prevY) && grid[ny][nx] !== "#") return false;
    }
    return true;
  };

  grid[y][x] = ".";
  path.push({ x, y });

  let stuck = 0;
  while (stuck < 2) {
    const nx = x + DX[dir], ny = y + DY[dir];
    if (canCarve(nx, ny, x, y)) {
      x = nx; y = ny;
      grid[y][x] = ".";
      path.push({ x, y });
      stuck = 0;
    } else {
      dir = (dir + turnDelta) % 4;
      stuck++;
    }
  }

  if (path.length < 12) return null;

  // Trim 0..3 tiles from end for extra variety
  const trim = randInt(rng, 0, Math.min(3, path.length - 10));
  for (let t = 0; t < trim; t++) {
    const rem = path.pop();
    grid[rem.y][rem.x] = "#";
  }

  const start = path[0];
  const goal = path[path.length - 1];
  grid[start.y][start.x] = "S";
  grid[goal.y][goal.x] = "G";

  let gemCount = 0;
  if (withGems) {
    const desired = randInt(rng, 2, Math.min(7, Math.floor(path.length / 5)));
    const used = new Set();
    let tries = 0;
    while (used.size < desired && tries < 80) {
      tries++;
      const pi = randInt(rng, 2, path.length - 2);
      if (!used.has(pi)) {
        used.add(pi);
        grid[path[pi].y][path[pi].x] = "*";
        gemCount++;
      }
    }
  }

  const startDir = cw ? 0 : 1;
  const rot = rotateLevel(grid.map(r => r.join("")), startDir, randInt(rng, 0, 3));
  const turnBlock = { type: cw ? "TURN_RIGHT" : "TURN_LEFT" };
  const body = [];
  if (gemCount > 0) {
    body.push({ type: "IF", condition: "ON_GEM", body: [{ type: "COLLECT" }] });
  }
  body.push({
    type: "IF_ELSE",
    condition: "WALL_AHEAD",
    body: [turnBlock],
    elseBody: [{ type: "MOVE" }]
  });

  const titles = [
    "Lorong Spiral", "Pusaran Sensor", "Putaran Dinding", "Vortex Logika",
    "Spiral Otomatis", "Labirin Pusar"
  ];
  return {
    name: `${pick(rng, titles)} #${idx}`,
    pillar: "Conditional (If-Else)",
    desc: gemCount > 0
      ? `Susuri lorong spiral sambil mengambil ${gemCount} permata memakai sensor tembok dan sensor permata!`
      : `Gunakan perulangan sampai tujuan dan percabangan 'Jika ada tembok di depan' untuk menaklukkan spiral ini hanya dengan 4 blok!`,
    dir: rot.dir,
    map: rot.map,
    demoMain: [{ type: "REPEAT_UNTIL_GOAL", body }],
    demoFunc: []
  };
}

// WORLD 4 (301–400): Winding Canyon (Nested Logic - alternating L & R turns)
function genCanyonLevel(rng, idx, bigMode = false) {
  const progress = bigMode ? 1 : (idx - 301) / 99;
  const w = bigMode ? randInt(rng, 12, 15) : randInt(rng, progress < 0.4 ? 8 : 9, progress < 0.7 ? 11 : 13);
  const h = bigMode ? randInt(rng, 10, 13) : randInt(rng, progress < 0.4 ? 7 : 8, progress < 0.7 ? 10 : 11);

  const grid = Array.from({ length: h }, () => Array(w).fill("#"));
  let x = randInt(rng, 1, w - 2);
  let y = randInt(rng, 1, h - 2);
  let dir = randInt(rng, 0, 3);
  const startDir = dir;
  grid[y][x] = ".";
  const path = [{ x, y }];

  const inBounds = (cx, cy) => cx >= 1 && cx <= w - 2 && cy >= 1 && cy <= h - 2;
  const canStep = (cx, cy, px, py) => {
    if (!inBounds(cx, cy) || grid[cy][cx] !== "#") return false;
    for (let d = 0; d < 4; d++) {
      const nx = cx + DX[d], ny = cy + DY[d];
      if ((nx !== px || ny !== py) && grid[ny][nx] !== "#") return false;
    }
    return true;
  };

  let leftTurns = 0, rightTurns = 0;
  const targetLen = bigMode ? randInt(rng, 35, 65) : randInt(rng, 14 + Math.floor(progress * 15), 24 + Math.floor(progress * 24));

  while (path.length < targetLen) {
    // Prefer continuing straight for 1-3 tiles, or turning left/right
    const straightOk = canStep(x + DX[dir], y + DY[dir], x, y);
    const rightDir = (dir + 1) % 4;
    const leftDir = (dir + 3) % 4;
    const rightOk = canStep(x + DX[rightDir], y + DY[rightDir], x, y);
    const leftOk = canStep(x + DX[leftDir], y + DY[leftDir], x, y);

    let nextDir = null;
    if (straightOk && rng() < 0.62) {
      nextDir = dir;
    } else {
      const opts = [];
      if (rightOk) opts.push({ d: rightDir, turn: "R" });
      if (leftOk) opts.push({ d: leftDir, turn: "L" });
      if (opts.length > 0) {
        const chosen = pick(rng, opts);
        nextDir = chosen.d;
        if (chosen.turn === "R") rightTurns++;
        else leftTurns++;
      } else if (straightOk) {
        nextDir = dir;
      } else {
        break;
      }
    }
    dir = nextDir;
    x += DX[dir];
    y += DY[dir];
    grid[y][x] = ".";
    path.push({ x, y });
  }

  if (path.length < (bigMode ? 28 : 13) || leftTurns < 1 || rightTurns < 1) return null;

  // Ensure initial facing direction points toward path[1]
  const dx0 = path[1].x - path[0].x;
  const dy0 = path[1].y - path[0].y;
  const realStartDir = DX.findIndex((d, i) => d === dx0 && DY[i] === dy0);

  grid[path[0].y][path[0].x] = "S";
  grid[path[path.length - 1].y][path[path.length - 1].x] = "G";

  const gemTarget = bigMode ? randInt(rng, 6, 10) : randInt(rng, 3, Math.min(7, Math.floor(path.length / 4)));
  const used = new Set();
  let tries = 0;
  while (used.size < gemTarget && tries < 100) {
    tries++;
    const pi = randInt(rng, 1, path.length - 2);
    if (!used.has(pi)) {
      used.add(pi);
      grid[path[pi].y][path[pi].x] = "*";
    }
  }

  const preferRight = rng() < 0.5;
  const demoMain = [
    {
      type: "REPEAT_UNTIL_GOAL",
      body: [
        { type: "IF", condition: "ON_GEM", body: [{ type: "COLLECT" }] },
        {
          type: "IF_ELSE",
          condition: "FRONT_CLEAR",
          body: [{ type: "MOVE" }],
          elseBody: [
            {
              type: "IF_ELSE",
              condition: preferRight ? "RIGHT_CLEAR" : "LEFT_CLEAR",
              body: [{ type: preferRight ? "TURN_RIGHT" : "TURN_LEFT" }],
              elseBody: [{ type: preferRight ? "TURN_LEFT" : "TURN_RIGHT" }]
            }
          ]
        }
      ]
    }
  ];

  const titles = bigMode
    ? ["Ngarai Agung", "Lembah Raksasa", "Lintasan Grandmaster", "Jalur Sensor Ekstrem"]
    : ["Ngarai Sensor", "Lembah Berliku", "Pemburu Permata", "Lorong Adaptif", "Belokan Cerdas"];
  return {
    name: `${pick(rng, titles)} #${idx}`,
    pillar: bigMode ? "Full Computational Thinking" : "Nested Logic (If-Else)",
    desc: `Susuri jalur berliku yang berbelok ke kiri dan kanan sambil mengumpulkan ${used.size} permata memakai percabangan bersarang!`,
    dir: realStartDir,
    map: grid.map(r => r.join("")),
    demoMain,
    demoFunc: []
  };
}

// WORLD 5 (401–500): Function F1 — Repeating Linear Corridor Bays
function genLinearFuncLevel(rng, idx) {
  const progress = (idx - 401) / 99;
  const bays = progress < 0.4 ? randInt(rng, 3, 4) : randInt(rng, 3, 5);
  const depth = randInt(rng, 1, progress < 0.5 ? 2 : 3);
  const gapBefore = randInt(rng, 1, 2);
  const gapAfter = randInt(rng, 1, 2);
  const leftSide = rng() < 0.5;
  const gemMid = depth >= 2 && rng() < 0.5;
  const turnIn = leftSide ? "TURN_LEFT" : "TURN_RIGHT";
  const turnOut = leftSide ? "TURN_LEFT" : "TURN_RIGHT"; // exiting 180-deg reversed bay turns same way to resume East!
  const bayDy = leftSide ? -1 : 1;

  let x = 0, y = 0;
  const cells = new Set(["0,0"]);
  const gemsSet = new Set();

  for (let b = 0; b < bays; b++) {
    for (let i = 0; i < gapBefore; i++) { x++; cells.add(`${x},${y}`); }
    for (let d = 1; d <= depth; d++) {
      cells.add(`${x},${y + bayDy * d}`);
      if (d === depth || (gemMid && d === 1)) gemsSet.add(`${x},${y + bayDy * d}`);
    }
    for (let i = 0; i < gapAfter; i++) { x++; cells.add(`${x},${y}`); }
  }
  const goal = { x, y };
  const rawMap = cellsToGrid(cells, { x: 0, y: 0 }, goal, gemsSet, 9, 7);
  if (rawMap.length > 14 || rawMap[0].length > 16) return null;

  const func = [];
  const pushMoves = (n) => {
    if (n >= 2) func.push({ type: "REPEAT", count: n, body: [{ type: "MOVE" }] });
    else if (n === 1) func.push({ type: "MOVE" });
  };
  pushMoves(gapBefore);
  func.push({ type: turnIn });
  if (gemMid) {
    func.push({ type: "MOVE" });
    func.push({ type: "COLLECT" });
    pushMoves(depth - 1);
    func.push({ type: "COLLECT" });
  } else {
    pushMoves(depth);
    func.push({ type: "COLLECT" });
  }
  func.push({ type: "REPEAT", count: 2, body: [{ type: "TURN_RIGHT" }] });
  pushMoves(depth);
  func.push({ type: turnOut });
  pushMoves(gapAfter);

  const rot = rotateLevel(rawMap, 0, randInt(rng, 0, 3));
  const titles = [
    "Lorong Kembar F1", "Prosedur Harta", "Ruang Identik", "Modul Permata",
    "Dekomposisi Koridor", "Abstraksi Lorong"
  ];
  return {
    name: `${pick(rng, titles)} #${idx}`,
    pillar: "Decomposition & Abstraction",
    desc: `Terdapat ${bays} lorong permata identik! Buat satu prosedur di Fungsi F1 lalu panggil ${bays} kali dari Program Utama.`,
    dir: rot.dir,
    map: rot.map,
    demoMain: [{ type: "REPEAT", count: bays, body: [{ type: "CALL_F1" }] }],
    demoFunc: func
  };
}

// WORLD 6 (501–600): Function F1 — Rotational Symmetry Courtyards
function genCourtyardFuncLevel(rng, idx, doubleGem = false) {
  const pre = randInt(rng, 2, 3);
  const post = randInt(rng, 1, 3);
  const sideLen = pre + post;
  if (sideLen < 3 || sideLen > 6) return null;
  const depth = randInt(rng, 1, doubleGem ? 3 : 2);
  const exitLen = randInt(rng, 1, 2);
  const cw = rng() < 0.5;
  const mouthGem = rng() < 0.45;
  const outwardTurn = cw ? "TURN_LEFT" : "TURN_RIGHT";
  const cornerTurn = cw ? "TURN_RIGHT" : "TURN_LEFT";
  const outDelta = cw ? 3 : 1;
  const cornerDelta = cw ? 1 : 3;

  let x = 0, y = 0, dir = 0;
  const cells = new Set(["0,0"]);
  const gemsSet = new Set();

  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < pre; i++) { x += DX[dir]; y += DY[dir]; cells.add(`${x},${y}`); }
    if (mouthGem) gemsSet.add(`${x},${y}`);
    const outDir = (dir + outDelta) % 4;
    for (let d = 1; d <= depth; d++) {
      const ax = x + DX[outDir] * d, ay = y + DY[outDir] * d;
      cells.add(`${ax},${ay}`);
      if (d === depth || (doubleGem && d === 1)) gemsSet.add(`${ax},${ay}`);
    }
    for (let i = 0; i < post; i++) { x += DX[dir]; y += DY[dir]; cells.add(`${x},${y}`); }
    dir = (dir + cornerDelta) % 4;
  }

  // Exit straight outward from start
  let gx = 0, gy = 0;
  const exitDir = (0 + outDelta) % 4;
  for (let e = 1; e <= exitLen; e++) {
    gx += DX[exitDir];
    gy += DY[exitDir];
    if (cells.has(`${gx},${gy}`)) return null;
    cells.add(`${gx},${gy}`);
  }
  const goal = { x: gx, y: gy };

  const rawMap = cellsToGrid(cells, { x: 0, y: 0 }, goal, gemsSet, 8, 8);
  if (rawMap.length > 16 || rawMap[0].length > 16) return null;

  const func = [];
  const pushMoves = (n) => {
    if (n >= 2) func.push({ type: "REPEAT", count: n, body: [{ type: "MOVE" }] });
    else if (n === 1) func.push({ type: "MOVE" });
  };
  pushMoves(pre);
  if (mouthGem) func.push({ type: "COLLECT" });
  func.push({ type: outwardTurn });
  if (doubleGem && depth >= 2) {
    func.push({ type: "MOVE" });
    func.push({ type: "COLLECT" });
    pushMoves(depth - 1);
    func.push({ type: "COLLECT" });
  } else {
    pushMoves(depth);
    func.push({ type: "COLLECT" });
  }
  func.push({ type: "REPEAT", count: 2, body: [{ type: "TURN_RIGHT" }] });
  pushMoves(depth);
  func.push({ type: outwardTurn });
  pushMoves(post);
  func.push({ type: cornerTurn });

  const demoMain = [
    { type: "REPEAT", count: 4, body: [{ type: "CALL_F1" }] },
    { type: outwardTurn },
    ...(exitLen >= 2 ? [{ type: "REPEAT", count: exitLen, body: [{ type: "MOVE" }] }] : [{ type: "MOVE" }])
  ];

  const rot = rotateLevel(rawMap, 0, randInt(rng, 0, 3));
  const titles = [
    "Halaman Simetri", "Pelataran Empat Sisi", "Kincir Fungsi F1",
    "Alun-Alun Rotasi", "Benteng Simetris", "Paviliun Abstraksi"
  ];
  return {
    name: `${pick(rng, titles)} #${idx}`,
    pillar: "Decomposition & Abstraction",
    desc: `Keempat sisi pelataran memiliki pola ruang permata yang sama persis! Definisikan satu sisi di Fungsi F1 lalu ulangi 4 kali.`,
    dir: rot.dir,
    map: rot.map,
    demoMain,
    demoFunc: func
  };
}

// WORLD 9 (801–900): Double-Sided T-Bay Function F1 & Advanced Patterns
function genDoubleBayFuncLevel(rng, idx) {
  const bays = randInt(rng, 2, 4);
  const depthL = randInt(rng, 1, 2);
  const depthR = randInt(rng, 1, 2);
  const gapBefore = randInt(rng, 1, 2);
  const gapAfter = randInt(rng, 1, 2);

  let x = 0, y = 0;
  const cells = new Set(["0,0"]);
  const gemsSet = new Set();

  for (let b = 0; b < bays; b++) {
    for (let i = 0; i < gapBefore; i++) { x++; cells.add(`${x},${y}`); }
    for (let d = 1; d <= depthL; d++) cells.add(`${x},${y - d}`);
    gemsSet.add(`${x},${y - depthL}`);
    for (let d = 1; d <= depthR; d++) cells.add(`${x},${y + d}`);
    gemsSet.add(`${x},${y + depthR}`);
    for (let i = 0; i < gapAfter; i++) { x++; cells.add(`${x},${y}`); }
  }
  const goal = { x, y };
  const rawMap = cellsToGrid(cells, { x: 0, y: 0 }, goal, gemsSet, 9, 7);
  if (rawMap.length > 15 || rawMap[0].length > 16) return null;

  const func = [];
  const pushMoves = (n) => {
    if (n >= 2) func.push({ type: "REPEAT", count: n, body: [{ type: "MOVE" }] });
    else if (n === 1) func.push({ type: "MOVE" });
  };
  pushMoves(gapBefore);
  func.push({ type: "TURN_LEFT" });
  pushMoves(depthL);
  func.push({ type: "COLLECT" });
  func.push({ type: "REPEAT", count: 2, body: [{ type: "TURN_RIGHT" }] });
  pushMoves(depthL + depthR);
  func.push({ type: "COLLECT" });
  func.push({ type: "REPEAT", count: 2, body: [{ type: "TURN_RIGHT" }] });
  pushMoves(depthR);
  func.push({ type: "TURN_RIGHT" });
  pushMoves(gapAfter);

  const rot = rotateLevel(rawMap, 0, randInt(rng, 0, 3));
  const titles = [
    "Lorong Ganda F1", "Terowongan Sayap", "Modul Kembar",
    "Ekspedisi F1", "Koridor T-Simetris", "Arsitektur Modular"
  ];
  return {
    name: `${pick(rng, titles)} #${idx}`,
    pillar: "Decomposition & Abstraction",
    desc: `Setiap segmen punya ruang permata di sisi kiri dan kanan sekaligus! Rangkum keduanya dalam Fungsi F1 dan panggil ${bays} kali.`,
    dir: rot.dir,
    map: rot.map,
    demoMain: [{ type: "REPEAT", count: bays, body: [{ type: "CALL_F1" }] }],
    demoFunc: func
  };
}

// WORLD 7, 8, 10: Perfect Maze Generator (Right-Hand Rule or Left-Hand Rule)
function genMazeLevel(rng, idx, hand, wRange, hRange, gemRange, titlePool) {
  // Odd dimensions for clean recursive-backtracker maze
  const oddInRange = ([lo, hi]) => {
    const cands = [];
    for (let v = lo; v <= hi; v++) if (v % 2 === 1) cands.push(v);
    return pick(rng, cands);
  };
  const cols = oddInRange(wRange);
  const rows = oddInRange(hRange);

  const grid = Array.from({ length: rows }, () => Array(cols).fill("#"));
  const visited = new Set();

  function carve(cx, cy) {
    visited.add(`${cx},${cy}`);
    grid[cy][cx] = ".";
    const dirs = [0, 1, 2, 3];
    for (let i = dirs.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
    }
    for (const d of dirs) {
      const nx = cx + DX[d] * 2;
      const ny = cy + DY[d] * 2;
      if (nx > 0 && nx < cols - 1 && ny > 0 && ny < rows - 1 && !visited.has(`${nx},${ny}`)) {
        grid[cy + DY[d]][cx + DX[d]] = ".";
        carve(nx, ny);
      }
    }
  }
  carve(1, 1);

  // Pick start and goal among odd cells at a decent distance
  const oddCells = [];
  for (let y = 1; y < rows; y += 2) {
    for (let x = 1; x < cols; x += 2) oddCells.push({ x, y });
  }
  const start = pick(rng, oddCells);
  const farGoals = oddCells.filter(c => Math.abs(c.x - start.x) + Math.abs(c.y - start.y) >= Math.floor((cols + rows) / 2.2));
  if (farGoals.length === 0) return null;
  const goal = pick(rng, farGoals);

  const startDir = randInt(rng, 0, 3);
  grid[start.y][start.x] = "S";
  grid[goal.y][goal.x] = "G";

  // Build wall-follower AST (Right-Hand or Left-Hand Rule)
  const isRight = hand === "RIGHT";
  const probeMain = [
    {
      type: "REPEAT_UNTIL_GOAL",
      body: [
        { type: "IF", condition: "ON_GEM", body: [{ type: "COLLECT" }] },
        {
          type: "IF_ELSE",
          condition: isRight ? "RIGHT_CLEAR" : "LEFT_CLEAR",
          body: [
            { type: isRight ? "TURN_RIGHT" : "TURN_LEFT" },
            { type: "MOVE" }
          ],
          elseBody: [
            {
              type: "IF_ELSE",
              condition: "FRONT_CLEAR",
              body: [{ type: "MOVE" }],
              elseBody: [{ type: isRight ? "TURN_LEFT" : "TURN_RIGHT" }]
            }
          ]
        }
      ]
    }
  ];

  // Run probe with 0 gems to get the exact tiles visited on the way from S to G!
  const probeMap = grid.map(r => r.join(""));
  const probeRes = simulate(probeMap, startDir, probeMain, [], 600);
  if (!probeRes.ok || probeRes.steps < 18) return null;

  // Unique intermediate tiles visited along the wall-follower path
  const uniqueVisited = [];
  const seenTile = new Set([`${start.x},${start.y}`, `${goal.x},${goal.y}`]);
  for (const pt of probeRes.visitedOrder) {
    const k = `${pt.x},${pt.y}`;
    if (!seenTile.has(k)) {
      seenTile.add(k);
      uniqueVisited.push(pt);
    }
  }

  const desiredGems = Math.min(uniqueVisited.length, randInt(rng, gemRange[0], gemRange[1]));
  if (desiredGems < gemRange[0]) return null;

  // Spread gems across the visited path
  const chosenGems = new Set();
  for (let i = 0; i < desiredGems; i++) {
    const bucketStart = Math.floor((i * uniqueVisited.length) / desiredGems);
    const bucketEnd = Math.max(bucketStart, Math.floor(((i + 1) * uniqueVisited.length) / desiredGems) - 1);
    const pt = uniqueVisited[randInt(rng, bucketStart, bucketEnd)];
    chosenGems.add(`${pt.x},${pt.y}`);
    grid[pt.y][pt.x] = "*";
  }

  const finalMap = grid.map(r => r.join(""));
  const ruleText = isRight ? "Right-Hand Rule (telusur dinding kanan)" : "Left-Hand Rule (telusur dinding kiri)";
  return {
    name: `${pick(rng, titlePool)} #${idx}`,
    pillar: "Full Computational Thinking",
    desc: `Taklukkan labirin ${cols}x${rows} dengan ${chosenGems.size} permata menggunakan strategi ${ruleText} hanya dengan 9 blok!`,
    dir: startDir,
    map: finalMap,
    demoMain: probeMain,
    demoFunc: []
  };
}

// ============================================================================
// MAIN: KEEP LEVELS 1–10 FROM EXISTING levels.txt, GENERATE LEVELS 11–1000
// ============================================================================
const existingPath = path.resolve("levels.txt");
const existingText = fs.readFileSync(existingPath, "utf8");

// Keep everything up to the end of Level 10 (in case script is re-run)
const lv11Idx = existingText.indexOf("=== LEVEL 11 ===");
const baseText = (lv11Idx !== -1 ? existingText.slice(0, lv11Idx) : existingText).trimEnd();

// Track existing map signatures to prevent duplicates
const DIR_LOOKUP = { "0": 0, E: 0, "1": 1, S: 1, "2": 2, W: 2, "3": 3, N: 3 };
const seenSignatures = new Set();
for (const block of baseText.split("=== LEVEL ").slice(1)) {
  const m = block.match(/map:\n([\s\S]*?)\ndemo:/);
  const d = block.match(/dir:\s*([A-Z0-9]+)/i);
  if (m) {
    const dirNum = d ? (DIR_LOOKUP[d[1].toUpperCase()] ?? 0) : 0;
    seenSignatures.add(`${dirNum}|${m[1].trim()}`);
  }
}

const rng = createRNG(20261207);
const generatedBlocks = [];

const mazeTitlesRight = [
  "Labirin Kanan", "Benteng Dinding", "Tantangan Labirin", "Lorong Misteri",
  "Kastil Algoritma", "Labirin Master"
];
const mazeTitlesLeft = [
  "Labirin Kiri", "Benteng Cermin", "Labirin Terbalik", "Koridor Bayangan",
  "Kubah Sensor Kiri", "Labirin Adaptif"
];
const grandmasterTitles = [
  "Benteng Grandmaster", "Labirin Legenda", "Istana Komputasi", "Tantangan Puncak",
  "Mahakarya Labirin", "Ujian Master CT"
];

for (let id = 11; id <= 1000; id++) {
  let candidate = null;
  let simRes = null;

  for (let attempt = 0; attempt < 250; attempt++) {
    let raw = null;
    if (id <= 100) {
      raw = genSequenceLevel(rng, id);
    } else if (id <= 200) {
      raw = genLoopLevel(rng, id);
    } else if (id <= 300) {
      raw = genSpiralLevel(rng, id);
    } else if (id <= 400) {
      raw = genCanyonLevel(rng, id, false);
    } else if (id <= 500) {
      raw = genLinearFuncLevel(rng, id);
    } else if (id <= 600) {
      raw = genCourtyardFuncLevel(rng, id, false);
    } else if (id <= 700) {
      const grow = (id - 601) / 99;
      raw = genMazeLevel(rng, id, "RIGHT", grow < 0.5 ? [9, 11] : [11, 13], grow < 0.5 ? [7, 9] : [9, 11], [3, 6], mazeTitlesRight);
    } else if (id <= 800) {
      const grow = (id - 701) / 99;
      raw = genMazeLevel(rng, id, "LEFT", grow < 0.5 ? [9, 11] : [11, 15], grow < 0.5 ? [7, 9] : [9, 11], [4, 7], mazeTitlesLeft);
    } else if (id <= 900) {
      const r = rng();
      if (r < 0.55) raw = genDoubleBayFuncLevel(rng, id);
      else if (r < 0.85) raw = genCourtyardFuncLevel(rng, id, true);
      else raw = genLoopLevel(rng, id - 700); // recycled loop params with unique seed
      if (raw) raw.name = raw.name.replace(/#\d+$/, `#${id}`);
    } else {
      const r = rng();
      if (r < 0.42) raw = genMazeLevel(rng, id, "RIGHT", [13, 17], [11, 13], [6, 11], grandmasterTitles);
      else if (r < 0.84) raw = genMazeLevel(rng, id, "LEFT", [13, 17], [11, 13], [6, 11], grandmasterTitles);
      else raw = genCanyonLevel(rng, id, true);
    }

    if (!raw) continue;
    const sig = `${raw.dir}|${raw.map.join("\n")}`;
    if (seenSignatures.has(sig)) continue;

    const sim = simulate(raw.map, raw.dir, raw.demoMain, raw.demoFunc, 700);
    if (!sim.ok) continue;

    seenSignatures.add(sig);
    candidate = raw;
    simRes = sim;
    break;
  }

  if (!candidate || !simRes) {
    throw new Error(`Failed to generate level ${id}`);
  }

  const lines = [
    `=== LEVEL ${id} ===`,
    `name: ${candidate.name}`,
    `pillar: ${candidate.pillar}`,
    `desc: ${candidate.desc}`,
    `dir: ${DIR_CHARS[candidate.dir]}`,
    `optimalBlocks: ${simRes.blocks}`,
    `optimalSteps: ${simRes.steps}`,
    `map:`,
    ...candidate.map,
    `demo:`,
    ...astToDSL(candidate.demoMain)
  ];
  if (candidate.demoFunc && candidate.demoFunc.length > 0) {
    lines.push(`func:`);
    lines.push(...astToDSL(candidate.demoFunc));
  }
  generatedBlocks.push(lines.join("\n"));
}

const headerUpdated = baseText.replace(
  "CodeBot Quest — Text-Grid Level Pack (Levels 1–10)",
  "CodeBot Quest — Text-Grid Level Pack (Levels 1–1000)"
);

const fullText = headerUpdated + "\n\n" + generatedBlocks.join("\n\n") + "\n";
fs.writeFileSync(existingPath, fullText, "utf8");
console.log(`Successfully wrote 1,000 unique levels to levels.txt (${(fullText.length / 1024).toFixed(1)} KB).`);
