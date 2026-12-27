mod backup;
mod commands;
mod db;
mod lan;
mod models;
mod security;
mod state;

#[cfg(test)]
mod security_tests;

use backup::{export_backup, restore_backup};
use commands::{
    archive_task, complete_spaced_review, create_canvas_edge, create_planned_task,
    create_quick_task, create_sample_snapshot, enter_floating_timer, enter_zen_mode,
    get_pairing_info, get_weekly_report, link_snapshot_to_task, list_canvas_edges,
    list_canvas_nodes, list_question_snapshots, list_settings, list_spaced_reviews,
    list_task_sessions, list_tasks, reschedule_task_node, return_to_main_window, set_phone_access,
    set_snapshot_review_state, set_task_status, start_task_timer, stop_task_timer,
    update_canvas_node_position, update_setting, update_task,
};
use state::AppState;
use tauri::Manager;

#[tauri::command]
fn backend_ready(app: tauri::AppHandle) -> bool {
    app.try_state::<AppState>().is_some()
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let app_handle = app.handle().clone();
            let app_state = tauri::async_runtime::block_on(AppState::new(app_handle.clone()))?;
            let lan_state = app_state.clone();

            app.manage(app_state);
            tauri::async_runtime::spawn(async move {
                if let Err(error) = lan::serve(lan_state).await {
                    eprintln!("DeskFlow LAN server stopped: {error:?}");
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            backend_ready,
            get_pairing_info,
            set_phone_access,
            get_weekly_report,
            list_settings,
            update_setting,
            list_tasks,
            list_task_sessions,
            list_canvas_nodes,
            list_canvas_edges,
            create_canvas_edge,
            create_quick_task,
            create_sample_snapshot,
            create_planned_task,
            update_task,
            set_task_status,
            archive_task,
            list_question_snapshots,
            list_spaced_reviews,
            complete_spaced_review,
            set_snapshot_review_state,
            link_snapshot_to_task,
            update_canvas_node_position,
            reschedule_task_node,
            start_task_timer,
            stop_task_timer,
            enter_floating_timer,
            enter_zen_mode,
            return_to_main_window,
            export_backup,
            restore_backup
        ])
        .run(tauri::generate_context!())
        .expect("failed to run DeskFlow Studio");
}
