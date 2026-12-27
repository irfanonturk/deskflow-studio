use chrono::{Duration, Utc};
use serde_json::Value;
use tauri::{Manager, PhysicalPosition, Position, State};
use uuid::Uuid;

use crate::models::{
    CanvasEdgeRecord, CanvasNodeRecord, MobileEvent, PairingInfo, QuestionSnapshot, SettingRecord,
    SpacedReview, StudySession, Task, WeeklyDayReport, WeeklyReport,
};
use crate::state::AppState;

fn snapshot_image_url(state: &AppState, snapshot_id: &str) -> String {
    format!(
        "http://127.0.0.1:{}/api/snapshots/{}/image?token={}",
        state.inner.port,
        snapshot_id,
        state.token()
    )
}

fn rewrite_snapshot_node_paths(state: &AppState, record: &mut CanvasNodeRecord) {
    if record.kind != "snapshot" {
        return;
    }

    let url = snapshot_image_url(state, &record.id);
    record.body = Some(url.clone());

    if let Ok(mut metadata) = serde_json::from_str::<Value>(&record.metadata) {
        if let Some(object) = metadata.as_object_mut() {
            object.insert("localPath".to_owned(), Value::String(url));
            record.metadata = metadata.to_string();
        }
    }
}

async fn refresh_snapshot_next_review(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    snapshot_id: &str,
) -> Result<(), String> {
    let next_review = sqlx::query_as::<_, (Option<String>,)>(
        r#"
        SELECT MIN(scheduled_for)
        FROM spaced_repetition_reviews
        WHERE snapshot_id = ?1
          AND completed_at IS NULL
        "#,
    )
    .bind(&snapshot_id)
    .fetch_one(&mut **tx)
    .await
    .map_err(|error| error.to_string())?
    .0;

    sqlx::query(
        r#"
        UPDATE question_snapshots
        SET next_review_at = ?2
        WHERE id = ?1
        "#,
    )
    .bind(&snapshot_id)
    .bind(next_review)
    .execute(&mut **tx)
    .await
    .map_err(|error| error.to_string())?;

    Ok(())
}

async fn schedule_snapshot_reviews(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    snapshot_id: &str,
) -> Result<(), String> {
    let task_id = sqlx::query_as::<_, (Option<String>,)>(
        "SELECT task_id FROM question_snapshots WHERE id = ?1",
    )
    .bind(snapshot_id)
    .fetch_one(&mut **tx)
    .await
    .map_err(|error| error.to_string())?
    .0;

    let Some(task_id) = task_id else {
        return Ok(());
    };

    for interval_days in [1_i64, 3, 7] {
        let scheduled_for = (Utc::now() + Duration::days(interval_days))
            .date_naive()
            .to_string();
        sqlx::query(
            r#"
            INSERT INTO spaced_repetition_reviews
                (id, task_id, snapshot_id, interval_days, scheduled_for)
            SELECT ?1, ?2, ?3, ?4, ?5
            WHERE NOT EXISTS (
                SELECT 1
                FROM spaced_repetition_reviews
                WHERE snapshot_id = ?3
                  AND interval_days = ?4
            )
            "#,
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&task_id)
        .bind(snapshot_id)
        .bind(interval_days)
        .bind(scheduled_for)
        .execute(&mut **tx)
        .await
        .map_err(|error| error.to_string())?;
    }

    refresh_snapshot_next_review(tx, snapshot_id).await
}

#[tauri::command]
pub async fn get_pairing_info(state: State<'_, AppState>) -> Result<PairingInfo, String> {
    Ok(PairingInfo {
        lan_enabled: state.phone_enabled(),
        host: state.inner.host.clone(),
        port: state.inner.port,
        token: state.token(),
        dashboard_url: state.dashboard_url(),
    })
}

