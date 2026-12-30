# mobler

Lay out your apartment the way you would in The Sims' build mode.

mobler rebuilds your home from your measurements and photos. You then move your furniture around to try out new layouts, on a top-down 2D plan or in a 3D view.

> **Project status:** as many rooms as you want, of any shape, shown one at a time. Create one from its measurements, reshape it or draw its walls, or let Claude rebuild one from photos, draw interior walls, place windows and doors, drag furniture from the catalog, let Claude model your own pieces in 3D from photos, and see the result on the plan and in 3D. Lengths are shown in centimeters or in feet and inches. The rooms are saved in the browser, and can be exported and imported as one JSON file.

## Requirements

Either [Docker](#run-with-docker), or:

- [bun](https://bun.sh) ≥ 1.4. It is the project's only package manager: do not use npm, yarn or pnpm.
- To build a room or a piece of furniture from photos: [Claude Code](https://claude.com/claude-code), signed in with your Claude subscription (`claude auth login`). The rest of the app works without it.

## Getting started

```bash
bun install
bun run dev          # http://localhost:5173
```

## Run with Docker

The same commands work on Linux, macOS and Windows, with nothing else to install, not even Claude Code. You need [Docker Desktop](https://docs.docker.com/get-started/get-docker/), or Docker Engine 28 or later with the Compose plugin on Linux.

```bash
docker compose up --build        # http://localhost:5173
```

To build rooms and furniture from photos, sign in once with your Claude subscription, from another terminal in the same folder:

```bash
docker compose run --rm mobler claude auth login
```

Open the address it shows in your browser, sign in, then paste the code you get into the terminal. This login is separate from the one of Claude Code on your computer, which the container cannot read. It is kept in a Docker volume, across restarts and updates. To remove it: `docker compose run --rm mobler claude auth logout`, or `docker compose --profile dev down --volumes`.

- **Another port**: set `MOBLER_PORT`, in the terminal or in a `.env` file (`MOBLER_PORT=8080`). Rooms are saved by the browser for one address: export them before you change the port.
- **Update**: `git pull`, then `docker compose up --build`.
- **Only this computer** can open the page. Do not publish the port on another address: whoever reaches it could use your Claude subscription. Before version 28, Docker Engine on Linux could let the local network reach it.

To develop, start the dev server instead. Changes in `src/` show up at once, the server restarts when `server/` changes, and the image is built again when the dependencies change:

```bash
docker compose up --build --watch dev
```

It uses the same port as the app: stop one before you start the other (`docker compose --profile dev down` stops both). The tests run outside Docker: stop the containers first, since the e2e tests use any server that already answers on port 5173.

## Rooms of any shape

A new room is a rectangle. On the plan, click one of its walls, then:

- drag the wall, or one of the handles on the corners of the room;
- **Add a corner** splits the wall in two: a room with five walls, or an L with one more corner and a drag. **Remove corner** does the opposite;
- type the length of the wall and its angle with the previous one in the panel on the right.

**Room shape**, above the plan, draws all the walls again, one click per corner. The walls around the room are straight: use an interior wall for a curve.

## Several rooms

**New room** adds a room next to the ones you have. Click the name of the current room, at the top of the page, to see them all: open one, rename it or delete it. All the rooms share one furniture catalog: create a piece once and place it in any of them. Changing a piece changes it in every room, and **Detach this copy** makes a variant of it. Deleting a piece that other rooms use asks first, then removes it from all of them. Each room has its own undo steps.

**Export / import** puts the catalog and every room in a single JSON file. Importing a file adds its rooms to yours, it never replaces them, and adds the furniture you do not have yet. Files exported by former versions can still be imported.

## A room from photos

**New room → From photos** takes 1 to 8 photos and the dimensions of the room. Claude lists what it sees and draws the shape of the room, a rectangle unless the photos show something else. You confirm that shape, or correct it on the drawing. Claude also looks for the furniture you already have in your catalog: you check its choices, and these pieces keep their dimensions and their look. It then asks for a few measurements, places the furniture, the windows and the doors, and details the new pieces in 3D. You can skip these details, or leave them out from the start: the room is built all the same. Check the result: it is an estimate, except for what you measured.

## Furniture from photos

**New furniture → From photos** takes 1 to 4 photos of a piece, what you call it if the photos show several, and the dimensions you know. Claude describes it as an assembly of simple parts, with their materials and colors, and fills in the form. Turn the piece in the preview, correct its dimensions, or ask for a change in writing ("the legs are thinner"). Nothing is added before you save.

A piece you already have gets a 3D look the same way, from its properties or its form: it keeps its name and dimensions, and its copies do not move. The plan still shows its simple shape.

## Photos and Claude

Building from photos works only on a local server (`bun run dev`, `bun run preview` or Docker), which runs the `claude` command with your own subscription, without any API key. The photos are reduced and their metadata removed in the browser, then sent to Anthropic; mobler does not keep them.

## Scripts

| Command | Purpose |
|---|---|
| `bun run dev` | Vite dev server |
| `bun run build` | Type check, then production build into `dist/` |
| `bun run preview` | Serve the production build |
| `bun run typecheck` | TypeScript type check |
| `bun run lint` | Lint with oxlint |
| `bun run test` | Unit tests (Vitest) |
| `bun run test:watch` | Unit tests in watch mode |
| `bun run test:coverage` | Unit tests with a coverage report |
| `bun run test:e2e` | End-to-end tests (Playwright, Chromium) |

Before running the e2e tests for the first time, install the browser:

```bash
bunx playwright install chromium
```

## Stack

| Role | Tool |
|---|---|
| Language | TypeScript |
| Framework | React + Vite |
| 2D plan | Konva (react-konva) |
| 3D view | three.js (React Three Fiber + drei) |
| State management | zustand |
| Data validation and typing | zod |
| UI | shadcn/ui + Tailwind CSS v4 |
| Tests | Vitest + Testing Library, Playwright |

## Structure

```
src/
├── domain/        # Business models (zod schemas, derived types)
├── store/         # zustand stores: the scene (source of truth) and the interface state
├── features/
│   ├── shell/     # Page layout, header, tools, status bar
│   ├── catalog/   # Furniture tray, dragged onto the plan
│   ├── plan2d/    # Top-down plan (Konva)
│   ├── view3d/    # 3D scene (React Three Fiber), loaded on demand
│   ├── inspector/ # Properties of the room or of the selection
│   ├── dialogs/   # Rooms, furniture, export / import
│   └── keyboard/  # Shortcuts
├── components/ui/ # Generated shadcn components
└── lib/           # Utilities
server/claude-room/ # Local relay to the Claude CLI (Vite plugin), to build a room or a piece of furniture from photos
e2e/               # Playwright tests
```

Data flows one way: zod schemas validate what enters the zustand store, and the 2D and 3D views read from that store. Dimensions are stored in centimeters, whatever the units shown; the 3D view converts them to meters.

To add a shadcn component:

```bash
bunx --bun shadcn@latest add <component>
```
