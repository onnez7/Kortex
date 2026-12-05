#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    collections::HashSet,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewWindow, WindowEvent,
};

struct TrayPrefs {
    minimize_to_tray: AtomicBool,
    auto_sync_on_close: AtomicBool,
    exiting: AtomicBool,
}

struct PendingFiles {
    pending: Mutex<Vec<String>>,
    allowed: Mutex<HashSet<String>>,
}

fn is_supported_package_path(path: &PathBuf) -> bool {
    if !path.is_file() {
        return false;
    }
    match path.extension().and_then(|e| e.to_str()) {
        Some(ext) => {
            let lower = ext.to_ascii_lowercase();
            lower == "apkg" || lower == "colpkg"
        }
        None => false,
    }
}

#[tauri::command]
fn set_minimize_to_tray(enabled: bool, state: State<TrayPrefs>) {
    state.minimize_to_tray.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn set_auto_sync_on_close(enabled: bool, state: State<TrayPrefs>) {
    state.auto_sync_on_close.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn confirm_app_exit(app: AppHandle, state: State<TrayPrefs>) {
    state.exiting.store(true, Ordering::Relaxed);
    app.exit(0);
}

#[tauri::command]
fn set_window_zoom(zoom_pct: f64, window: WebviewWindow) -> Result<(), String> {
    let clamped = zoom_pct.clamp(80.0, 130.0) / 100.0;
    window
        .set_zoom(clamped)
        .map_err(|e| format!("Falha ao aplicar zoom na janela: {e}"))
}

#[tauri::command]
fn set_launch_at_startup(enabled: bool) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| format!("Executável indisponível: {e}"))?;

    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        let key_path = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
        if enabled {
            let exe_arg = format!("\"{}\"", exe.to_string_lossy());
            let status = Command::new("reg")
                .args([
                    "add", key_path, "/v", "Kortex", "/t", "REG_SZ", "/d", &exe_arg, "/f",
                ])
                .status()
                .map_err(|e| format!("Erro ao configurar inicialização no Windows: {e}"))?;
            if !status.success() {
                return Err("Falha ao gravar chave Run no Registro do Windows.".into());
            }
        } else {
            let _ = Command::new("reg")
                .args(["delete", key_path, "/v", "Kortex", "/f"])
                .status();
        }
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        let home = std::env::var_os("HOME").ok_or_else(|| "HOME indisponível".to_string())?;
        let dir = PathBuf::from(home).join(".config/autostart");
        let desktop_file = dir.join("kortex.desktop");
        if enabled {
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let content = format!(
                "[Desktop Entry]\nType=Application\nName=Kortex\nExec=\"{}\"\nTerminal=false\nX-GNOME-Autostart-enabled=true\n",
                exe.to_string_lossy()
            );
            std::fs::write(&desktop_file, content).map_err(|e| e.to_string())?;
        } else {
            let _ = std::fs::remove_file(&desktop_file);
        }
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        let home = std::env::var_os("HOME").ok_or_else(|| "HOME indisponível".to_string())?;
        let dir = PathBuf::from(home).join("Library/LaunchAgents");
        let plist_file = dir.join("digital.orizn.kortex.plist");
        if enabled {
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let content = format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\"><dict><key>Label</key><string>digital.orizn.kortex</string><key>ProgramArguments</key><array><string>{}</string></array><key>RunAtLoad</key><true/></dict></plist>\n",
                exe.to_string_lossy()
            );
            std::fs::write(&plist_file, content).map_err(|e| e.to_string())?;
        } else {
            let _ = std::fs::remove_file(&plist_file);
        }
        return Ok(());
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    {
        let _ = enabled;
        Ok(())
    }
}

#[tauri::command]
fn take_pending_open_files(state: State<PendingFiles>) -> Vec<String> {
    match state.pending.lock() {
        Ok(mut guard) => std::mem::take(&mut *guard),
        Err(_) => Vec::new(),
    }
}

#[tauri::command]
fn read_pending_apkg_file(path: String, state: State<PendingFiles>) -> Result<Vec<u8>, String> {
    let allowed = state
        .allowed
        .lock()
        .map_err(|_| "Erro interno de bloqueio.".to_string())?;
    if !allowed.contains(&path) {
        return Err("Arquivo não autorizado para abertura automática.".into());
    }
    std::fs::read(&path).map_err(|e| format!("Falha ao ler pacote: {e}"))
}

fn main() {
    let mut initial_files = Vec::new();
    let mut allowed_files = HashSet::new();
    for arg in std::env::args_os().skip(1) {
        let pb = PathBuf::from(&arg);
        if is_supported_package_path(&pb) {
            if let Ok(canon) = std::fs::canonicalize(&pb) {
                let s = canon.to_string_lossy().to_string();
                allowed_files.insert(s.clone());
                initial_files.push(s);
            }
        }
    }

    tauri::Builder::default()
        .manage(TrayPrefs {
            minimize_to_tray: AtomicBool::new(true),
            auto_sync_on_close: AtomicBool::new(false),
            exiting: AtomicBool::new(false),
        })
        .manage(PendingFiles {
            pending: Mutex::new(initial_files),
            allowed: Mutex::new(allowed_files),
        })
        .invoke_handler(tauri::generate_handler![
            set_minimize_to_tray,
            set_auto_sync_on_close,
            confirm_app_exit,
            set_window_zoom,
            set_launch_at_startup,
            take_pending_open_files,
            read_pending_apkg_file,
        ])
        .setup(|app| {
            let show_item = MenuItem::with_id(app, "show", "Abrir Kortex", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Kortex — Repetição Espaçada & FSRS")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => {
                        let prefs = app.state::<TrayPrefs>();
                        if prefs.auto_sync_on_close.load(Ordering::Relaxed)
                            && !prefs.exiting.swap(true, Ordering::Relaxed)
                        {
                            if app.emit("kortex://before-close", ()).is_ok() {
                                let app_handle = app.clone();
                                std::thread::spawn(move || {
                                    std::thread::sleep(std::time::Duration::from_secs(5));
                                    app_handle.exit(0);
                                });
                                return;
                            }
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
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

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _tray = tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let prefs = window.state::<TrayPrefs>();
                if prefs.exiting.load(Ordering::Relaxed) {
                    return;
                }
                if prefs.minimize_to_tray.load(Ordering::Relaxed) {
                    let _ = window.hide();
                    api.prevent_close();
                    return;
                }
                if prefs.auto_sync_on_close.load(Ordering::Relaxed) {
                    prefs.exiting.store(true, Ordering::Relaxed);
                    let app_handle = window.app_handle().clone();
                    if app_handle.emit("kortex://before-close", ()).is_ok() {
                        api.prevent_close();
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_secs(5));
                            app_handle.exit(0);
                        });
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Kortex desktop application");
}