#[tauri::command]
pub async fn set_phone_access(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<PairingInfo, String> {
    crate::lan::set_phone_access(&state, enabled)
        .await
        .map_err(|e| e.to_string())?;
    get_pairing_info(state).await
}

#[tauri::command]
pub async fn list_tasks(state: State<'_, AppState>) -> Result<Vec<Task>, String> {
    sqlx::query_as::<_, Task>(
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
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn list_task_sessions(
    state: State<'_, AppState>,
    task_id: String,
) -> Result<Vec<StudySession>, String> {
    sqlx::query_as::<_, StudySession>(
        r#"
        SELECT id,
               task_id,
               started_at,
               ended_at,
               duration_seconds,
               mode
        FROM study_sessions
        WHERE task_id = ?1
        ORDER BY started_at DESC
        LIMIT 20
        "#,
    )
    .bind(task_id)
    .fetch_all(&state.inner.db)
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn list_settings(state: State<'_, AppState>) -> Result<Vec<SettingRecord>, String> {
    sqlx::query_as::<_, SettingRecord>(
        r#"
        SELECT key,
               value,
               value_type
        FROM settings
        ORDER BY key ASC
        "#,
    )
    .fetch_all(&state.inner.db)
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn update_setting(
    state: State<'_, AppState>,
    key: String,
    value: String,
    value_type: String,
) -> Result<(), String> {
    if !matches!(
        key.as_str(),
        "timer.default_focus_minutes"
            | "timer.default_break_minutes"
            | "health.eye_break_enabled"
            | "health.water_reminder_minutes"
            | "lan.port"
            | "audio.default_ambience"
            | "audio.ambience_volume"
    ) {
        return Err("unsupported setting key".to_owned());
    }

    if !matches!(
        value_type.as_str(),
        "json" | "string" | "number" | "boolean"
    ) {
        return Err("unsupported setting value type".to_owned());
    }

    sqlx::query(
        r#"
        INSERT INTO settings (key, value, value_type, updated_at)
        VALUES (?1, ?2, ?3, CURRENT_TIMESTAMP)
        ON CONFLICT(key) DO UPDATE SET
            value = excluded.value,
            value_type = excluded.value_type,
            updated_at = CURRENT_TIMESTAMP
        "#,
    )
    .bind(key)
    .bind(value)
    .bind(value_type)
    .execute(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    Ok(())
}

#[tauri::command]
pub async fn get_weekly_report(
    state: State<'_, AppState>,
    week_start: String,
) -> Result<WeeklyReport, String> {
    let task_totals: (i64, i64, i64, i64) = sqlx::query_as(
        r#"
        SELECT COALESCE(SUM(tasks.planned_minutes), 0) AS planned_minutes,
               COALESCE(SUM(tasks.actual_minutes), 0) AS actual_minutes,
               COUNT(tasks.id) AS total_tasks,
               COALESCE(SUM(CASE WHEN tasks.status = 'done' THEN 1 ELSE 0 END), 0) AS completed_tasks
        FROM canvas_nodes
        INNER JOIN tasks ON tasks.id = canvas_nodes.task_id
        WHERE canvas_nodes.kind = 'task'
          AND canvas_nodes.week_start = ?1
          AND tasks.status != 'archived'
        "#,
    )
    .bind(&week_start)
    .fetch_one(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    let focus_seconds: (i64,) = sqlx::query_as(
        r#"
        SELECT COALESCE(SUM(duration_seconds), 0)
        FROM study_sessions
        WHERE started_at >= ?1
          AND started_at < date(?1, '+7 days')
        "#,
    )
    .bind(&week_start)
    .fetch_one(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    let snapshot_totals: (i64, i64) = sqlx::query_as(
        r#"
        SELECT COUNT(id) AS snapshot_count,
               COALESCE(SUM(CASE WHEN review_state = 'resolved' THEN 1 ELSE 0 END), 0) AS resolved_snapshot_count
        FROM question_snapshots
        WHERE captured_at >= ?1
          AND captured_at < date(?1, '+7 days')
          AND review_state != 'archived'
        "#,
    )
    .bind(&week_start)
    .fetch_one(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    let completed_review_count: (i64,) = sqlx::query_as(
        r#"
        SELECT COUNT(id)
        FROM spaced_repetition_reviews
        WHERE completed_at >= ?1
          AND completed_at < date(?1, '+7 days')
        "#,
    )
    .bind(&week_start)
    .fetch_one(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    let task_days: Vec<(i64, i64, i64, i64, i64)> = sqlx::query_as(
        r#"
        SELECT COALESCE(canvas_nodes.day_index, 0) AS day_index,
               COALESCE(SUM(tasks.planned_minutes), 0) AS planned_minutes,
               COALESCE(SUM(tasks.actual_minutes), 0) AS actual_minutes,
               COUNT(tasks.id) AS total_tasks,
               COALESCE(SUM(CASE WHEN tasks.status = 'done' THEN 1 ELSE 0 END), 0) AS completed_tasks
        FROM canvas_nodes
        INNER JOIN tasks ON tasks.id = canvas_nodes.task_id
        WHERE canvas_nodes.kind = 'task'
          AND canvas_nodes.week_start = ?1
          AND tasks.status != 'archived'
        GROUP BY canvas_nodes.day_index
        "#,
    )
    .bind(&week_start)
    .fetch_all(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    let session_days: Vec<(i64, i64)> = sqlx::query_as(
        r#"
        SELECT CAST(((CAST(strftime('%w', started_at) AS INTEGER) + 6) % 7) AS INTEGER) AS day_index,
               COALESCE(SUM(duration_seconds), 0) AS session_seconds
        FROM study_sessions
        WHERE started_at >= ?1
          AND started_at < date(?1, '+7 days')
        GROUP BY day_index
        "#,
    )
    .bind(&week_start)
    .fetch_all(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    let mut days = (0..7)
        .map(|day_index| WeeklyDayReport {
            day_index,
            planned_minutes: 0,
            actual_minutes: 0,
            total_tasks: 0,
            completed_tasks: 0,
            session_seconds: 0,
        })
        .collect::<Vec<_>>();

    for (day_index, planned_minutes, actual_minutes, total_tasks, completed_tasks) in task_days {
        if let Some(day) = days.get_mut(day_index as usize) {
            day.planned_minutes = planned_minutes;
            day.actual_minutes = actual_minutes;
            day.total_tasks = total_tasks;
            day.completed_tasks = completed_tasks;
        }
    }

    for (day_index, session_seconds) in session_days {
        if let Some(day) = days.get_mut(day_index as usize) {
            day.session_seconds = session_seconds;
        }
    }

    Ok(WeeklyReport {
        week_start,
        planned_minutes: task_totals.0,
        actual_minutes: task_totals.1,
        total_tasks: task_totals.2,
        completed_tasks: task_totals.3,
        focus_seconds: focus_seconds.0,
        snapshot_count: snapshot_totals.0,
        resolved_snapshot_count: snapshot_totals.1,
        completed_review_count: completed_review_count.0,
        days,
    })
}

#[tauri::command]
pub async fn create_quick_task(
    state: State<'_, AppState>,
    title: String,
    subject: Option<String>,
    planned_minutes: i64,
    energy: String,
    color: String,
) -> Result<String, String> {
    let id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"
        INSERT INTO tasks (id, title, subject, planned_minutes, actual_minutes, energy, color)
        VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6)
        "#,
    )
    .bind(&id)
    .bind(&title)
    .bind(&subject)
    .bind(planned_minutes)
    .bind(&energy)
    .bind(&color)
    .execute(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    Ok(id)
}

#[tauri::command]
pub async fn create_sample_snapshot(
    state: State<'_, AppState>,
    task_id: Option<String>,
) -> Result<String, String> {
    let id = Uuid::new_v4().to_string();
    let created_at = Utc::now();
    let snapshots_dir = state.inner.data_dir.join("snapshots");
    tokio::fs::create_dir_all(&snapshots_dir)
        .await
        .map_err(|e| e.to_string())?;
    let path = snapshots_dir.join(format!("{id}.png"));
    let bytes = crate::security::sample_image().map_err(|e| e.to_string())?;
    let _storage = state.inner.storage_lock.write().await;
    tokio::fs::write(&path, bytes)
        .await
        .map_err(|e| e.to_string())?;

    let task_id = task_id.filter(|value| !value.trim().is_empty());
    let placement = if let Some(task_id) = task_id.as_ref() {
        sqlx::query_as::<_, (Option<String>, Option<i64>, f64, f64, String)>(
            r#"
            SELECT canvas_nodes.week_start,
                   canvas_nodes.day_index,
                   canvas_nodes.x,
                   canvas_nodes.y,
                   tasks.title
            FROM canvas_nodes
            INNER JOIN tasks ON tasks.id = canvas_nodes.task_id
            WHERE canvas_nodes.task_id = ?1
              AND canvas_nodes.kind = 'task'
            ORDER BY canvas_nodes.updated_at DESC
            LIMIT 1
            "#,
        )
        .bind(task_id)
        .fetch_optional(&state.inner.db)
        .await
        .map_err(|error| error.to_string())?
    } else {
        None
    };
    let current_week_start: (String,) =
        sqlx::query_as("SELECT date('now', 'localtime', 'weekday 0', '-6 days')")
            .fetch_one(&state.inner.db)
            .await
            .map_err(|error| error.to_string())?;
    let current_day_index: (i64,) = sqlx::query_as(
        "SELECT CAST(((CAST(strftime('%w', 'now', 'localtime') AS INTEGER) + 6) % 7) AS INTEGER)",
    )
    .fetch_one(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;
    let (week_start, day_index, x, y, task_title) = placement
        .map(|(week_start, day_index, x, y, title)| {
            (
                week_start.unwrap_or_else(|| current_week_start.0.clone()),
                day_index.unwrap_or(current_day_index.0),
                x,
                y + 172.0,
                Some(title),
            )
        })
        .unwrap_or_else(|| {
            (
                current_week_start.0,
                current_day_index.0,
                current_day_index.0 as f64 * 316.0 + 24.0,
                220.0,
                None,
            )
        });
    let path_string = path.to_string_lossy().to_string();
    let metadata = serde_json::json!({
        "snapshotId": id,
        "localPath": path_string,
        "source": "sample",
        "linkedTaskId": task_id.as_deref()
    })
    .to_string();
    let title = task_title
        .as_ref()
        .map(|title| format!("Hata Defteri: {title}"))
        .unwrap_or_else(|| "Ornek Hata Defteri".to_owned());

    let mut tx = state
        .inner
        .db
        .begin()
        .await
        .map_err(|error| error.to_string())?;
    sqlx::query(
        r#"
        INSERT INTO question_snapshots (id, task_id, local_path, caption, captured_at, source_device, review_state)
        VALUES (?1, ?2, ?3, 'Ilk kullanim icin ornek hata karti.', ?4, 'sample', 'inbox')
        "#,
    )
    .bind(&id)
    .bind(&task_id)
    .bind(&path_string)
    .bind(created_at)
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    sqlx::query(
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
    .bind(&title)
    .bind(&path_string)
    .bind(x)
    .bind(y)
    .bind(metadata)
    .bind(created_at)
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    tx.commit().await.map_err(|error| error.to_string())?;
    Ok(id)
}

#[tauri::command]
pub async fn create_planned_task(
    state: State<'_, AppState>,
    title: String,
    subject: Option<String>,
    planned_minutes: i64,
    energy: String,
    color: String,
    week_start: String,
    day_index: i64,
    starts_at: String,
    ends_at: String,
    x: f64,
    y: f64,
    height: f64,
) -> Result<String, String> {
    let task_id = Uuid::new_v4().to_string();
    let node_id = Uuid::new_v4().to_string();

    let mut tx = state
        .inner
        .db
        .begin()
        .await
        .map_err(|error| error.to_string())?;

    sqlx::query(
        r#"
        INSERT INTO tasks (id, title, subject, planned_minutes, actual_minutes, energy, starts_at, ends_at, color)
        VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6, ?7, ?8)
        "#,
    )
    .bind(&task_id)
    .bind(&title)
    .bind(&subject)
    .bind(planned_minutes)
    .bind(&energy)
    .bind(&starts_at)
    .bind(&ends_at)
    .bind(&color)
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    sqlx::query(
        r#"
        INSERT INTO canvas_nodes
            (id, kind, task_id, week_start, day_index, title, body, x, y, width, height, color, metadata)
        VALUES
            (?1, 'task', ?2, ?3, ?4, ?5, ?6, ?7, ?8, 308, ?9, ?10, ?11)
        "#,
    )
    .bind(&node_id)
    .bind(&task_id)
    .bind(&week_start)
    .bind(day_index)
    .bind(&title)
    .bind(&subject)
    .bind(x)
    .bind(y)
    .bind(height)
    .bind(&color)
    .bind(format!(
        r#"{{"plannedMinutes":{},"actualMinutes":0,"energy":"{}","status":"planned","startsAt":"{}","endsAt":"{}"}}"#,
        planned_minutes, energy, starts_at, ends_at
    ))
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    tx.commit().await.map_err(|error| error.to_string())?;
    Ok(task_id)
}

#[tauri::command]
pub async fn update_task(
    state: State<'_, AppState>,
    task_id: String,
    title: String,
    subject: Option<String>,
    planned_minutes: i64,
    energy: String,
    color: String,
    week_start: String,
    day_index: i64,
    starts_at: String,
    ends_at: String,
    x: f64,
    y: f64,
    height: f64,
) -> Result<(), String> {
    let mut tx = state
        .inner
        .db
        .begin()
        .await
        .map_err(|error| error.to_string())?;

    sqlx::query(
        r#"
        UPDATE tasks
        SET title = ?2,
            subject = ?3,
            planned_minutes = ?4,
            energy = ?5,
            color = ?6,
            starts_at = ?7,
            ends_at = ?8,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?1
        "#,
    )
    .bind(&task_id)
    .bind(&title)
    .bind(&subject)
    .bind(planned_minutes)
    .bind(&energy)
    .bind(&color)
    .bind(&starts_at)
    .bind(&ends_at)
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    let task: Task = sqlx::query_as(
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
        WHERE id = ?1
        "#,
    )
    .bind(&task_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    sqlx::query(
        r#"
        UPDATE canvas_nodes
        SET title = ?2,
            body = ?3,
            color = ?4,
            week_start = ?5,
            day_index = ?6,
            x = ?7,
            y = ?8,
            height = ?9,
            metadata = ?10,
            updated_at = CURRENT_TIMESTAMP
        WHERE task_id = ?1 AND kind = 'task'
        "#,
    )
    .bind(&task_id)
    .bind(&task.title)
    .bind(&task.subject)
    .bind(&task.color)
    .bind(&week_start)
    .bind(day_index)
    .bind(x)
    .bind(y)
    .bind(height)
    .bind(format!(
        r#"{{"plannedMinutes":{},"actualMinutes":{},"energy":"{}","status":"{}","startsAt":"{}","endsAt":"{}"}}"#,
        task.planned_minutes, task.actual_minutes, task.energy, task.status, starts_at, ends_at
    ))
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    tx.commit().await.map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn set_task_status(
    state: State<'_, AppState>,
    task_id: String,
    status: String,
) -> Result<(), String> {
    if !matches!(
        status.as_str(),
        "planned" | "active" | "paused" | "done" | "archived"
    ) {
        return Err("unsupported task status".to_owned());
    }

    let mut tx = state
        .inner
        .db
        .begin()
        .await
        .map_err(|error| error.to_string())?;

    sqlx::query(
        r#"
        UPDATE tasks
        SET status = ?2,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?1
        "#,
    )
    .bind(&task_id)
    .bind(&status)
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    sqlx::query(
        r#"
        UPDATE canvas_nodes
        SET metadata = json_set(metadata, '$.status', ?2),
            updated_at = CURRENT_TIMESTAMP
        WHERE task_id = ?1 AND kind = 'task'
        "#,
    )
    .bind(&task_id)
    .bind(&status)
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    tx.commit().await.map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn archive_task(state: State<'_, AppState>, task_id: String) -> Result<(), String> {
    set_task_status(state, task_id, "archived".to_owned()).await
}

#[tauri::command]
pub async fn list_canvas_nodes(
    state: State<'_, AppState>,
    week_start: String,
) -> Result<Vec<CanvasNodeRecord>, String> {
    let mut records = sqlx::query_as::<_, CanvasNodeRecord>(
        r#"
        SELECT id,
               kind,
               task_id,
               week_start,
               day_index,
               title,
               body,
               x,
               y,
               width,
               height,
               color,
               metadata
        FROM canvas_nodes
        WHERE (week_start = ?1 OR week_start IS NULL)
          AND NOT (
            kind = 'snapshot'
            AND EXISTS (
              SELECT 1
              FROM question_snapshots
              WHERE question_snapshots.id = canvas_nodes.id
                AND question_snapshots.review_state = 'archived'
            )
          )
        ORDER BY created_at ASC
        "#,
    )
    .bind(week_start)
    .fetch_all(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    for record in &mut records {
        rewrite_snapshot_node_paths(&state, record);
    }

    Ok(records)
}

#[tauri::command]
pub async fn list_canvas_edges(
    state: State<'_, AppState>,
    week_start: String,
) -> Result<Vec<CanvasEdgeRecord>, String> {
    sqlx::query_as::<_, CanvasEdgeRecord>(
        r#"
        SELECT canvas_edges.id,
               canvas_edges.source_node_id,
               canvas_edges.target_node_id,
               canvas_edges.kind,
               canvas_edges.metadata
        FROM canvas_edges
        INNER JOIN canvas_nodes AS source_nodes ON source_nodes.id = canvas_edges.source_node_id
        INNER JOIN canvas_nodes AS target_nodes ON target_nodes.id = canvas_edges.target_node_id
        WHERE (source_nodes.week_start = ?1 OR source_nodes.week_start IS NULL)
          AND (target_nodes.week_start = ?1 OR target_nodes.week_start IS NULL)
        ORDER BY canvas_edges.created_at ASC
        "#,
    )
    .bind(week_start)
    .fetch_all(&state.inner.db)
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn create_canvas_edge(
    state: State<'_, AppState>,
    source_node_id: String,
    target_node_id: String,
    kind: Option<String>,
) -> Result<String, String> {
    if source_node_id == target_node_id {
        return Err("source and target cannot be the same".to_owned());
    }

    let edge_kind = kind.unwrap_or_else(|| "dependency".to_owned());
    let existing = sqlx::query_as::<_, (String,)>(
        r#"
        SELECT id
        FROM canvas_edges
        WHERE source_node_id = ?1
          AND target_node_id = ?2
        LIMIT 1
        "#,
    )
    .bind(&source_node_id)
    .bind(&target_node_id)
    .fetch_optional(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    if let Some((id,)) = existing {
        return Ok(id);
    }

    let edge_id = Uuid::new_v4().to_string();
    sqlx::query(
        r#"
        INSERT INTO canvas_edges (
            id,
            source_node_id,
            target_node_id,
            kind,
            metadata
        )
        VALUES (?1, ?2, ?3, ?4, '{}')
        "#,
    )
    .bind(&edge_id)
    .bind(source_node_id)
    .bind(target_node_id)
    .bind(edge_kind)
    .execute(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    Ok(edge_id)
}

#[tauri::command]
pub async fn list_question_snapshots(
    state: State<'_, AppState>,
    include_archived: Option<bool>,
) -> Result<Vec<QuestionSnapshot>, String> {
    let query = r#"
        SELECT question_snapshots.id,
               question_snapshots.task_id,
               tasks.title AS task_title,
               canvas_nodes.week_start,
               canvas_nodes.day_index,
               question_snapshots.local_path,
               question_snapshots.caption,
               question_snapshots.review_state,
               question_snapshots.captured_at,
               question_snapshots.next_review_at
        FROM question_snapshots
        LEFT JOIN tasks ON tasks.id = question_snapshots.task_id
        LEFT JOIN canvas_nodes ON canvas_nodes.id = question_snapshots.id
        WHERE (?1 OR question_snapshots.review_state != 'archived')
        ORDER BY question_snapshots.captured_at DESC
        "#;
    let mut snapshots = sqlx::query_as::<_, QuestionSnapshot>(query)
        .bind(include_archived.unwrap_or(false))
        .fetch_all(&state.inner.db)
        .await
        .map_err(|error| error.to_string())?;

    for snapshot in &mut snapshots {
        snapshot.local_path = snapshot_image_url(&state, &snapshot.id);
    }

    Ok(snapshots)
}

#[tauri::command]
pub async fn set_snapshot_review_state(
    state: State<'_, AppState>,
    snapshot_id: String,
    review_state: String,
) -> Result<(), String> {
    if !matches!(
        review_state.as_str(),
        "inbox" | "scheduled" | "reviewing" | "resolved" | "archived"
    ) {
        return Err("unsupported snapshot review state".to_owned());
    }

    let mut tx = state
        .inner
        .db
        .begin()
        .await
        .map_err(|error| error.to_string())?;
    sqlx::query(
        r#"
        UPDATE question_snapshots
        SET review_state = ?2
        WHERE id = ?1
        "#,
    )
    .bind(&snapshot_id)
    .bind(&review_state)
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    if review_state == "resolved" {
        schedule_snapshot_reviews(&mut tx, &snapshot_id).await?;
    }

    tx.commit().await.map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn list_spaced_reviews(
    state: State<'_, AppState>,
    include_completed: Option<bool>,
) -> Result<Vec<SpacedReview>, String> {
    let query = r#"
        SELECT spaced_repetition_reviews.id,
               spaced_repetition_reviews.snapshot_id,
               spaced_repetition_reviews.task_id,
               tasks.title AS task_title,
               question_snapshots.local_path AS snapshot_local_path,
               spaced_repetition_reviews.interval_days,
               spaced_repetition_reviews.scheduled_for,
               spaced_repetition_reviews.completed_at,
               question_snapshots.review_state
        FROM spaced_repetition_reviews
        INNER JOIN tasks ON tasks.id = spaced_repetition_reviews.task_id
        LEFT JOIN question_snapshots ON question_snapshots.id = spaced_repetition_reviews.snapshot_id
        WHERE tasks.status != 'archived'
          AND COALESCE(question_snapshots.review_state, 'inbox') != 'archived'
          AND (?1 OR spaced_repetition_reviews.completed_at IS NULL)
        ORDER BY spaced_repetition_reviews.scheduled_for ASC,
                 spaced_repetition_reviews.created_at ASC
        "#;

    let mut reviews = sqlx::query_as::<_, SpacedReview>(query)
        .bind(include_completed.unwrap_or(false))
        .fetch_all(&state.inner.db)
        .await
        .map_err(|error| error.to_string())?;

    for review in &mut reviews {
        if let Some(snapshot_id) = review.snapshot_id.as_ref() {
            review.snapshot_local_path = Some(snapshot_image_url(&state, snapshot_id));
        }
    }

    Ok(reviews)
}

#[tauri::command]
pub async fn complete_spaced_review(
    state: State<'_, AppState>,
    review_id: String,
) -> Result<(), String> {
    let snapshot_id = sqlx::query_as::<_, (Option<String>,)>(
        "SELECT snapshot_id FROM spaced_repetition_reviews WHERE id = ?1",
    )
    .bind(&review_id)
    .fetch_optional(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?
    .ok_or_else(|| "review not found".to_owned())?
    .0;

    let mut tx = state
        .inner
        .db
        .begin()
        .await
        .map_err(|error| error.to_string())?;
    sqlx::query(
        r#"
        UPDATE spaced_repetition_reviews
        SET completed_at = CURRENT_TIMESTAMP
        WHERE id = ?1
        "#,
    )
    .bind(&review_id)
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    if let Some(snapshot_id) = snapshot_id {
        refresh_snapshot_next_review(&mut tx, &snapshot_id).await?;
        sqlx::query(
            r#"
            UPDATE question_snapshots
            SET review_state = CASE
                WHEN next_review_at IS NULL THEN 'resolved'
                ELSE 'scheduled'
            END
            WHERE id = ?1
            "#,
        )
        .bind(snapshot_id)
        .execute(&mut *tx)
        .await
        .map_err(|error| error.to_string())?;
    }

    tx.commit().await.map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn link_snapshot_to_task(
    state: State<'_, AppState>,
    snapshot_id: String,
    task_id: String,
) -> Result<(), String> {
    let placement = sqlx::query_as::<_, (Option<String>, Option<i64>, f64, f64, String)>(
        r#"
        SELECT canvas_nodes.week_start,
               canvas_nodes.day_index,
               canvas_nodes.x,
               canvas_nodes.y,
               tasks.title
        FROM canvas_nodes
        INNER JOIN tasks ON tasks.id = canvas_nodes.task_id
        WHERE canvas_nodes.task_id = ?1
          AND canvas_nodes.kind = 'task'
          AND tasks.status != 'archived'
        ORDER BY canvas_nodes.updated_at DESC
        LIMIT 1
        "#,
    )
    .bind(&task_id)
    .fetch_optional(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?
    .ok_or_else(|| "task canvas node not found".to_owned())?;

    let (week_start, day_index, task_x, task_y, task_title) = placement;
    let current_metadata = sqlx::query_as::<_, (String,)>(
        "SELECT metadata FROM canvas_nodes WHERE id = ?1 AND kind = 'snapshot'",
    )
    .bind(&snapshot_id)
    .fetch_optional(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?
    .map(|row| row.0)
    .unwrap_or_else(|| "{}".to_owned());
    let mut metadata =
        serde_json::from_str::<Value>(&current_metadata).unwrap_or_else(|_| serde_json::json!({}));
    if let Some(object) = metadata.as_object_mut() {
        object.insert("linkedTaskId".to_owned(), Value::String(task_id.clone()));
    }

    let mut tx = state
        .inner
        .db
        .begin()
        .await
        .map_err(|error| error.to_string())?;
    sqlx::query(
        r#"
        UPDATE question_snapshots
        SET task_id = ?2
        WHERE id = ?1
        "#,
    )
    .bind(&snapshot_id)
    .bind(&task_id)
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    sqlx::query(
        r#"
        UPDATE canvas_nodes
        SET task_id = ?2,
            week_start = ?3,
            day_index = ?4,
            x = ?5,
            y = ?6,
            title = ?7,
            metadata = ?8,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?1
          AND kind = 'snapshot'
        "#,
    )
    .bind(&snapshot_id)
    .bind(&task_id)
    .bind(week_start)
    .bind(day_index)
    .bind(task_x)
    .bind(task_y + 172.0)
    .bind(format!("Hata Defteri: {task_title}"))
    .bind(metadata.to_string())
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    tx.commit().await.map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn update_canvas_node_position(
    state: State<'_, AppState>,
    node_id: String,
    x: f64,
    y: f64,
) -> Result<(), String> {
    sqlx::query(
        r#"
        UPDATE canvas_nodes
        SET x = ?2,
            y = ?3,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?1
        "#,
    )
    .bind(node_id)
    .bind(x)
    .bind(y)
    .execute(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    Ok(())
}

#[tauri::command]
pub async fn reschedule_task_node(
    state: State<'_, AppState>,
    node_id: String,
    task_id: String,
    day_index: i64,
    starts_at: String,
    ends_at: String,
    x: f64,
    y: f64,
    height: f64,
) -> Result<(), String> {
    let mut tx = state
        .inner
        .db
        .begin()
        .await
        .map_err(|error| error.to_string())?;

    sqlx::query(
        r#"
        UPDATE tasks
        SET starts_at = ?2,
            ends_at = ?3,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?1
        "#,
    )
    .bind(&task_id)
    .bind(&starts_at)
    .bind(&ends_at)
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    sqlx::query(
        r#"
        UPDATE canvas_nodes
        SET day_index = ?2,
            x = ?3,
            y = ?4,
            height = ?5,
            metadata = json_set(json_set(metadata, '$.startsAt', ?6), '$.endsAt', ?7),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?1 AND kind = 'task'
        "#,
    )
    .bind(&node_id)
    .bind(day_index)
    .bind(x)
    .bind(y)
    .bind(height)
    .bind(&starts_at)
    .bind(&ends_at)
    .execute(&mut *tx)
    .await
    .map_err(|error| error.to_string())?;

    tx.commit().await.map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn start_task_timer(state: State<'_, AppState>, task_id: String) -> Result<(), String> {
    let now = Utc::now();
    sqlx::query("UPDATE tasks SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ?1")
        .bind(&task_id)
        .execute(&state.inner.db)
        .await
        .map_err(|error| error.to_string())?;

    sqlx::query(
        r#"
        UPDATE canvas_nodes
        SET metadata = json_set(metadata, '$.status', 'active'),
            updated_at = CURRENT_TIMESTAMP
        WHERE task_id = ?1 AND kind = 'task'
        "#,
    )
    .bind(&task_id)
    .execute(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    let title: (String,) = sqlx::query_as("SELECT title FROM tasks WHERE id = ?")
        .bind(&task_id)
        .fetch_one(&state.inner.db)
        .await
        .map_err(|error| error.to_string())?;

    let _ = state.inner.events.send(MobileEvent::TimerStarted {
        task_id,
        title: title.0,
        started_at: now,
    });

    Ok(())
}

#[tauri::command]
pub async fn stop_task_timer(
    state: State<'_, AppState>,
    task_id: String,
    elapsed_seconds: i64,
) -> Result<(), String> {
    let minutes = (elapsed_seconds as f64 / 60.0).ceil() as i64;
    sqlx::query(
        r#"
        UPDATE tasks
        SET status = 'planned',
            actual_minutes = actual_minutes + ?2,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?1
        "#,
    )
    .bind(&task_id)
    .bind(minutes)
    .execute(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    sqlx::query(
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
    .bind(&task_id)
    .execute(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    sqlx::query(
        r#"
        INSERT INTO study_sessions (id, task_id, started_at, ended_at, duration_seconds, mode)
        VALUES (?1, ?2, datetime('now', ?3 || ' seconds'), CURRENT_TIMESTAMP, ?4, 'stopwatch')
        "#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&task_id)
    .bind(-elapsed_seconds)
    .bind(elapsed_seconds)
    .execute(&state.inner.db)
    .await
    .map_err(|error| error.to_string())?;

    let _ = state.inner.events.send(MobileEvent::TimerStopped {
        task_id: Some(task_id),
        elapsed_seconds,
    });

    Ok(())
}

#[tauri::command]
pub async fn enter_floating_timer(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("floating-timer") {
        if let Ok(Some(monitor)) = window.current_monitor() {
            if let Ok(size) = window.outer_size() {
                let monitor_position = monitor.position();
                let monitor_size = monitor.size();
                let x = monitor_position.x + monitor_size.width as i32 - size.width as i32 - 24;
                let y = monitor_position.y + monitor_size.height as i32 - size.height as i32 - 72;
                let _ = window.set_position(Position::Physical(PhysicalPosition { x, y }));
            }
        }
        let _ = window.set_always_on_top(true);
        window.show().map_err(|error| error.to_string())?;
        let _ = window.set_focus();
    }

    if let Some(main) = app.get_webview_window("main") {
        main.hide().map_err(|error| error.to_string())?;
    }

    Ok(())
}

#[tauri::command]
pub async fn enter_zen_mode(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(floating) = app.get_webview_window("floating-timer") {
        floating.hide().map_err(|error| error.to_string())?;
    }

    if let Some(window) = app.get_webview_window("zen") {
        window.show().map_err(|error| error.to_string())?;
        let _ = window.set_focus();
    }

    if let Some(main) = app.get_webview_window("main") {
        main.hide().map_err(|error| error.to_string())?;
    }

    Ok(())
}

#[tauri::command]
pub async fn return_to_main_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(main) = app.get_webview_window("main") {
        main.show().map_err(|error| error.to_string())?;
        let _ = main.set_focus();
    }

    if let Some(floating) = app.get_webview_window("floating-timer") {
        floating.hide().map_err(|error| error.to_string())?;
    }

    if let Some(zen) = app.get_webview_window("zen") {
        zen.hide().map_err(|error| error.to_string())?;
    }

    Ok(())
}
