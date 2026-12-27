use crate::{backup, lan, security, state::AppState};
use axum::{
    body::Body,
    extract::connect_info::ConnectInfo,
    http::{header, Request, StatusCode},
    response::Response,
};
use http_body_util::BodyExt;
use std::{net::SocketAddr, path::PathBuf, sync::atomic::Ordering};
use tower::ServiceExt;

struct Fixture {
    root: tempfile::TempDir,
    state: AppState,
}
impl Fixture {
    async fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        let state = AppState::in_directory(root.path().join("data"), "192.168.10.2".into(), 8080)
            .await
            .unwrap();
        Self { root, state }
    }
    async fn close(self) {
        self.state.inner.db.close().await;
    }
    fn token_uri(&self, path: &str) -> String {
        format!("{path}?token={}", self.state.token())
    }
    async fn request(
        &self,
        method: &str,
        uri: String,
        body: Vec<u8>,
        content_type: Option<&str>,
        origin: Option<&str>,
        host: &str,
        peer: &str,
    ) -> Response {
        let mut request = Request::builder()
            .method(method)
            .uri(uri)
            .header(header::HOST, host);
        if let Some(value) = content_type {
            request = request.header(header::CONTENT_TYPE, value);
        }
        if let Some(value) = origin {
            request = request.header(header::ORIGIN, value);
        }
        let mut request = request.body(Body::from(body)).unwrap();
        request
            .extensions_mut()
            .insert(ConnectInfo(peer.parse::<SocketAddr>().unwrap()));
        lan::router(self.state.clone())
            .oneshot(request)
            .await
            .unwrap()
    }
    async fn get(&self, uri: String) -> Response {
        self.request(
            "GET",
            uri,
            vec![],
            None,
            None,
            "127.0.0.1:8080",
            "127.0.0.1:40100",
        )
        .await
    }
    async fn upload(&self, bytes: &[u8], mime: &str, filename: &str) -> Response {
        let mut body=format!("--deskflow-test\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{filename}\"\r\nContent-Type: {mime}\r\n\r\n").into_bytes();
        body.extend_from_slice(bytes);
        body.extend_from_slice(b"\r\n--deskflow-test--\r\n");
        self.request(
            "POST",
            self.token_uri("/api/snapshots"),
            body,
            Some("multipart/form-data; boundary=deskflow-test"),
            None,
            "127.0.0.1:8080",
            "127.0.0.1:40100",
        )
        .await
    }
    async fn photo(&self) -> PathBuf {
        let path = self.state.inner.data_dir.join("snapshots/photo.png");
        std::fs::write(&path, security::sample_image().unwrap()).unwrap();
        sqlx::query("INSERT INTO question_snapshots(id,task_id,local_path,review_state,captured_at) VALUES('photo','demo-math',?,'inbox',CURRENT_TIMESTAMP)")
            .bind(path.to_string_lossy().to_string()).execute(&self.state.inner.db).await.unwrap();
        path
    }
    async fn export(&self) -> PathBuf {
        let out = self.root.path().join("backups");
        std::fs::create_dir_all(&out).unwrap();
        PathBuf::from(
            backup::export_backup_inner(&self.state, out.to_string_lossy().to_string())
                .await
                .unwrap()
                .backup_path,
        )
    }
    async fn title(&self) -> String {
        sqlx::query_scalar("SELECT title FROM tasks WHERE id='demo-math'")
            .fetch_one(&self.state.inner.db)
            .await
            .unwrap()
    }
}

#[tokio::test]
async fn authentication_runs_before_json_or_file_parsing() {
    let f = Fixture::new().await;
    for path in [
        "/api/tasks",
        "/api/notes",
        "/api/snapshots",
        "/api/snapshots/missing/image",
    ] {
        let method = if path == "/api/notes" || path == "/api/snapshots" {
            "POST"
        } else {
            "GET"
        };
        let r = f
            .request(
                method,
                path.into(),
                b"not-json".to_vec(),
                Some("application/json"),
                None,
                "127.0.0.1:8080",
                "127.0.0.1:40100",
            )
            .await;
        assert_eq!(r.status(), StatusCode::UNAUTHORIZED, "{path}");
    }
    let old = f.state.token();
    f.state.rotate_token();
    assert_eq!(
        f.get(format!("/api/tasks?token={old}")).await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        f.get(f.token_uri("/api/tasks")).await.status(),
        StatusCode::OK
    );
    f.close().await;
}

