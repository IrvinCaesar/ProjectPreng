# CodeBot Quest

**CodeBot Quest** is a browser-based visual programming and **Computational Thinking (CT)** puzzle game with **1,026 verified levels** across 11 worlds. Players assemble visual logic blocks—or write code directly in a two-way text DSL—to guide CodeBot through obstacle courses, collect gems, manage energy, and reach the goal portal with optimal block and step efficiency.

Built as a zero-dependency static web application (`HTML` / `CSS` / `JS` + `Canvas 2D` + `Web Audio API`), it runs straight out of the box in any modern browser.

---

## Features

### Programming & Debugging Workbench
- **Drag-and-Drop Visual Block Editor** with `MAIN()`, `FUNC F1()`, and `FUNC F2()` subroutine bays, nested control-flow containers, click-to-insert, block duplication, and `Ctrl+Z` / `Ctrl+Y` Undo/Redo.
- **Hybrid Two-Way Text DSL Editor**: write algorithms in plain text (`main:`, `func:`, `func2:`) and compile directly back into visual blocks (and vice versa).
- **Multi-Language Code Transpiler & AST View**: live translation of your visual blocks into **JavaScript**, **Python**, **C++**, **Indonesian Pseudocode**, and raw **Abstract Syntax Tree (JSON)**.
- **Stack-Based VM Debugger & Sensor Inspector**: live call-stack frames, 14 real-time sensor LEDs, optional on-arena directional sensor overlay, step-by-step execution, 5 speed levels, and a **Timeline Replay Scrubber**.

### 1,026 Verified Levels (11 Worlds)
- **Worlds 1–10 (Levels 1–1000)**: structured campaign progressing through sequences, loops, spirals, conditional logic, `F1()` subroutines, rotational symmetry, mazes, and compound patterns.
- **World 11 — Special Missions & Tutorial (Levels 1001–1026)**: handcrafted obstacle courses introducing teleporters, laser spikes, timed lasers, keys & doors, switches & laser gates, ice physics, 4-way conveyor belts, battery energy management, `WHILE`, `IF_NOT`, `WAIT`, and dual `F1()`/`F2()` subroutines.
- **Level 1021 (Full Object Tutorial)**: interactive 3-lane tutorial showcasing every tile and hazard in the game, launchable directly from the Tutorial modal with or without its pre-loaded **Demo Solution**.

### Sandbox, Customization & Persistence
- **Interactive Level Editor (Sandbox)**: paint custom grids with all 20 tile brushes, run a built-in **BFS Solvability Analyzer** to preview the shortest path, playtest immediately, or export to `.txt`.
- **Robot Paint Shop (`Kustomisasi Warna CodeBot`)**: 8 curated color presets plus 6 independent custom color pickers (chassis, outline, visor, LED eyes, direction arrow, and breadcrumb trail) with a live interactive preview.
- **Light & Dark Hardware Themes**: switch between warm drafting-paper Light Mode and deep obsidian/steel/cobalt Dark Mode from the Main Menu or in-game header.
- **CT Competency Report & 12 Achievements**: 4-axis Computational Thinking radar chart (*Sekuens*, *Loop*, *Logika*, *Abstraksi*) with JSON report export.
- **Solution Sharing & Save Manager**: share/import solutions and custom maps via Base64 `CBQ2:` codes, plus full **Export Save (`.json`)**, **Import Save**, and confirmation-guarded **Wipe Save** controls.

---

## Quick Start

No build step or package installation is required.

### Option 1: Open directly in your browser
1. Clone or download this repository.
2. Open `game_coding_visual_ct.html` in Chrome, Edge, Firefox, or Safari.
   *(Levels are pre-bundled in `levels.js`, so `file://` works offline with no CORS issues.)*

### Option 2: Run with a local web server (live `levels.txt` reload)
```bash
npx serve .
# or
python -m http.server 8000
```
Then open `http://localhost:8000/game_coding_visual_ct.html`. When served over `http://`, the game also fetches `levels.txt` live on startup.

---

## Arena Objects & Map Symbols

