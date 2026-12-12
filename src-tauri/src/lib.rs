pub mod auth;
pub mod clients;
pub mod commands;
pub mod countdown;
pub mod db;
pub mod excel;
pub mod license;
pub mod sms;
pub mod updater;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let app_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("fsassist"));
            let db_path = app_dir.join("fsassist.sqlite");
            let pool = tauri::async_runtime::block_on(db::init_db(&db_path))
                .expect("failed to initialize local FSAssist SQLite database");
            app.manage(commands::AppDb(pool));
            app.manage(auth::AuthSession::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::cmd_get_auth_status,
            commands::cmd_register_admin,
            commands::cmd_login_admin,
            commands::cmd_logout_admin,
            commands::cmd_change_admin_password,
            commands::cmd_update_admin_profile,
            commands::cmd_regenerate_recovery_key,
            commands::cmd_get_smtp_config,
            commands::cmd_save_smtp_config,
            commands::cmd_send_test_smtp_email,
            commands::cmd_request_password_reset_code,
            commands::cmd_reset_password_with_code,
            commands::cmd_reset_password_with_recovery_key,
            commands::cmd_list_clients,
            commands::cmd_create_client,
            commands::cmd_update_client,
            commands::cmd_delete_client,
            commands::cmd_renew_client,
            commands::cmd_get_renewal_history,
            commands::cmd_seed_demo_clients,
            commands::cmd_preview_spreadsheet,
            commands::cmd_import_spreadsheet,
            commands::cmd_export_csv,
            commands::cmd_export_xlsx,
            commands::cmd_get_sms_config,
            commands::cmd_save_sms_config,
            commands::cmd_get_due_30d_clients,
            commands::cmd_send_single_sms,
            commands::cmd_send_batch_sms,
            commands::cmd_list_sms_logs,
            commands::cmd_get_subscription_status,
            commands::cmd_activate_license_key,
            commands::cmd_activate_demo_pro_license,
            commands::cmd_list_audit_logs,
            commands::cmd_get_station_location,
            commands::cmd_save_station_location,
            commands::cmd_get_station_export_meta,
            commands::cmd_save_station_export_meta,
            commands::cmd_check_github_update,
            commands::cmd_download_and_install_update,
            commands::cmd_save_text_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FSAssist Tauri application");
}