#[tokio::test]
async fn phone_access_is_off_and_tokens_change_after_restart() {
    let f = Fixture::new().await;
    let old = f.state.token();
    assert!(!f.state.phone_enabled());
    let r = f
        .request(
            "GET",
            f.token_uri("/api/tasks"),
            vec![],
            None,
            None,
            "192.168.10.2:8080",
            "192.168.10.10:40100",
        )
        .await;
    assert_eq!(r.status(), StatusCode::FORBIDDEN);
    f.state.inner.phone_enabled.store(true, Ordering::Release);
    assert_eq!(
        f.request(
            "GET",
            f.token_uri("/api/tasks"),
            vec![],
            None,
            None,
            "192.168.10.2:8080",
            "192.168.10.10:40100"
        )
        .await
        .status(),
        StatusCode::OK
    );
    f.state.inner.db.close().await;
    let restarted =
        AppState::in_directory(f.state.inner.data_dir.clone(), "192.168.10.2".into(), 8080)
            .await
            .unwrap();
    assert!(!restarted.phone_enabled());
    assert!(!restarted.verify_token(&old));
    restarted.inner.db.close().await;
}

#[tokio::test]
async fn hostile_hosts_origins_and_public_peers_are_denied() {
    let f = Fixture::new().await;
    for (host, origin, peer) in [
        ("attacker.invalid:8080", None, "127.0.0.1:40100"),
        (
            "127.0.0.1:8080",
            Some("https://attacker.invalid"),
            "127.0.0.1:40100",
        ),
        ("127.0.0.1:8080", None, "8.8.8.8:40100"),
    ] {
        assert_eq!(
            f.request(
                "GET",
                f.token_uri("/api/tasks"),
                vec![],
                None,
                origin,
                host,
                peer
            )
            .await
            .status(),
            StatusCode::FORBIDDEN
        );
    }
    let r = f
        .request(
            "GET",
            f.token_uri("/api/tasks"),
            vec![],
            None,
            Some("http://tauri.localhost"),
            "127.0.0.1:8080",
            "127.0.0.1:40100",
        )
        .await;
    assert_eq!(r.status(), StatusCode::OK);
    assert_eq!(
        r.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN],
        "http://tauri.localhost"
    );
    assert_eq!(r.headers()[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
    assert_eq!(r.headers()[header::REFERRER_POLICY], "no-referrer");
    f.close().await;
}

#[tokio::test]
async fn pairing_page_has_nonce_csp_and_no_referrer() {
    let f = Fixture::new().await;
    let r = f.get(format!("/pair/{}", f.state.token())).await;
    assert_eq!(r.status(), StatusCode::OK);
    let csp = r.headers()[header::CONTENT_SECURITY_POLICY]
        .to_str()
        .unwrap()
        .to_string();
    assert!(csp.contains("script-src 'nonce-"));
    assert!(!csp.contains("script-src 'unsafe-inline'"));
    let body =
        String::from_utf8(r.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap();
    assert!(body.contains("<script nonce=\""));
    assert!(body.contains("image/jpeg,image/png,image/webp"));
    f.close().await;
}

#[tokio::test]
async fn forged_images_are_rejected_without_files_or_database_rows() {
    let f = Fixture::new().await;
    for (bytes, mime, expected) in [
        (
            b"<html><script>x</script></html>".as_slice(),
            "image/png",
            415,
        ),
        (b"<svg/>".as_slice(), "image/svg+xml", 415),
        (b"\x89PNG\r\n\x1a\ninvalid".as_slice(), "image/png", 400),
    ] {
        assert_eq!(
            f.upload(bytes, mime, "photo.png").await.status().as_u16(),
            expected
        );
    }
    let rows: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM question_snapshots")
        .fetch_one(&f.state.inner.db)
        .await
        .unwrap();
    assert_eq!(rows, 0);
    assert_eq!(
        std::fs::read_dir(f.state.inner.data_dir.join("snapshots"))
            .unwrap()
            .count(),
        0
    );
    f.close().await;
}

#[tokio::test]
async fn image_roundtrip_uses_sniffed_type_safe_name_and_strips_trailer() {
    let f = Fixture::new().await;
    let mut input = security::sample_image().unwrap();
    input.extend_from_slice(b"<script>trailer</script>");
    assert_eq!(
        f.upload(&input, "text/html", "../../deskflow.db")
            .await
            .status(),
        StatusCode::CREATED
    );
    let (id, path): (String, String) =
        sqlx::query_as("SELECT id,local_path FROM question_snapshots")
            .fetch_one(&f.state.inner.db)
            .await
            .unwrap();
    assert!(PathBuf::from(&path).starts_with(f.state.inner.data_dir.join("snapshots")));
    assert!(path.ends_with(".png"));
    assert!(!path.contains(".."));
    let r = f
        .get(f.token_uri(&format!("/api/snapshots/{id}/image")))
        .await;
    assert_eq!(r.status(), StatusCode::OK);
    assert_eq!(r.headers()[header::CONTENT_TYPE], "image/png");
    assert!(r.headers()[header::CONTENT_SECURITY_POLICY]
        .to_str()
        .unwrap()
        .contains("sandbox"));
    let decoded = r.into_body().collect().await.unwrap().to_bytes();
    assert!(!decoded.windows(8).any(|b| b == b"<script>"));
    assert!(image::load_from_memory(&decoded).is_ok());
    f.close().await;
}

#[tokio::test]
async fn oversized_multipart_and_note_bodies_are_rejected() {
    let f = Fixture::new().await;
    assert_eq!(
        f.upload(
            &vec![0; security::MAX_UPLOAD_BYTES + 1],
            "image/png",
            "huge.png"
        )
        .await
        .status(),
        StatusCode::PAYLOAD_TOO_LARGE
    );
    let body = serde_json::to_vec(&serde_json::json!({"body":"a".repeat(4001)})).unwrap();
    assert_eq!(
        f.request(
            "POST",
            f.token_uri("/api/notes"),
            body,
            Some("application/json"),
            None,
            "127.0.0.1:8080",
            "127.0.0.1:40100"
        )
        .await
        .status(),
        StatusCode::BAD_REQUEST
    );
    f.close().await;
}

#[tokio::test]
async fn image_serving_rejects_external_paths_and_active_content() {
    let f = Fixture::new().await;
    let outside = f.root.path().join("outside.png");
    std::fs::write(&outside, security::sample_image().unwrap()).unwrap();
    sqlx::query("INSERT INTO question_snapshots(id,local_path,review_state,captured_at) VALUES('outside',?,'inbox',CURRENT_TIMESTAMP)").bind(outside.to_string_lossy().to_string()).execute(&f.state.inner.db).await.unwrap();
    assert_eq!(
        f.get(f.token_uri("/api/snapshots/outside/image"))
            .await
            .status(),
        StatusCode::FORBIDDEN
    );
    let path = f.photo().await;
    std::fs::write(path, b"<svg><script>x</script></svg>").unwrap();
    assert_eq!(
        f.get(f.token_uri("/api/snapshots/photo/image"))
            .await
            .status(),
        StatusCode::UNSUPPORTED_MEDIA_TYPE
    );
    f.close().await;
}

#[tokio::test]
async fn backup_roundtrip_preserves_records_photos_and_database_integrity() {
    let f = Fixture::new().await;
    let photo = f.photo().await;
    let original_photo = std::fs::read(&photo).unwrap();
    let title = f.title().await;
    let exported = f.export().await;
    sqlx::query("UPDATE tasks SET title='changed' WHERE id='demo-math'")
        .execute(&f.state.inner.db)
        .await
        .unwrap();
    std::fs::write(&photo, b"temporary replacement").unwrap();
    let result = backup::restore_backup_inner(&f.state, exported.to_string_lossy().to_string())
        .await
        .unwrap();
    assert_eq!(result.snapshot_count, 1);
    assert_eq!(f.title().await, title);
    assert_eq!(std::fs::read(photo).unwrap(), original_photo);
    let check: String = sqlx::query_scalar("PRAGMA integrity_check")
        .fetch_one(&f.state.inner.db)
        .await
        .unwrap();
    assert_eq!(check, "ok");
    let version: String = sqlx::query_scalar("SELECT sqlite_version()")
        .fetch_one(&f.state.inner.db)
        .await
        .unwrap();
    let parts: Vec<u32> = version.split('.').map(|p| p.parse().unwrap()).collect();
    assert!((parts[0], parts[1], parts[2]) >= (3, 54, 0));
    f.close().await;
}

#[tokio::test]
async fn rejected_backup_never_changes_live_records_or_photos() {
    let f = Fixture::new().await;
    let photo = f.photo().await;
    let original = std::fs::read(&photo).unwrap();
    let title = f.title().await;
    let exported = f.export().await;
    std::fs::write(
        exported.join("snapshots/photo.png"),
        b"<script>bad</script>",
    )
    .unwrap();
    assert!(
        backup::restore_backup_inner(&f.state, exported.to_string_lossy().to_string())
            .await
            .is_err()
    );
    assert_eq!(f.title().await, title);
    assert_eq!(std::fs::read(photo).unwrap(), original);
    f.close().await;
}

#[tokio::test]
async fn wal_and_broken_schema_backups_are_rejected_without_overwriting_data() {
    let f = Fixture::new().await;
    let title = f.title().await;
    let exported = f.export().await;
    std::fs::write(exported.join("deskflow.db-wal"), b"untrusted wal").unwrap();
    assert!(
        backup::restore_backup_inner(&f.state, exported.to_string_lossy().to_string())
            .await
            .is_err()
    );
    std::fs::remove_file(exported.join("deskflow.db-wal")).unwrap();
    std::fs::write(exported.join("deskflow.db"), b"not sqlite").unwrap();
    assert!(
        backup::restore_backup_inner(&f.state, exported.to_string_lossy().to_string())
            .await
            .is_err()
    );
    assert_eq!(f.title().await, title);
    f.close().await;
}

#[tokio::test]
async fn own_data_directory_cannot_be_used_as_backup_or_export_target() {
    let f = Fixture::new().await;
    let own = f.state.inner.data_dir.to_string_lossy().to_string();
    assert!(backup::restore_backup_inner(&f.state, own.clone())
        .await
        .is_err());
    assert!(backup::export_backup_inner(&f.state, own).await.is_err());
    f.close().await;
}

#[tokio::test]
async fn rotating_a_token_closes_an_existing_websocket() {
    use futures_util::StreamExt;
    let f = Fixture::new().await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let state = AppState::in_directory(
        f.root.path().join("socket-data"),
        "192.168.10.2".into(),
        port,
    )
    .await
    .unwrap();
    let app = lan::router(state.clone());
    let server = tokio::spawn(async move {
        axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await
        .unwrap();
    });
    let (mut socket, _) =
        tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{port}/ws/{}", state.token()))
            .await
            .unwrap();
    state.rotate_token();
    let message = tokio::time::timeout(std::time::Duration::from_secs(2), socket.next())
        .await
        .expect("old socket remained authorized");
    assert!(
        message.is_none()
            || matches!(
                message,
                Some(Ok(tokio_tungstenite::tungstenite::Message::Close(_)))
            )
    );
    server.abort();
    state.inner.db.close().await;
    f.close().await;
}

#[tokio::test]
async fn valid_but_excessive_image_dimensions_are_rejected() {
    use image::ImageEncoder;
    let f = Fixture::new().await;
    let mut image = Vec::new();
    image::codecs::png::PngEncoder::new(&mut image)
        .write_image(
            &vec![0; 5000 * 4000 * 3],
            5000,
            4000,
            image::ExtendedColorType::Rgb8,
        )
        .unwrap();
    assert!(image.len() < security::MAX_UPLOAD_BYTES);
    assert_eq!(
        f.upload(&image, "image/png", "large-dimensions.png")
            .await
            .status(),
        StatusCode::PAYLOAD_TOO_LARGE
    );
    f.close().await;
}

#[tokio::test]
async fn excessive_timer_values_are_rejected_without_recording_a_session() {
    let f = Fixture::new().await;
    for elapsed in [-1, i64::MAX] {
        let body =
            serde_json::to_vec(&serde_json::json!({"taskId":"demo-math","elapsedSeconds":elapsed}))
                .unwrap();
        assert_eq!(
            f.request(
                "POST",
                f.token_uri("/api/timer/stop"),
                body,
                Some("application/json"),
                None,
                "127.0.0.1:8080",
                "127.0.0.1:40100"
            )
            .await
            .status(),
            StatusCode::BAD_REQUEST
        );
    }
    let sessions: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM study_sessions")
        .fetch_one(&f.state.inner.db)
        .await
        .unwrap();
    assert_eq!(sessions, 0);
    f.close().await;
}

#[tokio::test]
async fn requests_over_the_lan_limit_receive_429() {
    let f = Fixture::new().await;
    f.state.inner.phone_enabled.store(true, Ordering::Release);
    for _ in 0..security::REQUEST_LIMIT {
        assert_eq!(
            f.request(
                "GET",
                "/health".into(),
                vec![],
                None,
                None,
                "192.168.10.2:8080",
                "192.168.10.10:40100"
            )
            .await
            .status(),
            StatusCode::OK
        );
    }
    assert_eq!(
        f.request(
            "GET",
            "/health".into(),
            vec![],
            None,
            None,
            "192.168.10.2:8080",
            "192.168.10.10:40100"
        )
        .await
        .status(),
        StatusCode::TOO_MANY_REQUESTS
    );
    f.close().await;
}