| Symbol | Object | Behavior |
| :---: | :--- | :--- |
| `#` | Wall (*Tembok*) | Solid obstacle; cannot be walked through or jumped over. |
| `.` | Safe Path (*Jalan Aman*) | Standard walkable floor tile. |
| `S` | Start / CodeBot | Robot starting position (initial direction set by `dir: E/S/W/N`). |
| `*` | Gem (*Permata*) | Collect all gems with `COLLECT` before entering the Goal Portal. |
| `G` | Goal Portal (*Portal Tujuan*) | Reach with all gems collected to complete the level. |
| `1` / `2` | Teleporter A / B | Must appear in pairs; stepping on one warps CodeBot to its matching twin. |
| `^` | Laser Spikes (*Duri Laser*) | Fatal if stepped on or slid into; cross using `JUMP` (jumps 2 tiles). |
| `L` | Timed Laser (*Laser Berkala*) | Alternates **ON** (even steps, fatal) and **OFF** (odd steps, safe); use `WAIT` or `JUMP`. |
| `K` | Key (*Kunci*) | Pick up with `COLLECT` to unlock a Locked Door. |
| `D` | Locked Door (*Pintu Terkunci*) | Blocks movement until unlocked with `INTERACT` while facing it with a key. |
| `B` | Switch (*Saklar*) | Stand on it and run `INTERACT` to toggle Laser Gates (`=`). |
| `=` | Laser Gate (*Gerbang Laser*) | Blocks passage when OFF; turns into a safe green bridge when Switch (`B`) is ON. |
| `I` | Ice Floor (*Lantai Es*) | Slides CodeBot straight until reaching a normal tile or stopping before an obstacle. |
| `>` `v` `<` `A` | Conveyor Belts (*Konveyor*) | 1-way push tiles moving CodeBot East (`>`), South (`v`), West (`<`), or North (`A`). |
| `E` | Battery Pickup (*Baterai*) | Collect with `COLLECT` to restore `+5` energy on energy-drain levels. |
| `C` | Charging Pad (*Stasiun Charger*) | Automatically refills energy to `100%` when stepped on (or via `INTERACT`). |

---

## Instruction Blocks & Sensors

- **Movement**: `MOVE`, `MOVE_BACK`, `TURN_LEFT`, `TURN_RIGHT`, `TURN_AROUND`, `JUMP`
- **Interaction**: `COLLECT`, `INTERACT`, `WAIT`
- **Loops**: `REPEAT N`, `REPEAT_UNTIL_GOAL`, `WHILE <condition>`
- **Logic**: `IF <condition>`, `IF_ELSE <condition>`, `IF_NOT <condition>`
- **Subroutines**: `CALL_F1`, `CALL_F2`
- **Sensors (14 channels)**: `FRONT_CLEAR`, `WALL_AHEAD`, `HAZARD_AHEAD`, `DOOR_AHEAD`, `RIGHT_CLEAR`, `LEFT_CLEAR`, `BACK_CLEAR`, `ON_GEM`, `ON_KEY`, `ON_BATTERY`, `LOW_ENERGY`, `ON_SWITCH`, `ON_TELEPORTER`, `HAS_KEY`

---

## Scoring & Computational Thinking Evaluation

Each completed level is scored out of **100 points**:
- **50 pts** — Mission Correctness (all gems collected + goal reached)
- **30 pts** — Block Efficiency (compared against `optimalBlocks`)
- **20 pts** — Step Efficiency (compared against `optimalSteps`)

Star thresholds: **★★★** `>= 95` · **★★☆** `78–94` · **★☆☆** `< 78`

---

## Editing & Verifying Levels

All 1,026 built-in levels are defined in human-readable text format in `levels.txt`:

```text
=== LEVEL 1024 ===
name: Misi Hemat Baterai
pillar: Energy Management
desc: Setiap langkah menguras 1 energi baterai! Ambil Baterai (E) dan injak Charger (C).
dir: E
energy: 5
optimalBlocks: 6
optimalSteps: 13
map:
#############
#S..E*..C.*G#
#############
demo:
REPEAT_UNTIL_GOAL:
  IF ON_GEM:
    COLLECT
  IF ON_BATTERY:
    COLLECT
  MOVE
```

After editing `levels.txt`, run the headless VM validator and bundle generator (requires **Node.js 18+**):

```bash
node sync_levels.mjs
```

`sync_levels.mjs` parses every level in `levels.txt`, runs every level's `demo:` solution through a headless VM matching the browser engine, checks `optimalBlocks` and `optimalSteps` for mismatches, and regenerates `levels.js`.

---

## Repository Structure

```text
.
├── game_coding_visual_ct.html   # Complete game UI, Canvas renderer, VM interpreter, editor & modals
├── levels.txt                   # Source definitions for all 1,026 levels + verified demo solutions
├── levels.js                    # Auto-generated browser bundle of levels.txt (for file:// support)
├── sync_levels.mjs              # Headless level validator, VM simulator & levels.js generator
├── generate_levels.mjs          # Deterministic procedural generator for Worlds 1–10 (Levels 1–1000)
└── README.md                    # Project documentation
```
