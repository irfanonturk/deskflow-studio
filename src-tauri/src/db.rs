use std::path::Path;

use sqlx::{sqlite::SqliteConnectOptions, SqlitePool};

pub async fn connect_in_directory(data_dir: &Path) -> anyhow::Result<SqlitePool> {
    std::fs::create_dir_all(&data_dir)?;

    let db_path = data_dir.join("deskflow.db");
    let options = SqliteConnectOptions::new()
        .filename(db_path)
        .create_if_missing(true)
        .foreign_keys(true)
        .pragma("trusted_schema", "OFF");

    let pool = SqlitePool::connect_with(options).await?;
    sqlx::migrate!("./migrations").run(&pool).await?;

    seed_defaults(&pool).await?;
    Ok(pool)
}

pub fn migrate_legacy_data(data_dir: &Path) -> anyhow::Result<()> {
    std::fs::create_dir_all(data_dir)?;
    let db_path = data_dir.join("deskflow.db");
    if db_path.exists() {
        return Ok(());
    }

    let Some(parent) = data_dir.parent() else {
        return Ok(());
    };

    let legacy_dir = parent.join("studio.deskflow.app");
    let legacy_db = legacy_dir.join("deskflow.db");
    if legacy_db.exists() {
        std::fs::copy(&legacy_db, &db_path)?;
    }

    let legacy_snapshots = legacy_dir.join("snapshots");
    let snapshots_dir = data_dir.join("snapshots");
    if legacy_snapshots.is_dir() && !snapshots_dir.exists() {
        std::fs::create_dir_all(&snapshots_dir)?;
        for entry in std::fs::read_dir(legacy_snapshots)? {
            let entry = entry?;
            let source = entry.path();
            if source.is_file() {
                let target = snapshots_dir.join(entry.file_name());
                if !target.exists() {
                    std::fs::copy(source, target)?;
                }
            }
        }
    }

    Ok(())
}

async fn seed_defaults(pool: &SqlitePool) -> anyhow::Result<()> {
    let count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM tasks")
        .fetch_one(pool)
        .await?;

    if count.0 == 0 {
        sqlx::query(
            r#"
            INSERT INTO tasks (id, title, subject, status, planned_minutes, actual_minutes, energy, color)
            VALUES
              ('demo-math', 'Matematik: Parabol Tekrarı', 'TYT Matematik', 'planned', 90, 42, 'high', '#b96f4a'),
              ('demo-bio', 'Biyoloji: Hücre Bölünmeleri', 'AYT Biyoloji', 'planned', 60, 15, 'medium', '#5f7561')
            "#,
        )
        .execute(pool)
        .await?;
    }

    ensure_task_canvas_nodes(pool).await?;
    Ok(())
}

async fn ensure_task_canvas_nodes(pool: &SqlitePool) -> anyhow::Result<()> {
    let rows: Vec<(String, String, Option<String>, i64, i64, String, String)> = sqlx::query_as(
        r#"
        SELECT tasks.id,
               tasks.title,
               tasks.subject,
               tasks.planned_minutes,
               tasks.actual_minutes,
               tasks.energy,
               tasks.color
        FROM tasks
        LEFT JOIN canvas_nodes ON canvas_nodes.task_id = tasks.id AND canvas_nodes.kind = 'task'
        WHERE canvas_nodes.id IS NULL AND tasks.status != 'archived'
        ORDER BY tasks.created_at ASC
        "#,
    )
    .fetch_all(pool)
    .await?;

    for (index, row) in rows.into_iter().enumerate() {
        let day_index = (index % 7) as i64;
        let x = day_index as f64 * 404.0 + 12.0;
        let y = 172.0 + (index / 7) as f64 * 180.0;
        let metadata = format!(
            r#"{{"plannedMinutes":{},"actualMinutes":{},"energy":"{}","status":"planned"}}"#,
            row.3, row.4, row.5
        );

        sqlx::query(
            r#"
            INSERT INTO canvas_nodes
                (id, kind, task_id, week_start, day_index, title, body, x, y, width, height, color, metadata)
            VALUES
                (?1, 'task', ?2, date('now', 'localtime', 'weekday 0', '-6 days'), ?3, ?4, ?5, ?6, ?7, 308, 154, ?8, ?9)
            "#,
        )
        .bind(format!("task-{}", row.0))
        .bind(&row.0)
        .bind(day_index)
        .bind(&row.1)
        .bind(&row.2)
        .bind(x)
        .bind(y)
        .bind(&row.6)
        .bind(metadata)
        .execute(pool)
        .await?;
    }

    Ok(())
}
