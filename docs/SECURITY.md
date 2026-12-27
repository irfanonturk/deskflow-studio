# Security model

DeskFlow Studio is a personal desktop application for local data and an optional companion on a trusted private network. It is not designed as an internet-facing service.

## Network access and pairing

- The default HTTP/WebSocket listener binds only to `127.0.0.1:8080` for desktop images and events.
- Phone access is off on startup. The user can enable a second listener on the detected private IPv4 address through the QR panel.
- Pairing uses an in-memory random 32-character bearer token. Data routes authenticate before parsing request bodies; `/health` is public.
- Closing access, renewing the QR code or restarting changes the token. Token revocation closes previously authorized WebSockets, including existing phone sessions.
- Host and Origin are checked against expected local addresses. CORS permits only the corresponding origins; development origins are permitted only in debug builds.
- Client addresses come from the socket connection, not forwarded headers. Public client addresses are rejected. Request accounting is bounded: 120 requests/minute per LAN source and 600/minute for loopback.
- WebSockets are limited to eight simultaneous connections, 4 KiB messages/frames and ten incoming text messages/second.
- Responses set `nosniff`, `no-referrer`, `no-store` and frame-denial headers. The companion page uses a nonce-based script CSP.

The QR link grants control to whoever holds it. There are no user accounts, per-device approval prompts or TLS. Use only a trusted private network, never forward the port or expose it through a public tunnel, and keep pairing URLs out of public screenshots/logs. Close phone access when finished. Port 8080 must be available.

## Images and request limits

The server accepts JPEG, PNG and WebP based on detected content, rather than trusting the filename or declared MIME type. It decodes and normalizes accepted images, stripping appended content and metadata. Limits include 10 MiB input, 16 megapixels, 8,192 pixels per dimension, bounded decoder allocation, two simultaneous image jobs and 20 MiB normalized output. JPEG is re-encoded as JPEG; PNG/WebP are stored as PNG.

Uploads use generated filenames. Image reads require the active token, canonicalize the path, enforce the snapshots directory boundary and allow only detected raster image types. Responses include `nosniff` and a sandboxed image CSP. JSON note/timer routes use smaller body limits; note length and elapsed-time bounds are validated.

SVG, HTML, GIF, HEIC and other formats are not accepted by this upload pipeline. Native sample questions are generated as PNG. Legacy SVG examples or images outside the new limits are not automatically altered; they may need conversion or regeneration before display/restore under the stricter policy.

## Desktop boundaries

Production scripts are limited to bundled/self sources, without `unsafe-eval` or an inline-script allowance. IPC, loopback events and images have explicit destinations. Inline styles remain allowed for React Flow positioning and application styles. Development CSP additionally permits Vite's local development behavior.

The asset protocol scope is limited to supported raster filenames inside `$APPDATA/snapshots/`. This variable is resolved by Tauri for the application; it does not authorize unrelated application-data directories. Unused SQL/opener plugins and permissions have been removed. File dialogs and notifications retain their feature permissions.

## Backups

Only deliberately selected DeskFlow exports with a valid manifest and schema are restored. Files are staged before replacement; live data is not used as an export target or accepted as a backup source. WAL/SHM sidecars, symlinks/reparse points, excessive sizes, invalid images and missing referenced photos are rejected. A transaction protects database imports, and directory replacement includes rollback handling. Backups are not encrypted; store them privately.

## Dependencies and verification

Exact versions are locked in npm/Cargo lock files. The SQLite security update uses SQLx 0.9 with a patched bundled SQLite; unused SQL database drivers were removed. Tauri's Rust and JavaScript packages use matching release lines.

Use `npm audit` for JavaScript advisories and a current RustSec/OSV-based check for Cargo dependencies. A clean vulnerability scan is not a security certification. Remaining upstream maintenance notices are tracked separately from vulnerability records. See the [dependency inventory](DEPENDENCIES.md) for upstream licenses.

`cargo test --locked --manifest-path src-tauri/Cargo.toml` runs isolated security/regression tests with temporary databases and images. Browser sample-data checks run with `npm run test:ui`. Do not use personal data for verification. Debug review builds can set `DESKFLOW_REVIEW_ONLY=1`; this refuses to initialize a build whose identifier is not the separate review identifier. It does not enable access to personal data and has no effect in release builds.
