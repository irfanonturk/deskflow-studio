# DeskFlow Studio

**A visual weekly planner and focus workspace for Windows, built with React and Tauri.**

DeskFlow brings scheduled study blocks, a focus timer, an image-based review notebook and weekly progress reports into one desktop workspace. A companion page lets a phone on the same local network send notes and photos to the desktop app.

![Starting a focus session and switching between light and dark workspace themes](docs/assets/demo.gif)

The screenshots and silent demo use the application's built-in browser sample data. They demonstrate the React interface; they do not demonstrate native window controls, SQLite persistence or a live phone connection. The application interface is primarily Turkish.

## What it does

- **Visual weekly planning:** arrange task cards on a seven-day canvas, schedule study blocks, set duration and energy level, and compare planned time with recorded work.
- **Focus sessions:** start, pause and finish timed sessions, with a Pomodoro mode, a separate always-on-top mini timer and a fullscreen Zen window in the desktop app.
- **Review notebook:** attach question snapshots to tasks, track review states, archive resolved material and schedule follow-up reviews.
- **Weekly reporting:** inspect daily totals and completion indicators, then use the A4 print layout to print or save a PDF through the system print dialog.
- **Phone companion:** pair through a QR link on a trusted local network to control a session or send a note or image.
- **Local storage and backups:** keep the SQLite database and snapshots on the computer, export a backup folder and restore a previously exported backup.
- **Workspace preferences:** switch themes, adjust timer settings and play locally generated ambient sounds.

## Screenshots

<details>
<summary>Task editor, review notebook, report and dark theme</summary>

### Weekly planning workspace

![Weekly planning workspace with sample tasks](docs/assets/planner.png)

### Schedule a focus block

![Focus block editor with duration, time and energy controls](docs/assets/task-editor.png)

### Review notebook

![Review notebook with original schematic sample images](docs/assets/error-book.png)

### Weekly report

![Weekly report showing sample study activity](docs/assets/weekly-report.png)

### Dark workspace

![Weekly planning workspace in dark mode](docs/assets/planner-dark.png)

</details>

## Technology

| Area | Tools |
| --- | --- |
| Desktop runtime | Tauri 2, Rust |
| Interface | React 19, TypeScript, Tailwind CSS, Lucide |
| Canvas and state | React Flow, Zustand |
| Local persistence | SQLite, SQLx migrations |
| Companion service | Axum, Tokio, HTTP and WebSocket |
| Build and checks | Vite, TypeScript, ESLint, Cargo |

## Design

UI panels, state stores, database initialization and backup operations have separate responsibilities. This reflects the **Single Responsibility Principle** at module level. The project uses a typed frontend/native boundary; it does not claim complete Clean Architecture or compliance with all five SOLID principles. See [implementation notes](docs/ARCHITECTURE.md#design-principles).

## Run locally

### Prerequisites

- Node.js with npm; Node 24 was used for preparation checks.
- Rust 1.94 or newer with the MSVC Windows target.
- Microsoft C++ Build Tools with a Windows SDK and the WebView2 runtime for the desktop app. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

Windows is the development target reviewed here. Other operating systems have not been validated.

### Desktop application

Open a terminal in the project folder:

```sh
npm ci
npm run desktop:dev
```

The Tauri command starts Vite and the Rust application together. To create a Windows production build:

```sh
npm run desktop:build
```

Build output is generated under `src-tauri/target/release/`; installer bundles are placed in its `bundle/` subdirectory. No prebuilt installer is included in this source package.

The `scripts/with-msvc-env.cmd` helper and the `*:msvc` npm scripts are optional conveniences for a specific Visual Studio 2022 Build Tools installation and SDK path. Use a configured Developer PowerShell terminal if those paths differ on your machine.

### Interface-only browser preview

```sh
npm ci
npm run dev
```

Open `http://localhost:1420`. Outside Tauri, the interface uses in-memory sample tasks and schematic images. This preview does not persist task data across reloads and does not run the Rust database, backup dialogs, native windows or phone service.

No API key, account or `.env` file is required. Preferences are configured inside the app; the native companion service currently uses port `8080`.

## Checks

```sh
npm run lint
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

The Rust suite includes security and regression tests for authentication, request origin/host checks, upload validation and size limits, token revocation, image path containment, and backup/restore. Tests create temporary databases and images rather than using personal application data.

With the Vite preview running in another terminal, run the browser UI smoke checks:

```sh
npm run test:ui
```

The smoke script uses a temporary Chrome profile and checks the planning interface, print layout, dialogs, timer flow, task creation and review notebook. Its defaults are Chrome's standard Windows installation path and `http://localhost:1420/`. Set `CHROME_PATH`, `DESKFLOW_UI_URL`, `DESKFLOW_DEBUG_PORT` or `SMOKE_SCREENSHOT` to override them. These checks exercise browser sample data, not the native integrations.

## Data and local-network use

The desktop app stores its database and snapshots in the OS application-data directory for `com.deskflow.studio` (normally `%APPDATA%\com.deskflow.studio` on Windows). Keep this directory and exported backups private. Restoring a backup replaces the current database contents; take a backup first.

The desktop service listens on loopback (`127.0.0.1:8080`) by default. Phone access remains off until enabled in the QR panel; enabling it opens a second listener on the detected private IPv4 address. Closing access, renewing the QR code or restarting invalidates previous pairing tokens and sessions. Origin/Host checks, request limits and a restricted CORS policy protect the service. The phone connection still uses plain HTTP/WebSocket: use a trusted private network, keep the QR link private and never forward the port to the internet.

Photo uploads accept decoded JPEG, PNG and WebP images up to 10 MiB and 16 megapixels. The server normalizes accepted images before storage, and applies safe image response headers. The desktop has an explicit Content Security Policy and a snapshot-only asset scope. See the [security model](docs/SECURITY.md) and [architecture notes](docs/ARCHITECTURE.md) for the controls, remaining trusted-network boundary and dependency maintenance notices.

## Project structure

```text
src/
  ui/                 React windows, panels and canvas nodes
  stores/             Canvas, timer, theme and companion state
  lib/                Tauri bridge, scheduling and ambient audio
  types/              Shared frontend domain types
src-tauri/
  src/                Commands, database, backups and LAN service
  migrations/         SQLite schema migrations
  capabilities/       Tauri permission declarations
scripts/              Windows build helper and browser smoke checks
docs/                 Architecture notes and portfolio media
```

Read the [architecture notes](docs/ARCHITECTURE.md) for runtime boundaries, or the [Turkish usage guide](KULLANIM.md) for a feature walkthrough.

Third-party tools and their upstream license declarations are listed in the [dependency inventory](docs/DEPENDENCIES.md).

## Author

Developed by **İrfan Öntürk** · [irfanonturk](https://github.com/irfanonturk)
