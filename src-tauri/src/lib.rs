use serde::Serialize;
use thadam_core::{money, time};

#[derive(Serialize)]
struct NativeAppInfo {
    name: &'static str,
    version: &'static str,
    platform: &'static str,
}

#[tauri::command]
fn app_info() -> NativeAppInfo {
    NativeAppInfo {
        name: "Thadam",
        version: env!("CARGO_PKG_VERSION"),
        platform: std::env::consts::OS,
    }
}

#[tauri::command]
fn parse_inr_paise(input: String) -> Result<i64, String> {
    money::parse_inr_to_paise(&input).map_err(|e| e.to_string())
}

#[tauri::command]
fn format_paise_inr(paise: i64, show_plus: bool) -> String {
    money::format_paise_inr(paise, show_plus)
}

#[tauri::command]
fn evaluate_schedule_verdict(
    original_start_utc: Option<i64>,
    planned_start_utc: Option<i64>,
    actual_start_utc: Option<i64>,
) -> time::ScheduleVerdict {
    time::evaluate_moved_and_lateness(original_start_utc, planned_start_utc, actual_start_utc, 5)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            app_info,
            parse_inr_paise,
            format_paise_inr,
            evaluate_schedule_verdict
        ])
        .run(tauri::generate_context!())
        .expect("error while running Thadam Tauri application");
}
