//! Log também em arquivo: `spider-pet.log` na pasta da config.
//!
//! Por quê: no Windows o exe de release roda sem console, então o log do terminal
//! some. Sem o arquivo, um erro na janela do personagem (ex.: WebGL indisponível)
//! não deixa rastro nenhum. O arquivo é recriado a cada início e para de crescer
//! em `MAX_BYTES`. Ele recebe o mesmo texto do terminal (nunca a chave da IA nem os
//! valores da config; ver ARQUITETURA.md).

use std::fs::File;
use std::io::{self, Write};
use std::path::Path;
use std::sync::Mutex;

const MAX_BYTES: u64 = 2 * 1024 * 1024;

struct Sink {
    file: Option<File>,
    written: u64,
    /// Linhas de antes de saber a pasta da config (o log começa antes do `setup`).
    early: Vec<u8>,
}

static SINK: Mutex<Sink> = Mutex::new(Sink { file: None, written: 0, early: Vec::new() });

/// Destino do `env_logger`: escreve no terminal e no arquivo.
pub struct Tee;

impl Write for Tee {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let _ = io::stderr().write_all(buf);
        let mut guard = SINK.lock().unwrap_or_else(|e| e.into_inner());
        let s = &mut *guard;
        if let Some(f) = s.file.as_mut() {
            if s.written < MAX_BYTES {
                let _ = f.write_all(buf);
                s.written += buf.len() as u64;
            }
        } else if s.early.len() < 64 * 1024 {
            s.early.extend_from_slice(buf);
        }
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        let _ = io::stderr().flush();
        if let Some(f) = SINK.lock().unwrap_or_else(|e| e.into_inner()).file.as_mut() {
            let _ = f.flush();
        }
        Ok(())
    }
}

/// Abre o arquivo na pasta da config e grava as linhas que vieram antes.
pub fn open(config_dir: &Path) {
    let _ = std::fs::create_dir_all(config_dir);
    let path = config_dir.join("spider-pet.log");
    match File::create(&path) {
        Ok(mut f) => {
            let mut s = SINK.lock().unwrap_or_else(|e| e.into_inner());
            let early = std::mem::take(&mut s.early);
            let _ = f.write_all(&early);
            s.written = early.len() as u64;
            s.file = Some(f);
        }
        Err(e) => eprintln!("não deu para criar {}: {e}", path.display()),
    }
}
