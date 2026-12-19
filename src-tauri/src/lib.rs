pub mod cloudflare_api;
pub mod commands;
pub mod docker;
pub mod state;
pub mod tunnel;

use state::{AppRuntimeState, SharedState};
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};
use tauri_plugin_autostart::MacosLauncher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder: tauri::Builder<tauri::Wry> = tauri::Builder::default();

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_autostart::init(
        MacosLauncher::LaunchAgent,
        Some(vec!["--minimized"]),
    ));

    builder
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Mutex::new(AppRuntimeState::default()) as SharedState)
        .setup(|app| {
            let loaded_data = state::load_persisted_state(app.handle());
            let auto_connect = loaded_data.settings.auto_connect_on_launch;
            let has_active_services = loaded_data.services.iter().any(|s| s.enabled);

            if let Some(shared) = app.try_state::<SharedState>() {
                if let Ok(mut guard) = shared.lock() {
                    guard.data = loaded_data;
                }
            }

            let open_item =
                MenuItem::with_id(app, "open_dashboard", "Buka Dashboard", true, None::<&str>)?;
            let start_item =
                MenuItem::with_id(app, "start_tunnel", "Start Tunnel", true, None::<&str>)?;
            let stop_item =
                MenuItem::with_id(app, "stop_tunnel", "Stop Tunnel", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(
                app,
                "quit_app",
                "Keluar (Matikan Tunnel)",
                true,
                None::<&str>,
            )?;

            let tray_menu =
                Menu::with_items(app, &[&open_item, &start_item, &stop_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("local2pub-tray")
                .tooltip("local2pub — Cloudflare Multi-Port Tunnel")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open_dashboard" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "start_tunnel" => {
                        if let Ok(token) = state::get_tunnel_token() {
                            let _ = tunnel::start_sidecar(app, &token);
                        }
                    }
                    "stop_tunnel" => {
                        tunnel::stop_sidecar(app);
                    }
                    "quit_app" => {
                        tunnel::stop_sidecar(app);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: tauri::tray::MouseButton::Left,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }

            let _tray = tray_builder.build(app)?;

            if auto_connect && has_active_services {
                if let Ok(token) = state::get_tunnel_token() {
                    let app_handle = app.handle().clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = tunnel::start_sidecar(&app_handle, &token);
                    });
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_snapshot,
            commands::setup_cloudflare,
            commands::detect_docker_ports,
            commands::add_service,
            commands::toggle_service,
            commands::delete_service,
            commands::start_tunnel,
            commands::stop_tunnel,
            commands::check_services_health,
            commands::update_settings,
            commands::scan_compose_projects,
        ])
        .run(tauri::generate_context!())
        .expect("error while running local2pub application");
}
