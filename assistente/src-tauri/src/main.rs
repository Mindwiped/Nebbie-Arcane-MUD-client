// Evita la finestra di console aggiuntiva su Windows in release: NON TOGLIERE.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! Assistente Mudlet: app a parte che legge un profilo di Mudlet e aggiunge alias, trigger e
//! tasti ai file di Nebbie Client. Serve una volta sola, poi si può cancellare.

mod importa;
mod mudlet;
// lo stesso codice con cui il client legge e scrive i suoi file
#[path = "../../../src-tauri/src/storage.rs"]
#[allow(dead_code)]
mod storage;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager};

type CmdResult<T = ()> = Result<T, String>;

/// Cartella dati del client (identificatore in `src-tauri/tauri.conf.json`).
const CLIENT_ID: &str = "io.github.mindwiped.nebbie-client";

fn client_dir(app: &AppHandle) -> CmdResult<PathBuf> {
    // solo per lo sviluppo: prove su una copia dei dati
    #[cfg(debug_assertions)]
    if let Ok(d) = std::env::var("NEBBIE_DATI") {
        return Ok(PathBuf::from(d));
    }
    let dir = app.path().data_dir().map_err(|e| e.to_string())?;
    Ok(dir.join(CLIENT_ID))
}

/// Il client tiene i dati in memoria e li riscrive: con lui aperto non si tocca niente.
fn client_running() -> CmdResult<bool> {
    let no = |e: std::io::Error| format!("Non riesco a capire se Nebbie Client è aperto: {e}");
    if cfg!(windows) {
        let o = Command::new("tasklist")
            .args(["/FI", "IMAGENAME eq nebbie-client.exe", "/NH"])
            .output()
            .map_err(no)?;
        return Ok(String::from_utf8_lossy(&o.stdout).contains("nebbie-client.exe"));
    }
    let o = Command::new("pgrep")
        .args(["-x", "nebbie-client"])
        .output()
        .map_err(no)?;
    Ok(!o.stdout.is_empty())
}

fn need_closed() -> CmdResult {
    if client_running()? {
        return Err("Nebbie Client è aperto: chiudilo e riprova.".into());
    }
    Ok(())
}

#[tauri::command]
fn client_aperto() -> CmdResult<bool> {
    client_running()
}

#[tauri::command]
fn trova_profili(app: AppHandle) -> CmdResult<Vec<mudlet::Profile>> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    Ok(mudlet::profiles(&home))
}

#[tauri::command]
fn leggi_mudlet(percorso: String) -> CmdResult<Vec<String>> {
    mudlet::read(Path::new(&percorso)).map_err(|e| format!("Lettura non riuscita: {e}"))
}

/// I file del client che servono (`null` = non c'è). Errore se il client non è mai stato aperto.
#[tauri::command]
fn dati_client(app: AppHandle) -> CmdResult<BTreeMap<String, Option<String>>> {
    let dir = client_dir(&app)?;
    if !dir.is_dir() {
        return Err("Non trovo Nebbie Client: installalo e aprilo almeno una volta.".into());
    }
    let mut out = BTreeMap::new();
    for n in importa::FILES.iter().chain(&["profili", "abbreviazioni"]) {
        let c = storage::read(&dir, n).map_err(|e| format!("Lettura di {n}: {e}"))?;
        out.insert(n.to_string(), c);
    }
    Ok(out)
}

#[tauri::command]
fn importa(
    app: AppHandle,
    nuovi: BTreeMap<String, String>,
    letti: BTreeMap<String, Option<String>>,
) -> CmdResult {
    need_closed()?;
    let quando = chrono::Local::now().format("%d/%m/%Y %H:%M").to_string();
    importa::import(&client_dir(&app)?, nuovi, &letti, quando)
}

#[tauri::command]
fn ultima_importazione(app: AppHandle) -> CmdResult<Option<importa::Last>> {
    importa::last(&client_dir(&app)?).map_err(|e| e.to_string())
}

#[tauri::command]
fn annulla(app: AppHandle, forza: bool) -> CmdResult {
    need_closed()?;
    importa::undo(&client_dir(&app)?, forza)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            client_aperto,
            trova_profili,
            leggi_mudlet,
            dati_client,
            importa,
            ultima_importazione,
            annulla
        ])
        .run(tauri::generate_context!())
        .expect("avvio dell'assistente non riuscito");
}
