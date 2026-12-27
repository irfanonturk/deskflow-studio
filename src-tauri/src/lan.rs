use axum::{
    body::Body,
    extract::{
        connect_info::ConnectInfo,
        ws::{Message, WebSocket, WebSocketUpgrade},
        DefaultBodyLimit, Multipart, Path, Query, Request, State,
    },
    http::{header, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use chrono::{Datelike, Duration, Utc};
use serde::Deserialize;
use std::{
    net::{IpAddr, SocketAddr},
    sync::atomic::Ordering,
    time::Duration as StdDuration,
};
use tokio::{io::AsyncWriteExt, sync::oneshot};
use tower_http::cors::CorsLayer;
use uuid::Uuid;

use crate::{
    models::{MobileEvent, Task},
    security::{self, ImageRejection, MAX_UPLOAD_BYTES},
    state::{AppState, PhoneListener},
};

#[derive(Debug, Deserialize)]
struct TokenQuery {
    token: Option<String>,
    #[serde(rename = "taskId")]
    task_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct QuickNotePayload {
    body: String,
    task_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TimerPayload {
    task_id: String,
    elapsed_seconds: Option<i64>,
}

pub(crate) fn router(state: AppState) -> Router {
    let mut origins = vec![
        HeaderValue::from_static("http://tauri.localhost"),
        HeaderValue::from_static("https://tauri.localhost"),
        HeaderValue::from_static("tauri://localhost"),
    ];
    origins.push(
        HeaderValue::from_str(&format!("http://{}:{}", state.inner.host, state.inner.port))
            .unwrap(),
    );
    origins.push(HeaderValue::from_str(&format!("http://127.0.0.1:{}", state.inner.port)).unwrap());
    if cfg!(debug_assertions) {
        origins.push(HeaderValue::from_static("http://localhost:1420"));
        origins.push(HeaderValue::from_static("http://127.0.0.1:1420"));
    }
    Router::new()
        .route("/health", get(|| async { "ok" }))
        .route("/pair/{token}", get(pair_page))
        .route("/ws/{token}", get(ws_handler))
        .route("/api/tasks", get(mobile_tasks))
        .route(
            "/api/timer/start",
            post(start_remote_timer).layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .route(
            "/api/timer/stop",
            post(stop_remote_timer).layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .route(
            "/api/notes",
            post(create_note).layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .route("/api/snapshots", post(upload_snapshot))
        .route("/api/snapshots/{id}/image", get(snapshot_image))
        .layer(DefaultBodyLimit::max(MAX_UPLOAD_BYTES + 1024 * 1024))
        .layer(
            CorsLayer::new()
                .allow_origin(origins)
                .allow_methods([Method::GET, Method::POST])
                .allow_headers([header::CONTENT_TYPE]),
        )
        .layer(middleware::from_fn_with_state(
            state.clone(),
            protect_request,
        ))
        .with_state(state)
}

pub async fn serve(state: AppState) -> anyhow::Result<()> {
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", state.inner.port)).await?;
    axum::serve(
        listener,
        router(state).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}

pub async fn set_phone_access(state: &AppState, enabled: bool) -> anyhow::Result<()> {
    let mut current = state.inner.phone_listener.lock().await;
    state.inner.phone_enabled.store(false, Ordering::Release);
    state.rotate_token();
    if let Some(mut old) = current.take() {
        let _ = old.shutdown.send(());
        if tokio::time::timeout(StdDuration::from_secs(2), &mut old.task)
            .await
            .is_err()
        {
            old.task.abort();
        }
    }
    if enabled {
        let host: IpAddr = state.inner.host.parse()?;
        anyhow::ensure!(
            security::is_private_client(host) && !host.is_loopback(),
            "Telefon baglantisi icin ozel bir IPv4 agi gerekli"
        );
        let listener = tokio::net::TcpListener::bind((host, state.inner.port)).await?;
        let app = router(state.clone());
        let (shutdown, receive) = oneshot::channel();
        let task = tokio::spawn(async move {
            let _ = axum::serve(
                listener,
                app.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .with_graceful_shutdown(async {
                let _ = receive.await;
            })
            .await;
        });
        state.inner.phone_enabled.store(true, Ordering::Release);
        *current = Some(PhoneListener { shutdown, task });
    }
    Ok(())
}

async fn protect_request(State(state): State<AppState>, request: Request, next: Next) -> Response {
    let peer = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|p| p.0.ip());
    let Some(peer) = peer else {
        return StatusCode::FORBIDDEN.into_response();
    };
    if !security::is_private_client(peer) || (!peer.is_loopback() && !state.phone_enabled()) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if !state.inner.requests.allow(peer) {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let allowed_hosts = [
        format!("127.0.0.1:{}", state.inner.port),
        format!("localhost:{}", state.inner.port),
        format!("{}:{}", state.inner.host, state.inner.port),
    ];
    if !allowed_hosts.iter().any(|h| h == host) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if let Some(origin) = request.headers().get(header::ORIGIN) {
        let origin = origin.to_str().unwrap_or("");
        let local = matches!(
            origin,
            "http://tauri.localhost" | "https://tauri.localhost" | "tauri://localhost"
        );
        let dev = cfg!(debug_assertions)
            && matches!(origin, "http://localhost:1420" | "http://127.0.0.1:1420");
        let same = allowed_hosts
            .iter()
            .any(|h| origin == format!("http://{h}"));
        if !(local || dev || same) {
            return StatusCode::FORBIDDEN.into_response();
        }
    }
    if request.method() != Method::OPTIONS && request.uri().path() != "/health" {
        let path = request.uri().path();
        let token = path
            .strip_prefix("/pair/")
            .or_else(|| path.strip_prefix("/ws/"))
            .map(str::to_owned)
            .or_else(|| {
                url::form_urlencoded::parse(request.uri().query().unwrap_or("").as_bytes())
                    .find(|(key, _)| key == "token")
                    .map(|(_, value)| value.into_owned())
            });
        if token
            .as_deref()
            .is_none_or(|token| !state.verify_token(token))
        {
            return StatusCode::UNAUTHORIZED.into_response();
        }
    }
    let mut response = next.run(request).await;
    response.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response.headers_mut().insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
        .headers_mut()
        .insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    response
}

async fn pair_page(State(state): State<AppState>, Path(token): Path<String>) -> Response {
    if !state.verify_token(&token) {
        return (
            StatusCode::UNAUTHORIZED,
            Html("Gecersiz eslestirme kodu".to_owned()),
        )
            .into_response();
    }

    let nonce: String = Uuid::new_v4().simple().to_string();
    let html =
        mobile_dashboard_html(&token).replace("<script>", &format!("<script nonce=\"{nonce}\">"));
    let mut response = Html(html).into_response();
    let policy=format!("default-src 'none'; script-src 'nonce-{nonce}'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    response.headers_mut().insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_str(&policy).unwrap(),
    );
    response
}

fn mobile_dashboard_html(token: &str) -> String {
    r#"<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>DeskFlow Remote</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: radial-gradient(circle at 50% -10%, rgba(95,117,97,.35), transparent 36%), #101216;
      color: #f7f5f0;
    }
    main { min-height: 100vh; display: grid; grid-template-rows: auto auto 1fr; gap: 14px; padding: 16px; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .mark { width: 40px; height: 40px; display: grid; place-items: center; border-radius: 10px; background: #f7f5f0; color: #121417; font-weight: 900; }
    h1 { margin: 0; font-size: 16px; line-height: 1.1; }
    .sub { margin: 3px 0 0; color: rgba(247,245,240,.55); font-size: 12px; }
    .pill { border: 1px solid rgba(255,255,255,.12); border-radius: 999px; padding: 7px 10px; color: rgba(247,245,240,.74); font-size: 12px; white-space: nowrap; }
    .pill.ok { color: #9fb89d; border-color: rgba(159,184,157,.35); background: rgba(159,184,157,.1); }
    .pill.bad { color: #d58a6a; border-color: rgba(213,138,106,.35); background: rgba(213,138,106,.1); }
    .timer { border: 1px solid rgba(255,255,255,.12); border-radius: 18px; background: rgba(255,255,255,.055); padding: 22px 16px; text-align: center; box-shadow: 0 22px 80px rgba(0,0,0,.28); }
    .clock { font-size: clamp(58px, 18vw, 92px); font-weight: 800; letter-spacing: 0; font-variant-numeric: tabular-nums; line-height: 1; }
    .title { margin-top: 10px; color: rgba(247,245,240,.68); font-size: 14px; min-height: 20px; }
    .progress { height: 6px; margin-top: 18px; overflow: hidden; border-radius: 999px; background: rgba(247,245,240,.12); }
    .progress > span { display: block; height: 100%; width: 0%; border-radius: inherit; background: #9fb89d; transition: width .2s ease; }
    .panel { border: 1px solid rgba(255,255,255,.12); border-radius: 16px; background: rgba(18,20,23,.72); padding: 14px; }
    label { display: block; margin-bottom: 8px; color: rgba(247,245,240,.58); font-size: 12px; font-weight: 700; }
    select, textarea, input[type=file] { width: 100%; border: 1px solid rgba(255,255,255,.12); border-radius: 12px; background: rgba(255,255,255,.075); color: #f7f5f0; font: inherit; outline: none; }
    select { height: 48px; padding: 0 12px; }
    textarea { min-height: 96px; padding: 12px; resize: vertical; }
    input[type=file] { padding: 11px; }
    .controls { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 12px 0; }
    button { min-height: 48px; border: 0; border-radius: 12px; background: #f7f5f0; color: #121417; font: inherit; font-weight: 800; }
    button.secondary { border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.08); color: #f7f5f0; }
    button.success { background: #6f8c70; color: white; }
    button.danger { background: #b96f4a; color: white; }
    .toast { position: fixed; left: 16px; right: 16px; bottom: 16px; display: none; border-radius: 14px; background: #f7f5f0; color: #121417; padding: 12px 14px; font-weight: 800; box-shadow: 0 18px 60px rgba(0,0,0,.35); }
    .toast.show { display: block; }
    .hint { margin: 10px 0 0; color: rgba(247,245,240,.48); font-size: 12px; line-height: 1.45; }
  </style>
</head>
<body>
  <main>
    <header>
      <div class="brand"><div class="mark">DF</div><div><h1>DeskFlow Remote</h1><p class="sub">Telefon kontrol paneli</p></div></div>
      <span id="state" class="pill">baglaniyor</span>
    </header>
    <section class="timer"><div id="clock" class="clock">00:00</div><div id="title" class="title">PC odak seansi bekleniyor</div><div class="progress"><span id="progress"></span></div></section>
    <section class="panel">
      <label for="task">Odak blogu</label>
      <select id="task"></select>
      <div class="controls">
        <button id="start" class="success">Baslat</button>
        <button id="stop" class="danger">Bitir</button>
      </div>
      <button id="pause" class="secondary" style="width:100%; margin-bottom:14px;">Mola ver</button>
      <label for="note">Hizli not</label>
      <textarea id="note" placeholder="Hizli not veya fikir..."></textarea>
      <button id="sendNote" style="width:100%; margin:10px 0 16px;">Not Gonder</button>
      <label for="photo">Hata defteri fotografi</label>
      <input id="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment">
      <button id="sendPhoto" style="width:100%; margin-top:10px;">Fotograf Gonder</button>
      <p class="hint">Fotograf ve notlar yerel ag uzerinden PC'ye gider. Internet gerekmez.</p>
    </section>
  </main>
  <div id="toast" class="toast"></div>
  <script>
    const token = "__TOKEN__";
    const state = document.getElementById('state');
    const title = document.getElementById('title');
    const clock = document.getElementById('clock');
    const progress = document.getElementById('progress');
    const toast = document.getElementById('toast');
    const task = document.getElementById('task');
    const ws = new WebSocket(`ws://${location.host}/ws/${token}`);
    let elapsed = 0;
    let running = false;
    let activeTaskId = null;
    let targetSeconds = 25 * 60;
    function showToast(message) { toast.textContent = message; toast.classList.add('show'); setTimeout(() => toast.classList.remove('show'), 1800); }
    function setState(label, kind) { state.textContent = label; state.className = `pill ${kind || ''}`.trim(); }
    function selectedTask() { return task.options[task.selectedIndex]; }
    async function loadTasks() {
      try {
        const response = await fetch(`/api/tasks?token=${token}`);
        const tasks = await response.json();
        task.replaceChildren();
        tasks.forEach(item => {
          const option = document.createElement('option');
          option.value = item.id;
          option.textContent = item.subject ? `${item.title} - ${item.subject}` : item.title;
          option.dataset.title = item.title;
          option.dataset.minutes = String(item.plannedMinutes || 25);
          task.appendChild(option);
        });
        activeTaskId = task.value || null;
        targetSeconds = Number(selectedTask()?.dataset.minutes || 25) * 60;
        if (!activeTaskId) {
          const option = document.createElement('option');
          option.value = '';
          option.textContent = 'PC tarafinda odak blogu yok';
          task.appendChild(option);
        }
      } catch {
        showToast('Gorevler alinamadi');
      }
    }
    loadTasks();
    task.onchange = () => {
      activeTaskId = task.value || null;
      targetSeconds = Number(selectedTask()?.dataset.minutes || 25) * 60;
      title.textContent = selectedTask()?.dataset.title || 'PC odak seansi bekleniyor';
    };
    setInterval(() => {
      if (running) elapsed += 1;
      const m = String(Math.floor(elapsed / 60)).padStart(2, '0');
      const s = String(elapsed % 60).padStart(2, '0');
      clock.textContent = `${m}:${s}`;
      progress.style.width = `${Math.min(100, Math.round((elapsed / Math.max(targetSeconds, 1)) * 100))}%`;
    }, 1000);
    ws.onopen = () => setState('bagli', 'ok');
    ws.onclose = () => setState('koptu', 'bad');
    ws.onerror = () => setState('hata', 'bad');
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'timer_started') { title.textContent = data.title; elapsed = 0; running = true; showToast('Odak basladi'); }
      if (data.type === 'timer_stopped') { running = false; showToast('Oturum kaydedildi'); }
      if (data.type === 'timer_paused') { running = false; showToast('Mola modu'); }
      if (data.type === 'quick_note') showToast('Not PC tuvaline dustu');
      if (data.type === 'snapshot_created') showToast("Fotograf Hata Defteri'ne eklendi");
    };
    document.getElementById('start').onclick = async () => {
      activeTaskId = task.value;
      if (!activeTaskId) return showToast('Once bir odak blogu sec');
      elapsed = 0;
      running = true;
      title.textContent = selectedTask()?.dataset.title || 'Odak seansi';
      const response = await fetch(`/api/timer/start?token=${token}`, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ taskId: activeTaskId }) });
      showToast(response.ok ? 'Baslatildi' : 'Baslatilamadi');
    };
    document.getElementById('stop').onclick = async () => {
      if (!activeTaskId) return showToast('Aktif blok yok');
      running = false;
      const response = await fetch(`/api/timer/stop?token=${token}`, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ taskId: activeTaskId, elapsedSeconds: elapsed }) });
      showToast(response.ok ? 'Kaydedildi' : 'Kaydedilemedi');
    };
    document.getElementById('sendNote').onclick = async () => {
      const body = document.getElementById('note').value.trim();
      if (!body) return showToast('Not bos');
      const response = await fetch(`/api/notes?token=${token}`, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ body, taskId: activeTaskId }) });
      if (!response.ok) return showToast('Not gonderilemedi');
      document.getElementById('note').value = '';
      showToast('Not gonderildi');
    };
    document.getElementById('pause').onclick = () => { running = false; ws.send(JSON.stringify({ type:'timer_paused' })); showToast('Mola verildi'); };
    document.getElementById('sendPhoto').onclick = async () => {
      const button = document.getElementById('sendPhoto');
      const file = document.getElementById('photo').files[0];
      if (!file) return showToast('Fotograf sec');
      if (file.size > 10 * 1024 * 1024) return showToast('Fotograf 10 MB ustunde');
      const form = new FormData();
      form.append('image', file);
      const taskParam = activeTaskId ? `&taskId=${encodeURIComponent(activeTaskId)}` : '';
      button.disabled = true;
      button.textContent = 'Gonderiliyor...';
      try {
        const response = await fetch(`/api/snapshots?token=${token}${taskParam}`, { method:'POST', body: form });
        if (!response.ok) {
          if (response.status === 413) return showToast('Fotograf boyutu veya cozunurlugu cok buyuk');
          if (response.status === 415) return showToast('Yalnizca JPEG, PNG veya WebP gonderin');
          if (response.status === 429) return showToast('Biraz bekleyip tekrar deneyin');
          if (response.status === 401) return showToast('QR kodu yenile');
          return showToast(`Fotograf gonderilemedi (${response.status})`);
        }
        document.getElementById('photo').value = '';
        showToast('Fotograf gonderildi');
      } catch {
        showToast('PC baglantisi yok');
      } finally {
        button.disabled = false;
        button.textContent = 'Fotograf Gonder';
      }
    };
  </script>
</body>
</html>"#
    .replace("__TOKEN__", token)
}

async fn ws_handler(
    State(state): State<AppState>,
    Path(token): Path<String>,
    ws: WebSocketUpgrade,
) -> impl IntoResponse {
    if !state.verify_token(&token) {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    let Ok(permit) = state.inner.sockets.clone().try_acquire_owned() else {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    };
    let revision = state.inner.revocations.subscribe();
    ws.max_message_size(4096)
        .max_frame_size(4096)
        .on_upgrade(move |socket| async move {
            let _permit = permit;
            bridge_socket(socket, state, revision).await;
        })
}

async fn bridge_socket(
    mut socket: WebSocket,
    state: AppState,
    mut revision: tokio::sync::watch::Receiver<u64>,
) {
    let mut receiver = state.inner.events.subscribe();
    let mut frame_window = std::time::Instant::now();
    let mut frame_count = 0;

    loop {
        tokio::select! {
            _ = revision.changed() => {let _=socket.send(Message::Close(None)).await;break;}
            event = receiver.recv() => {
                match event {
                    Ok(event) => {
                        if let Ok(payload) = serde_json::to_string(&event) {
                            if socket.send(Message::Text(payload.into())).await.is_err() {
                                break;
                            }
                        }
                    }
                    Err(_) => break,
                }
            }
            inbound = socket.recv() => {
                match inbound {
                    Some(Ok(Message::Text(text))) => {
                        if frame_window.elapsed()>=StdDuration::from_secs(1) {frame_count=0;frame_window=std::time::Instant::now();}
                        frame_count+=1;
                        if frame_count>10 {break;}
                        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) {
                            if value.get("type").and_then(|item| item.as_str()) == Some("timer_paused") {
                                let _ = state.inner.events.send(MobileEvent::TimerPaused {
                                    task_id: None,
                                    elapsed_seconds: 0,
                                });
                            }
                        }
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => {}
                }
            }
        }
    }
}

fn current_week_context() -> (String, i64) {
    let today = Utc::now().date_naive();
    let day_index = today.weekday().num_days_from_monday() as i64;
    let week_start = today - Duration::days(day_index);
    (week_start.format("%Y-%m-%d").to_string(), day_index)
}

async fn mobile_tasks(
    State(state): State<AppState>,
    Query(query): Query<TokenQuery>,
) -> impl IntoResponse {
    if query
        .token
        .as_deref()
        .is_none_or(|token| !state.verify_token(token))
    {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    match sqlx::query_as::<_, Task>(
        r#"
        SELECT id,
               title,
               subject,
               status,
               planned_minutes,
               actual_minutes,
               energy,
               starts_at,
               ends_at,
               color
        FROM tasks
        WHERE status != 'archived'
        ORDER BY created_at ASC
        "#,
    )
    .fetch_all(&state.inner.db)
    .await
    {
        Ok(tasks) => Json(tasks).into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

async fn start_remote_timer(
    State(state): State<AppState>,
    Query(query): Query<TokenQuery>,
    Json(payload): Json<TimerPayload>,
) -> impl IntoResponse {
    if query
        .token
        .as_deref()
        .is_none_or(|token| !state.verify_token(token))
    {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    if sqlx::query(
        "UPDATE tasks SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ?1",
    )
    .bind(&payload.task_id)
    .execute(&state.inner.db)
    .await
    .is_err()
    {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }

    if sqlx::query(
        r#"
        UPDATE canvas_nodes
        SET metadata = json_set(metadata, '$.status', 'active'),
            updated_at = CURRENT_TIMESTAMP
        WHERE task_id = ?1 AND kind = 'task'
        "#,
    )
    .bind(&payload.task_id)
    .execute(&state.inner.db)
    .await
    .is_err()
    {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }

    let title = sqlx::query_as::<_, (String,)>("SELECT title FROM tasks WHERE id = ?")
        .bind(&payload.task_id)
        .fetch_one(&state.inner.db)
        .await
        .map(|row| row.0)
        .unwrap_or_else(|_| "Odak seansi".to_owned());

    let _ = state.inner.events.send(MobileEvent::TimerStarted {
        task_id: payload.task_id,
        title,
        started_at: Utc::now(),
    });

    StatusCode::ACCEPTED.into_response()
}

async fn stop_remote_timer(
    State(state): State<AppState>,
    Query(query): Query<TokenQuery>,
    Json(payload): Json<TimerPayload>,
) -> impl IntoResponse {
    if query
        .token
        .as_deref()
        .is_none_or(|token| !state.verify_token(token))
    {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    let elapsed_seconds = payload.elapsed_seconds.unwrap_or_default();
    if !(0..=86400).contains(&elapsed_seconds) {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let minutes = (elapsed_seconds as f64 / 60.0).ceil() as i64;

    if sqlx::query(
        r#"
        UPDATE tasks
        SET status = 'planned',
            actual_minutes = actual_minutes + ?2,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?1
        "#,
    )
    .bind(&payload.task_id)
    .bind(minutes)
    .execute(&state.inner.db)
    .await
    .is_err()
    {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }

    if sqlx::query(
        r#"
        UPDATE canvas_nodes
        SET metadata = json_set(
                json_set(metadata, '$.status', 'planned'),
                '$.actualMinutes',
                (SELECT actual_minutes FROM tasks WHERE id = ?1)
            ),
            updated_at = CURRENT_TIMESTAMP
        WHERE task_id = ?1 AND kind = 'task'
        "#,
    )
    .bind(&payload.task_id)
    .execute(&state.inner.db)
    .await
    .is_err()
    {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }

    if sqlx::query(
        r#"
        INSERT INTO study_sessions (id, task_id, started_at, ended_at, duration_seconds, mode)
        VALUES (?1, ?2, datetime('now', ?3 || ' seconds'), CURRENT_TIMESTAMP, ?4, 'stopwatch')
        "#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&payload.task_id)
    .bind(-elapsed_seconds)
    .bind(elapsed_seconds)
    .execute(&state.inner.db)
    .await
    .is_err()
    {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }

    let _ = state.inner.events.send(MobileEvent::TimerStopped {
        task_id: Some(payload.task_id),
        elapsed_seconds,
    });

    StatusCode::ACCEPTED.into_response()
}

async fn create_note(
    State(state): State<AppState>,
    Query(query): Query<TokenQuery>,
    Json(payload): Json<QuickNotePayload>,
) -> impl IntoResponse {
    if payload.body.trim().is_empty() || payload.body.chars().count() > 4000 {
        return StatusCode::BAD_REQUEST.into_response();
    }
    if query
        .token
        .as_deref()
        .is_none_or(|token| !state.verify_token(token))
    {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    let id = Uuid::new_v4().to_string();
    let created_at = Utc::now();
    let (week_start, day_index) = current_week_context();
    let insert_result = sqlx::query(
        r#"
        INSERT INTO canvas_nodes
            (id, kind, task_id, week_start, day_index, title, body, x, y, color, metadata, created_at)
        VALUES
            (?1, 'note', ?2, ?3, ?4, 'Telefon Notu', ?5, 120, 160, '#b9d7df', ?6, ?7)
        "#,
    )
    .bind(&id)
    .bind(&payload.task_id)
    .bind(&week_start)
    .bind(day_index)
    .bind(&payload.body)
    .bind(serde_json::json!({ "source": "mobile-web" }).to_string())
    .bind(created_at)
    .execute(&state.inner.db)
    .await;

    if insert_result.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }

    let _ = state.inner.events.send(MobileEvent::QuickNote {
        id,
        body: payload.body,
        created_at,
    });

    StatusCode::CREATED.into_response()
}

async fn upload_snapshot(
    State(state): State<AppState>,
    Query(query): Query<TokenQuery>,
    mut multipart: Multipart,
) -> impl IntoResponse {
    if query
        .token
        .as_deref()
        .is_none_or(|token| !state.verify_token(token))
    {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    let id = Uuid::new_v4().to_string();
    let created_at = Utc::now();
    let task_id = query.task_id.filter(|value| !value.trim().is_empty());
    let snapshots_dir = state.inner.data_dir.join("snapshots");

    if tokio::fs::create_dir_all(&snapshots_dir).await.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }

    while let Ok(Some(field)) = multipart.next_field().await {
        if field.name() != Some("image") {
            continue;
        }

        let Ok(_job) = state.inner.image_jobs.clone().try_acquire_owned() else {
            return StatusCode::TOO_MANY_REQUESTS.into_response();
        };
        let mut bytes = Vec::new();
        let mut field = field;
        loop {
            match field.chunk().await {
                Ok(Some(chunk)) => {
                    if bytes.len().saturating_add(chunk.len()) > MAX_UPLOAD_BYTES {
                        return StatusCode::PAYLOAD_TOO_LARGE.into_response();
                    }
                    bytes.extend_from_slice(&chunk);
                }
                Ok(None) => break,
                Err(_) => return StatusCode::BAD_REQUEST.into_response(),
            }
        }
        let safe =
            match tokio::task::spawn_blocking(move || security::normalize_image(&bytes)).await {
                Ok(Ok(image)) => image,
                Ok(Err(ImageRejection::TooLarge)) => {
                    return StatusCode::PAYLOAD_TOO_LARGE.into_response()
                }
                Ok(Err(ImageRejection::Unsupported)) => {
                    return StatusCode::UNSUPPORTED_MEDIA_TYPE.into_response()
                }
                _ => return StatusCode::BAD_REQUEST.into_response(),
            };
        let path = snapshots_dir.join(format!("{id}.{}", safe.extension));
        let _storage = state.inner.storage_lock.write().await;
        let mut file = match tokio::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .await
        {
            Ok(file) => file,
            Err(_) => return StatusCode::INTERNAL_SERVER_ERROR.into_response(),
        };
        if file.write_all(&safe.bytes).await.is_err() {
            drop(file);
            let _ = tokio::fs::remove_file(&path).await;
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }
        drop(file);

        let path_string = path.to_string_lossy().to_string();
        let mut tx = match state.inner.db.begin().await {
            Ok(tx) => tx,
            Err(_) => return StatusCode::INTERNAL_SERVER_ERROR.into_response(),
        };
        let (fallback_week_start, fallback_day_index) = current_week_context();
        let placement = if let Some(task_id) = task_id.as_ref() {
            sqlx::query_as::<_, (Option<String>, Option<i64>, f64, f64)>(
                r#"
                SELECT week_start, day_index, x, y
                FROM canvas_nodes
                WHERE task_id = ?1 AND kind = 'task'
                ORDER BY updated_at DESC
                LIMIT 1
                "#,
            )
            .bind(task_id)
            .fetch_optional(&mut *tx)
            .await
            .ok()
            .flatten()
        } else {
            None
        };
        let (week_start, day_index, node_x, node_y) = placement
            .map(|(week, day, x, y)| {
                (
                    week.unwrap_or_else(|| fallback_week_start.clone()),
                    day.unwrap_or(fallback_day_index),
                    x,
                    y + 172.0,
                )
            })
            .unwrap_or_else(|| {
                (
                    fallback_week_start,
                    fallback_day_index,
                    fallback_day_index as f64 * 316.0 + 24.0,
                    220.0,
                )
            });
        let task_title = if let Some(task_id) = task_id.as_ref() {
            sqlx::query_as::<_, (String,)>("SELECT title FROM tasks WHERE id = ?1")
                .bind(task_id)
                .fetch_optional(&mut *tx)
                .await
                .ok()
                .flatten()
                .map(|row| row.0)
        } else {
            None
        };
        let node_title = task_title
            .as_ref()
            .map(|title| format!("Hata Defteri: {title}"))
            .unwrap_or_else(|| "Hata Defteri".to_owned());
        let metadata = serde_json::json!({
            "snapshotId": id,
            "localPath": path_string,
            "source": "mobile-web",
            "linkedTaskId": task_id.as_deref()
        })
        .to_string();

        let snapshot_result = sqlx::query(
            r#"
            INSERT INTO question_snapshots (id, task_id, local_path, captured_at, source_device, review_state)
            VALUES (?1, ?2, ?3, ?4, 'mobile-web', 'inbox')
            "#,
        )
        .bind(&id)
        .bind(&task_id)
        .bind(&path_string)
        .bind(created_at)
        .execute(&mut *tx)
        .await;

        if snapshot_result.is_err() {
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }

        let node_result = sqlx::query(
            r#"
            INSERT INTO canvas_nodes
                (id, kind, task_id, week_start, day_index, title, body, x, y, width, height, color, metadata, created_at)
            VALUES
                (?1, 'snapshot', ?2, ?3, ?4, ?5, ?6, ?7, ?8, 260, 210, '#b96f4a', ?9, ?10)
            "#,
        )
        .bind(&id)
        .bind(&task_id)
        .bind(&week_start)
        .bind(day_index)
        .bind(&node_title)
        .bind(&path_string)
        .bind(node_x)
        .bind(node_y)
        .bind(metadata)
        .bind(created_at)
        .execute(&mut *tx)
        .await;

        if node_result.is_err() || tx.commit().await.is_err() {
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }

        let _ = state.inner.events.send(MobileEvent::SnapshotCreated {
            id: id.clone(),
            task_id,
            path: format!("/api/snapshots/{id}/image?token={}", state.token()),
            week_start,
            day_index,
            created_at,
        });

        return StatusCode::CREATED.into_response();
    }

    StatusCode::BAD_REQUEST.into_response()
}

async fn snapshot_image(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(query): Query<TokenQuery>,
) -> Response {
    if query
        .token
        .as_deref()
        .is_none_or(|token| !state.verify_token(token))
    {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    let path_string = match sqlx::query_as::<_, (String,)>(
        "SELECT local_path FROM question_snapshots WHERE id = ?1",
    )
    .bind(&id)
    .fetch_optional(&state.inner.db)
    .await
    {
        Ok(Some(row)) => row.0,
        Ok(None) => return StatusCode::NOT_FOUND.into_response(),
        Err(_) => return StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    };

    let path = std::path::PathBuf::from(&path_string);
    let snapshots_dir = state.inner.data_dir.join("snapshots");

    let canonical_file = match path.canonicalize() {
        Ok(path) => path,
        Err(_) => return StatusCode::NOT_FOUND.into_response(),
    };
    let canonical_dir = match snapshots_dir.canonicalize() {
        Ok(path) => path,
        Err(_) => return StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    };
    if !canonical_file.starts_with(canonical_dir) {
        return StatusCode::FORBIDDEN.into_response();
    }

    let length = match tokio::fs::metadata(&canonical_file).await {
        Ok(meta) if meta.is_file() => meta.len(),
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    if length > security::MAX_STORED_BYTES as u64 {
        return StatusCode::PAYLOAD_TOO_LARGE.into_response();
    }
    let bytes = match tokio::fs::read(&canonical_file).await {
        Ok(bytes) if bytes.len() <= security::MAX_STORED_BYTES => bytes,
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    let Some(content_type) = security::image_content_type(&bytes) else {
        return StatusCode::UNSUPPORTED_MEDIA_TYPE.into_response();
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CACHE_CONTROL, "no-store")
        .header(
            header::CONTENT_SECURITY_POLICY,
            "default-src 'none'; sandbox",
        )
        .header(header::CONTENT_DISPOSITION, "inline")
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}
