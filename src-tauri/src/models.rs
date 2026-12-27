use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub title: String,
    pub subject: Option<String>,
    pub status: String,
    pub planned_minutes: i64,
    pub actual_minutes: i64,
    pub energy: String,
    pub starts_at: Option<String>,
    pub ends_at: Option<String>,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct CanvasNodeRecord {
    pub id: String,
    pub kind: String,
    pub task_id: Option<String>,
    pub week_start: Option<String>,
    pub day_index: Option<i64>,
    pub title: String,
    pub body: Option<String>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub color: String,
    pub metadata: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct CanvasEdgeRecord {
    pub id: String,
    pub source_node_id: String,
    pub target_node_id: String,
    pub kind: String,
    pub metadata: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct QuestionSnapshot {
    pub id: String,
    pub task_id: Option<String>,
    pub task_title: Option<String>,
    pub week_start: Option<String>,
    pub day_index: Option<i64>,
    pub local_path: String,
    pub caption: Option<String>,
    pub review_state: String,
    pub captured_at: String,
    pub next_review_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct SpacedReview {
    pub id: String,
    pub snapshot_id: Option<String>,
    pub task_id: String,
    pub task_title: String,
    pub snapshot_local_path: Option<String>,
    pub interval_days: i64,
    pub scheduled_for: String,
    pub completed_at: Option<String>,
    pub review_state: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct StudySession {
    pub id: String,
    pub task_id: String,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub duration_seconds: i64,
    pub mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct SettingRecord {
    pub key: String,
    pub value: String,
    pub value_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyDayReport {
    pub day_index: i64,
    pub planned_minutes: i64,
    pub actual_minutes: i64,
    pub total_tasks: i64,
    pub completed_tasks: i64,
    pub session_seconds: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyReport {
    pub week_start: String,
    pub planned_minutes: i64,
    pub actual_minutes: i64,
    pub total_tasks: i64,
    pub completed_tasks: i64,
    pub focus_seconds: i64,
    pub snapshot_count: i64,
    pub resolved_snapshot_count: i64,
    pub completed_review_count: i64,
    pub days: Vec<WeeklyDayReport>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupResult {
    pub backup_path: String,
    pub database_path: String,
    pub snapshot_count: usize,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingInfo {
    pub lan_enabled: bool,
    pub host: String,
    pub port: u16,
    pub token: String,
    pub dashboard_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum MobileEvent {
    TimerStarted {
        task_id: String,
        title: String,
        started_at: DateTime<Utc>,
    },
    TimerPaused {
        task_id: Option<String>,
        elapsed_seconds: i64,
    },
    TimerStopped {
        task_id: Option<String>,
        elapsed_seconds: i64,
    },
    QuickNote {
        id: String,
        body: String,
        created_at: DateTime<Utc>,
    },
    SnapshotCreated {
        id: String,
        task_id: Option<String>,
        path: String,
        week_start: String,
        day_index: i64,
        created_at: DateTime<Utc>,
    },
}
