//! Ultima versione pubblicata su GitHub. Gli indirizzi sono fissi: il frontend (e gli script
//! utente) non possono far aprire o scaricare altro. Si usa il `curl` del sistema, presente su
//! macOS e Windows 10+, così l'app non si porta dietro una libreria HTTP.

use std::process::Command;

const API: &str = "https://api.github.com/repos/Mindwiped/Nebbie-Arcane-MUD-client/releases/latest";
const PAGE: &str = "https://github.com/Mindwiped/Nebbie-Arcane-MUD-client/releases/latest";

fn command(program: &str) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: niente finestra nera
    }
    c
}

/// Corpo e codice HTTP (sull'ultima riga) → versione; `None` se non c'è ancora una release.
fn parse(out: &str) -> Result<Option<String>, String> {
    let (body, code) = out.rsplit_once('\n').unwrap_or(("", out));
    match code.trim() {
        "200" => {
            let v: serde_json::Value =
                serde_json::from_str(body).map_err(|e| format!("risposta non valida: {e}"))?;
            let tag = v["tag_name"].as_str().ok_or("risposta senza versione")?;
            Ok(Some(tag.to_string()))
        }
        "404" => Ok(None),
        "000" => Err("GitHub non raggiungibile".into()),
        c => Err(format!("GitHub ha risposto {c}")),
    }
}

/// Bloccante (al massimo 10 secondi). Non manda dati: solo la richiesta della pagina.
pub fn latest() -> Result<Option<String>, String> {
    let curl = if cfg!(windows) {
        r"C:\Windows\System32\curl.exe"
    } else {
        "/usr/bin/curl"
    };
    let out = command(curl)
        // -q: ignora il file di configurazione dell'utente
        .args(["-q", "-s", "--proto", "=https", "--max-time", "10"])
        .args(["--max-filesize", "1000000", "-A", "nebbie-client"])
        .args(["-w", "\n%{http_code}", API])
        .output()
        .map_err(|e| format!("curl: {e}"))?;
    parse(&String::from_utf8_lossy(&out.stdout))
}

/// Apre la pagina di download nel browser dell'utente.
pub fn open_page() -> Result<(), String> {
    let program = if cfg!(target_os = "macos") {
        "/usr/bin/open"
    } else if cfg!(windows) {
        "explorer"
    } else {
        "xdg-open"
    };
    command(program)
        .arg(PAGE)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Non riesco ad aprire il browser: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn risposte_di_github() {
        assert_eq!(
            parse("{\"tag_name\": \"v0.3.0\",\n\"name\": \"x\"}\n200"),
            Ok(Some("v0.3.0".into()))
        );
        assert_eq!(parse("{\"message\": \"Not Found\"}\n404"), Ok(None));
        assert!(parse("\n000").is_err());
        assert!(parse("{}\n403").is_err());
        assert!(parse("<html>\n200").is_err());
        assert!(parse("{}\n200").is_err());
        assert!(parse("").is_err());
    }

    /// Contro GitHub vero: `cargo test -- --ignored github_vero`.
    #[test]
    #[ignore = "usa la rete"]
    fn github_vero() {
        let v = latest();
        println!("{v:?}");
        assert!(v.is_ok());
    }
}
