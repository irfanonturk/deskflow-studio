# Architecture and implementation notes

DeskFlow Studio is a Windows-focused Tauri 2 desktop application with a React interface, SQLite persistence and an optional local-network companion service.

## Runtime boundaries

| Module | Responsibility |
| --- | --- |
| `src/ui/` | Weekly canvas, task editor, review notebook, reporting and settings |
| `src/stores/` | Canvas, timer, theme and companion connection state |
| `src/lib/tauri.ts` | Typed native command bridge and browser sample data |
| `src/main.tsx` | Native readiness handshake before rendering application workflows |
| `src-tauri/src/commands.rs` | Native task/session operations and window transitions |
| `src-tauri/src/db.rs` | SQLite connections, migrations, initial data and legacy-directory migration |
| `src-tauri/src/backup.rs` | Validated, staged database/snapshot export and restoration |
| `src-tauri/src/lan.rs` | HTTP/WebSocket routing, phone access lifecycle and request boundaries |
| `src-tauri/src/security.rs` | Image decoding/normalization, resource limits and request buckets |
| `src-tauri/src/state.rs` | Database pool, data directory, revocable pairing token and event channels |
| `src-tauri/src/security_tests.rs` | Temporary-data backend security and regression checks |

## Design principles

Modules separate responsibilities such as database initialization, backups, transport and image validation. Zustand stores separate theme, canvas, timer and companion state; dedicated React panels handle the corresponding UI workflows. These are concrete examples consistent with the **Single Responsibility Principle (SRP)**.

The native command layer still combines orchestration and direct SQL operations, and the frontend bridge selects native or sample-data behavior directly. There is no dedicated domain/use-case layer with injected repository abstractions. This project is modular; it does not claim complete Clean Architecture or compliance with all five SOLID principles.

## Windows and startup

- `main`: weekly planning workspace.
- `floating-timer`: transparent, always-on-top timer window.
- `zen`: fullscreen focus window.

All windows use the same frontend with different routes. Native startup initializes the database and shared state; the frontend waits for the `backend_ready` handshake before starting command-dependent workflows. This avoids racing initial UI requests against database initialization.

## Data flow

1. React uses Zustand stores and the typed bridge to invoke native commands.
2. Rust handlers read or update the local SQLite database.
3. An authenticated HTTP/WebSocket service uses the same database for companion requests.
4. Tokio broadcast events refresh frontend state and coordinate timers.
5. Rotating the token closes old WebSockets; desktop windows reconnect to loopback with current pairing details.

Browser preview uses in-memory sample data and does not implement persistent storage or a working phone service.

## Persistence and backups

SQLx migrations define tasks, study sessions, canvas records, snapshots, spaced reviews and settings. Existing schemas remain unchanged during the SQLx/SQLite dependency update. Data is stored under the OS application-data directory for `com.deskflow.studio`. Legacy migration is limited to that production identifier; a separately identified review build does not copy personal legacy data.

Export uses SQLite `VACUUM INTO`, copies snapshots, writes a format manifest and then publishes a uniquely named backup folder. Restore first copies the selected backup into a temporary staging directory, validates its manifest, table schema, database integrity and images, and opens the staged database read-only without a WAL sidecar. Records are imported in a transaction and snapshot paths are rewritten to the current data directory. Snapshot directories are swapped on the same volume, with rollback handling if replacement or transaction commit fails. Invalid backups are rejected before live records or images are replaced.

Backup operations serialize with image writes. Symlinks/reparse points, out-of-scope paths, excessive sizes/depth and unsupported image content are rejected. Restoration limits are 512 MiB for the database, 1 GiB/5,000 files for snapshots and eight directory levels including the root. Keep an independent backup before restoration; process/power interruption at every possible filesystem step has not been fault-injection tested. Exported backups are not encrypted.

## Security boundary

See [SECURITY.md](SECURITY.md) for the implemented controls and supported use. The native service starts on loopback only; phone access is a separate, explicit opt-in on a private IPv4 address. No wildcard network listener is used. Application commands remain in the local Tauri context, with an explicit production CSP, a snapshot-only asset scope and unused SQL/opener plugins removed.

## Verification limits

The source includes backend security tests and browser UI checks. Native integration verification uses a separately identified application and temporary sample data. Windows is the reviewed target; physical phone browser compatibility, OS notification behavior, production installer behavior, macOS and Linux remain separate manual checks. Browser sample report values are fixtures and do not provide SQLite report coverage.
