use crate::{models::BackupResult, security, state::AppState};
use anyhow::{ensure, Context};
use chrono::Utc;
use sqlx::Acquire;
use std::path::{Path, PathBuf};
use tauri::State;

#[tauri::command]
pub async fn export_backup(
    state: State<'_, AppState>,
    target_dir: String,
) -> Result<BackupResult, String> {
    export_backup_inner(&state, target_dir)
        .await
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn restore_backup(
    state: State<'_, AppState>,
    backup_dir: String,
) -> Result<BackupResult, String> {
    restore_backup_inner(&state, backup_dir)
        .await
        .map_err(|e| e.to_string())
}

fn normal_metadata(path: &Path) -> anyhow::Result<std::fs::Metadata> {
    let metadata = std::fs::symlink_metadata(path)?;
    ensure!(
        !metadata.file_type().is_symlink(),
        "Sembolik baglanti kabul edilmiyor"
    );
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        ensure!(
            metadata.file_attributes() & 0x400 == 0,
            "Yeniden yonlendiren dosya/dizin kabul edilmiyor"
        );
    }
    Ok(metadata)
}

fn copy_snapshots(source: &Path, target: &Path, validate: bool) -> anyhow::Result<usize> {
    std::fs::create_dir_all(target)?;
    if !source.exists() {
        return Ok(0);
    }
    ensure!(
        normal_metadata(source)?.is_dir(),
        "Fotograf kaynagi klasor olmali"
    );
    let root = source.canonicalize()?;
    let mut queue = vec![(root.clone(), target.to_path_buf(), 0usize)];
    let mut count = 0;
    let mut total = 0u64;
    while let Some((folder, dest, depth)) = queue.pop() {
        ensure!(depth < 8, "Yedek klasorleri cok derin");
        for entry in std::fs::read_dir(folder)? {
            let entry = entry?;
            let path = entry.path();
            let metadata = normal_metadata(&path)?;
            ensure!(
                path.canonicalize()?.starts_with(&root),
                "Dosya yedek dizini disinda"
            );
            let destination = dest.join(entry.file_name());
            if metadata.is_dir() {
                std::fs::create_dir_all(&destination)?;
                queue.push((path, destination, depth + 1));
            } else {
                ensure!(
                    metadata.is_file(),
                    "Yedek yalniz normal dosyalar icerebilir"
                );
                count += 1;
                total = total.saturating_add(metadata.len());
                ensure!(
                    count <= 5000 && total <= 1024 * 1024 * 1024,
                    "Yedek fotograf siniri asildi"
                );
                if validate {
                    ensure!(
                        metadata.len() <= security::MAX_STORED_BYTES as u64,
                        "Yedek fotografi cok buyuk"
                    );
                    security::validate_stored_image(&std::fs::read(&path)?)?;
                }
                std::fs::copy(&path, &destination)?;
            }
        }
    }
    Ok(count)
}

pub(crate) async fn export_backup_inner(
    state: &AppState,
    target_dir: String,
) -> anyhow::Result<BackupResult> {
    let _storage = state.inner.storage_lock.write().await;
    let target_root = PathBuf::from(target_dir);
    ensure!(
        normal_metadata(&target_root)?.is_dir(),
        "Yedek hedefi klasor olmali"
    );
    let target_root = target_root.canonicalize()?;
    let data_root = state.inner.data_dir.canonicalize()?;
    ensure!(
        !target_root.starts_with(&data_root),
        "Yedegi uygulama verilerinden farkli bir klasore kaydedin"
    );
    let stage = tempfile::Builder::new()
        .prefix(".deskflow-export-")
        .tempdir_in(&target_root)?;
    let created_at = Utc::now().to_rfc3339();
    let database = stage.path().join("deskflow.db");
    sqlx::query("VACUUM INTO ?")
        .bind(database.to_string_lossy().to_string())
        .execute(&state.inner.db)
        .await?;
    let snapshot_count = copy_snapshots(
        &data_root.join("snapshots"),
        &stage.path().join("snapshots"),
        false,
    )?;
    let manifest = serde_json::json!({"app":"DeskFlow Studio","format":1,"createdAt":created_at,"database":"deskflow.db","snapshots":snapshot_count});
    std::fs::write(
        stage.path().join("manifest.json"),
        serde_json::to_vec_pretty(&manifest)?,
    )?;
    let backup_dir = target_root.join(format!(
        "DeskFlow-Backup-{}-{}",
        Utc::now().format("%Y%m%d-%H%M%S"),
        uuid::Uuid::new_v4().simple()
    ));
    std::fs::rename(stage.path(), &backup_dir)?;
    Ok(BackupResult {
        database_path: backup_dir.join("deskflow.db").to_string_lossy().to_string(),
        backup_path: backup_dir.to_string_lossy().to_string(),
        snapshot_count,
        created_at,
    })
}

