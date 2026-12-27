//! File di Mudlet, in sola lettura: profili (`current/*.xml`) e pacchetti (`.mpackage`).
//! Le parti con i dati di connessione e le variabili non escono mai da qui.

use serde::Serialize;
use std::fs;
use std::io::{self, Read};
use std::path::Path;
use std::time::UNIX_EPOCH;

const MAX_BYTES: u64 = 60 * 1024 * 1024;

#[derive(Serialize, Debug, PartialEq)]
pub struct Profile {
    pub nome: String,
    pub percorso: String,
    /// Millisecondi: ultimo salvataggio.
    pub modificato: u64,
}

fn bad(m: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, m)
}

/// L'ultimo salvataggio di ogni profilo.
pub fn profiles(home: &Path) -> Vec<Profile> {
    let mut out = Vec::new();
    let Ok(dirs) = fs::read_dir(home.join(".config/mudlet/profiles")) else {
        return out;
    };
    for d in dirs.flatten() {
        let Ok(files) = fs::read_dir(d.path().join("current")) else {
            continue;
        };
        let last = files
            .flatten()
            .filter(|f| f.path().extension().is_some_and(|e| e == "xml"))
            .filter_map(|f| {
                let t = f.metadata().ok()?.modified().ok()?;
                let ms = t.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64;
                Some((ms, f.path()))
            })
            .max();
        if let Some((modificato, p)) = last {
            out.push(Profile {
                nome: d.file_name().to_string_lossy().into_owned(),
                percorso: p.to_string_lossy().into_owned(),
                modificato,
            });
        }
    }
    out.sort_by_key(|p| std::cmp::Reverse(p.modificato));
    out
}

/// Toglie `<tag>…</tag>` (dati di connessione, variabili) prima di passare il testo oltre.
fn strip(mut xml: String, tag: &str) -> io::Result<String> {
    let (open, close) = (format!("<{tag}"), format!("</{tag}>"));
    while let Some(a) = xml.find(&open) {
        let end = xml[a..].find('>').ok_or_else(|| bad("file incompleto"))? + a;
        let b = if xml[..end].ends_with('/') {
            end + 1
        } else {
            xml[a..]
                .find(&close)
                .map(|i| a + i + close.len())
                .ok_or_else(|| bad("file incompleto"))?
        };
        xml.replace_range(a..b, "");
    }
    Ok(xml)
}

fn clean(xml: String) -> io::Result<String> {
    strip(strip(xml, "HostPackage")?, "VariablePackage")
}

/// I documenti XML di un file: uno per un profilo, uno o più per un pacchetto.
pub fn read(path: &Path) -> io::Result<Vec<String>> {
    if fs::metadata(path)?.len() > MAX_BYTES {
        return Err(bad("il file è troppo grande"));
    }
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "xml" => Ok(vec![clean(fs::read_to_string(path)?)?]),
        "mpackage" | "zip" => {
            let mut z = zip::ZipArchive::new(fs::File::open(path)?).map_err(io::Error::other)?;
            let mut out = Vec::new();
            let mut left = MAX_BYTES;
            for i in 0..z.len() {
                let f = z.by_index(i).map_err(io::Error::other)?;
                if !f.name().to_lowercase().ends_with(".xml") {
                    continue;
                }
                let mut s = String::new();
                left -= f.take(left).read_to_string(&mut s)? as u64;
                if left == 0 {
                    return Err(bad("il pacchetto è troppo grande"));
                }
                if s.contains("<MudletPackage") {
                    out.push(clean(s)?);
                }
            }
            if out.is_empty() {
                return Err(bad("nel pacchetto non ci sono alias, trigger o tasti"));
            }
            Ok(out)
        }
        _ => Err(bad("serve un file .xml o .mpackage")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::path::PathBuf;

    fn tmp(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("assistente-{n}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    const XML: &str = "<MudletPackage><HostPackage><Host><pass>segreto</pass></Host></HostPackage>\
        <AliasPackage/><VariablePackage><x>segreto</x></VariablePackage></MudletPackage>";

    #[test]
    fn i_dati_di_connessione_non_escono() {
        let d = tmp("xml");
        let f = d.join("a.xml");
        fs::write(&f, XML).unwrap();
        assert_eq!(
            read(&f).unwrap(),
            vec!["<MudletPackage><AliasPackage/></MudletPackage>"]
        );
        assert_eq!(strip("<a><H/>x</a>".into(), "H").unwrap(), "<a>x</a>");
        assert!(strip("<H><b>".into(), "H").is_err());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn pacchetto_mpackage() {
        let d = tmp("zip");
        let f = d.join("p.mpackage");
        let mut z = zip::ZipWriter::new(fs::File::create(&f).unwrap());
        let o = zip::write::SimpleFileOptions::default();
        for (n, c) in [("config.lua", "x"), ("altro.xml", "<a/>"), ("p.xml", XML)] {
            z.start_file(n, o).unwrap();
            z.write_all(c.as_bytes()).unwrap();
        }
        z.finish().unwrap();
        let r = read(&f).unwrap();
        assert_eq!(r.len(), 1);
        assert!(!r[0].contains("segreto"));
        fs::write(d.join("p.txt"), "").unwrap();
        assert!(read(&d.join("p.txt")).is_err());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn profili_ultimo_salvataggio() {
        let d = tmp("prof");
        let c = d.join(".config/mudlet/profiles/Uno/current");
        fs::create_dir_all(&c).unwrap();
        fs::create_dir_all(d.join(".config/mudlet/profiles/Vuoto/current")).unwrap();
        fs::write(c.join("1.xml"), "").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        fs::write(c.join("2.xml"), "").unwrap();
        fs::write(c.join("note.txt"), "").unwrap();
        let p = profiles(&d);
        assert_eq!(p.len(), 1);
        assert_eq!(p[0].nome, "Uno");
        assert!(p[0].percorso.ends_with("2.xml"));
        assert!(profiles(&d.join("manca")).is_empty());
        fs::remove_dir_all(d).unwrap();
    }
}
