//! Scrittura nei file del client: tutto o niente, con il contenuto di prima messo da parte.

use crate::storage;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;

/// Gli unici file che si possono cambiare.
pub const FILES: [&str; 3] = ["automazioni", "pulsanti", "script"];
/// Le importazioni fatte, per annullarle.
const HISTORY: &str = "importazioni_mudlet";
/// Quante se ne tengono.
const KEEP: usize = 5;

type Contents = BTreeMap<String, Option<String>>;

#[derive(Serialize, Deserialize, Clone, Debug)]
struct Import {
    quando: String,
    prima: Contents,
    dopo: BTreeMap<String, String>,
}

#[derive(Serialize, Deserialize, Default)]
struct History {
    versione: u32,
    importazioni: Vec<Import>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Last {
    pub quando: String,
    /// File cambiati dopo l'importazione: annullando si perdono quelle modifiche.
    pub cambiati: Vec<String>,
}

fn history(dir: &Path) -> io::Result<History> {
    Ok(match storage::read(dir, HISTORY)? {
        Some(s) => serde_json::from_str(&s)?,
        None => History {
            versione: 1,
            ..Default::default()
        },
    })
}

fn put(dir: &Path, name: &str, content: Option<&str>) -> io::Result<()> {
    match content {
        Some(c) => storage::write(dir, name, c),
        None => match fs::remove_file(dir.join(format!("{name}.json"))) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        },
    }
}

/// `letti`: quello che c'era quando l'utente ha scelto. Se è cambiato non si scrive niente.
pub fn import(
    dir: &Path,
    nuovi: BTreeMap<String, String>,
    letti: &Contents,
    quando: String,
) -> Result<(), String> {
    let err = |e: io::Error| format!("Scrittura non riuscita: {e}");
    if nuovi.is_empty() {
        return Err("Non c'è niente da importare.".into());
    }
    let mut prima = Contents::new();
    for name in nuovi.keys() {
        if !FILES.contains(&name.as_str()) {
            return Err(format!("File non previsto: {name}"));
        }
        let now = storage::read(dir, name).map_err(err)?;
        if letti.get(name) != Some(&now) {
            return Err(
                "I dati del client sono cambiati nel frattempo: rileggili e riprova.".into(),
            );
        }
        prima.insert(name.clone(), now);
    }
    // prima il modo di tornare indietro, poi le modifiche
    let mut h = history(dir).map_err(err)?;
    h.importazioni.push(Import {
        quando,
        prima: prima.clone(),
        dopo: nuovi.clone(),
    });
    let extra = h.importazioni.len().saturating_sub(KEEP);
    h.importazioni.drain(..extra);
    let save = |h: &History| -> io::Result<()> {
        storage::write(dir, HISTORY, &serde_json::to_string(h)?)
    };
    save(&h).map_err(err)?;
    for (name, content) in &nuovi {
        if let Err(e) = storage::write(dir, name, content) {
            for (n, c) in &prima {
                let _ = put(dir, n, c.as_deref());
            }
            h.importazioni.pop();
            let _ = save(&h);
            return Err(err(e));
        }
    }
    Ok(())
}

pub fn last(dir: &Path) -> io::Result<Option<Last>> {
    let h = history(dir)?;
    let Some(i) = h.importazioni.last() else {
        return Ok(None);
    };
    let mut cambiati = Vec::new();
    for (name, content) in &i.dopo {
        if storage::read(dir, name)?.as_ref() != Some(content) {
            cambiati.push(name.clone());
        }
    }
    Ok(Some(Last {
        quando: i.quando.clone(),
        cambiati,
    }))
}

/// Rimette i file com'erano prima dell'ultima importazione.
pub fn undo(dir: &Path, forza: bool) -> Result<(), String> {
    let err = |e: io::Error| format!("Annullamento non riuscito: {e}");
    let l = last(dir)
        .map_err(err)?
        .ok_or("Nessuna importazione da annullare.")?;
    if !l.cambiati.is_empty() && !forza {
        return Err("Dopo l'importazione hai cambiato qualcosa nel client.".into());
    }
    let mut h = history(dir).map_err(err)?;
    let i = h
        .importazioni
        .pop()
        .ok_or("Nessuna importazione da annullare.")?;
    for (name, content) in &i.prima {
        put(dir, name, content.as_deref()).map_err(err)?;
    }
    let s = serde_json::to_string(&h).map_err(|e| e.to_string())?;
    storage::write(dir, HISTORY, &s).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(n: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("assistente-imp-{n}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }
    fn map(v: &[(&str, &str)]) -> BTreeMap<String, String> {
        v.iter()
            .map(|(a, b)| (a.to_string(), b.to_string()))
            .collect()
    }
    fn letti(d: &Path) -> Contents {
        FILES
            .iter()
            .map(|n| (n.to_string(), storage::read(d, n).unwrap()))
            .collect()
    }

    #[test]
    fn importa_e_annulla() {
        let d = tmp("giro");
        storage::write(&d, "automazioni", "vecchio").unwrap();
        let l = letti(&d);
        import(
            &d,
            map(&[("automazioni", "nuovo"), ("script", "s")]),
            &l,
            "oggi".into(),
        )
        .unwrap();
        assert_eq!(storage::read(&d, "automazioni").unwrap().unwrap(), "nuovo");
        assert_eq!(last(&d).unwrap().unwrap().cambiati, Vec::<String>::new());
        undo(&d, false).unwrap();
        assert_eq!(letti(&d), l);
        assert_eq!(last(&d).unwrap(), None);
        assert!(undo(&d, false).is_err());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn dati_cambiati_nel_frattempo() {
        let d = tmp("corsa");
        let l = letti(&d);
        storage::write(&d, "automazioni", "del client").unwrap();
        assert!(import(&d, map(&[("automazioni", "x")]), &l, "".into()).is_err());
        assert_eq!(
            storage::read(&d, "automazioni").unwrap().unwrap(),
            "del client"
        );
        assert!(import(&d, map(&[("profili", "x")]), &l, "".into()).is_err());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn annullare_non_butta_modifiche_senza_dirlo() {
        let d = tmp("mod");
        fs::create_dir_all(&d).unwrap();
        import(&d, map(&[("script", "a")]), &letti(&d), "".into()).unwrap();
        storage::write(&d, "script", "cambiato dal client").unwrap();
        assert_eq!(last(&d).unwrap().unwrap().cambiati, vec!["script"]);
        assert!(undo(&d, false).is_err());
        assert_eq!(
            storage::read(&d, "script").unwrap().unwrap(),
            "cambiato dal client"
        );
        undo(&d, true).unwrap();
        assert_eq!(storage::read(&d, "script").unwrap(), None);
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn scrittura_a_meta_si_disfa() {
        let d = tmp("meta");
        storage::write(&d, "automazioni", "vecchio").unwrap();
        let l = letti(&d);
        // una cartella al posto del file: la seconda scrittura non può riuscire
        fs::create_dir_all(d.join("script.json.tmp")).unwrap();
        assert!(
            import(
                &d,
                map(&[("automazioni", "nuovo"), ("script", "s")]),
                &l,
                "".into()
            )
            .is_err()
        );
        assert_eq!(
            storage::read(&d, "automazioni").unwrap().unwrap(),
            "vecchio"
        );
        assert_eq!(last(&d).unwrap(), None);
        fs::remove_dir_all(d).unwrap();
    }
}