pub(crate) async fn restore_backup_inner(
    state: &AppState,
    backup_dir: String,
) -> anyhow::Result<BackupResult> {
    let _storage = state.inner.storage_lock.write().await;
    let backup_dir = PathBuf::from(backup_dir);
    ensure!(
        normal_metadata(&backup_dir)?.is_dir(),
        "Yedek kaynagi klasor olmali"
    );
    let backup_dir = backup_dir.canonicalize()?;
    let data_dir = state.inner.data_dir.canonicalize()?;
    ensure!(
        !backup_dir.starts_with(&data_dir),
        "Uygulamanin kendi veri klasoru yedek olarak acilamaz"
    );
    let source_db = backup_dir.join("deskflow.db");
    let meta = normal_metadata(&source_db)?;
    ensure!(
        meta.is_file() && meta.len() <= 512 * 1024 * 1024,
        "Yedek veritabani gecersiz veya cok buyuk"
    );
    ensure!(
        !backup_dir.join("deskflow.db-wal").exists()
            && !backup_dir.join("deskflow.db-shm").exists(),
        "Acik veritabani yedegi kabul edilmiyor; uygulamadan disari aktarilmis yedek secin"
    );
    let manifest_path = backup_dir.join("manifest.json");
    let meta = normal_metadata(&manifest_path)?;
    ensure!(
        meta.is_file() && meta.len() <= 64 * 1024,
        "Yedek bildirimi gecersiz"
    );
    let manifest: serde_json::Value = serde_json::from_slice(&std::fs::read(manifest_path)?)?;
    ensure!(
        manifest["app"] == "DeskFlow Studio"
            && manifest["format"] == 1
            && manifest["database"] == "deskflow.db",
        "DeskFlow yedek formati gerekli"
    );

    // Validate and stage every file before changing the live database or images.
    let stage = tempfile::Builder::new()
        .prefix(".deskflow-restore-")
        .tempdir_in(&data_dir)?;
    let staged_db = stage.path().join("deskflow.db");
    std::fs::copy(source_db, &staged_db)?;
    let staged_snapshots = stage.path().join("snapshots");
    let snapshot_count = copy_snapshots(&backup_dir.join("snapshots"), &staged_snapshots, true)?;
    ensure!(
        manifest["snapshots"].as_u64() == Some(snapshot_count as u64),
        "Yedekte fotograf eksik veya bildirimi uyusmuyor"
    );
    let snapshots_dir = data_dir.join("snapshots");
    if snapshots_dir.exists() {
        ensure!(
            normal_metadata(&snapshots_dir)?.is_dir(),
            "Fotograf dizini normal bir klasor olmali"
        );
    }

    let mut uri = url::Url::from_file_path(&staged_db)
        .map_err(|_| anyhow::anyhow!("Yedek dosya yolu gecersiz"))?;
    uri.query_pairs_mut()
        .append_pair("mode", "ro")
        .append_pair("immutable", "1");
    let mut conn = state.inner.db.acquire().await?;
    sqlx::query("ATTACH DATABASE ? AS deskflow_backup")
        .bind(uri.as_str())
        .execute(&mut *conn)
        .await?;
    let restore_result=async {
        let tables:Vec<(String,String)>=sqlx::query_as("SELECT name,sql FROM deskflow_backup.sqlite_master WHERE type='table' AND name IN ('tasks','study_sessions','canvas_nodes','canvas_edges','question_snapshots','spaced_repetition_reviews','settings')").fetch_all(&mut *conn).await?;
        ensure!(tables.len()==7&&!tables.iter().any(|(_,sql)|sql.to_ascii_uppercase().contains("VIRTUAL")),"Yedek semasi uyumlu degil");
        let check:(String,)=sqlx::query_as("PRAGMA deskflow_backup.quick_check").fetch_one(&mut *conn).await?;
        ensure!(check.0=="ok","Yedek veritabani butunluk kontrolunden gecemedi");
        let mut tx=conn.begin().await?;
        for statement in [
            "DELETE FROM spaced_repetition_reviews",
            "DELETE FROM canvas_edges",
            "DELETE FROM question_snapshots",
            "DELETE FROM study_sessions",
            "DELETE FROM canvas_nodes",
            "DELETE FROM tasks",
            "DELETE FROM settings",
        ] {
            sqlx::query(statement)
                .execute(&mut *tx)
                .await?;
        }

        sqlx::query(
            r#"
            INSERT INTO tasks (
                id, title, subject, status, planned_minutes, actual_minutes, energy,
                starts_at, ends_at, due_at, color, tags, created_at, updated_at
            )
            SELECT id, title, subject, status, planned_minutes, actual_minutes, energy,
                   starts_at, ends_at, due_at, color, tags, created_at, updated_at
            FROM deskflow_backup.tasks
            "#,
        )
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            INSERT INTO settings (key, value, value_type, updated_at)
            SELECT key, value, value_type, updated_at
            FROM deskflow_backup.settings
            "#,
        )
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            INSERT INTO study_sessions (
                id, task_id, started_at, ended_at, duration_seconds, mode,
                planned_seconds, break_seconds, energy_before, energy_after, created_at
            )
            SELECT id, task_id, started_at, ended_at, duration_seconds, mode,
                   planned_seconds, break_seconds, energy_before, energy_after, created_at
            FROM deskflow_backup.study_sessions
            "#,
        )
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            INSERT INTO canvas_nodes (
                id, kind, task_id, week_start, day_index, title, body, x, y,
                width, height, color, metadata, created_at, updated_at
            )
            SELECT id, kind, task_id, week_start, day_index, title, body, x, y,
                   width, height, color, metadata, created_at, updated_at
            FROM deskflow_backup.canvas_nodes
            "#,
        )
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            INSERT INTO canvas_edges (
                id, source_node_id, target_node_id, kind, metadata, created_at
            )
            SELECT id, source_node_id, target_node_id, kind, metadata, created_at
            FROM deskflow_backup.canvas_edges
            "#,
        )
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            INSERT INTO question_snapshots (
                id, task_id, local_path, thumbnail_path, caption, source_device,
                review_state, captured_at, next_review_at, created_at
            )
            SELECT id, task_id, local_path, thumbnail_path, caption, source_device,
                   review_state, captured_at, next_review_at, created_at
            FROM deskflow_backup.question_snapshots
            "#,
        )
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            INSERT INTO spaced_repetition_reviews (
                id, task_id, source_session_id, interval_days, scheduled_for, completed_at, created_at
            )
            SELECT id, task_id, source_session_id, interval_days, scheduled_for, completed_at, created_at
            FROM deskflow_backup.spaced_repetition_reviews
            "#,
        )
        .execute(&mut *tx)
        .await?;


        let rows:Vec<(String,String)>=sqlx::query_as("SELECT id,local_path FROM question_snapshots").fetch_all(&mut *tx).await?;
        for (id,old_path) in rows {
            let file=Path::new(&old_path).file_name().context("Yedek fotograf yolu gecersiz")?;
            ensure!(staged_snapshots.join(file).is_file(),"Yedekte kayitli fotograf bulunamadi");
            sqlx::query("UPDATE question_snapshots SET local_path=?2,thumbnail_path=NULL WHERE id=?1")
                .bind(id).bind(snapshots_dir.join(file).to_string_lossy().to_string()).execute(&mut *tx).await?;
        }
        // Renames occur on the same volume. If committing fails, put the old
        // snapshot directory back; a bad backup never deletes live photographs.
        let previous=stage.path().join("previous-snapshots");
        let had_previous=snapshots_dir.exists();
        if had_previous {std::fs::rename(&snapshots_dir,&previous)?;}
        if let Err(error)=std::fs::rename(&staged_snapshots,&snapshots_dir) {
            if had_previous {std::fs::rename(&previous,&snapshots_dir)?;}
            return Err(error.into());
        }
        if let Err(error)=tx.commit().await {
            std::fs::rename(&snapshots_dir,&staged_snapshots)?;
            if had_previous {std::fs::rename(&previous,&snapshots_dir)?;}
            return Err(error.into());
        }
        Ok::<(),anyhow::Error>(())
    }.await;
    let detach = sqlx::query("DETACH DATABASE deskflow_backup")
        .execute(&mut *conn)
        .await;
    restore_result?;
    detach.context("Yedek veritabani kapatilamadi")?;
    Ok(BackupResult {
        backup_path: backup_dir.to_string_lossy().to_string(),
        database_path: backup_dir.join("deskflow.db").to_string_lossy().to_string(),
        snapshot_count,
        created_at: Utc::now().to_rfc3339(),
    })
}
