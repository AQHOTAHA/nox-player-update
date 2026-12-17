#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio_wasapi;
mod db_sqlite;
mod window_monitor;

use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};

#[tauri::command]
fn get_foreground_context() -> window_monitor::ForegroundContext {
    window_monitor::inspect_foreground_window()
}

#[tauri::command]
fn list_wasapi_endpoints() -> Vec<audio_wasapi::AudioEndpointInfo> {
    audio_wasapi::enumerate_render_endpoints()
}

#[tauri::command]
fn sample_active_audio_sessions() -> Vec<audio_wasapi::AudioSessionPeak> {
    audio_wasapi::read_session_peaks()
}

#[tauri::command]
fn load_desktop_adaptive_rules() -> Result<Vec<db_sqlite::AdaptiveRuleRecord>, String> {
    db_sqlite::list_adaptive_rules("nox_library.db").map_err(|e| e.to_string())
}

#[tauri::command]
fn save_desktop_adaptive_rule(rule: db_sqlite::AdaptiveRuleRecord) -> Result<bool, String> {
    db_sqlite::upsert_adaptive_rule("nox_library.db", &rule)
        .map(|_| true)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_desktop_adaptive_rule(rule_id: String) -> Result<bool, String> {
    db_sqlite::delete_adaptive_rule("nox_library.db", &rule_id)
        .map(|_| true)
        .map_err(|e| e.to_string())
}

fn toggle_overlay_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("overlay") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            let _ = win.hide();
        } else {
            let _ = win.show();
            // Do not steal focus from the user's active IDE or borderless game
            let _ = win.emit("nox://overlay-shown", ());
        }
    }
}

fn main() {
    let _ = db_sqlite::init_database("nox_library.db");

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let overlay_shortcut = Shortcut::new(
                Some(Modifiers::CONTROL | Modifiers::ALT),
                Code::Space,
            );
            let handle = app.handle().clone();
            app.global_shortcut().on_shortcut(overlay_shortcut, move |_app, _shortcut, _event| {
                toggle_overlay_window(&handle);
            })?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_foreground_context,
            list_wasapi_endpoints,
            sample_active_audio_sessions,
            load_desktop_adaptive_rules,
            save_desktop_adaptive_rule,
            delete_desktop_adaptive_rule
        ])
        .run(tauri::generate_context!())
        .expect("Failed to start NOX Windows desktop runtime");
}
