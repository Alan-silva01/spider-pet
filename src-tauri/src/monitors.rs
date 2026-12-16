//! Espaço virtual unificado entre monitores.
//!
//! ## O problema
//! Cada monitor tem posição e tamanho em **pixels físicos** e uma escala (DPI) própria.
//! O personagem e a física precisam de **um único sistema de coordenadas contínuo**,
//! para que ele atravesse de um monitor para o outro sem salto.
//!
//! ## A unidade virtual ("v")
//! O jeito "certo" depende de como cada sistema monta a área de trabalho:
//!
//! - **macOS**: o sistema organiza os monitores em *pontos* (pixels lógicos). O Tauri
//!   entrega `posição física = pontos × escala do próprio monitor`. Dividindo pela escala
//!   do próprio monitor voltamos aos pontos, que já são contínuos entre telas.
//!   Então: `1 v = 1 ponto` e `css_per_v = 1` em todo monitor.
//!
//! - **Windows** (DPI por monitor): a área de trabalho é montada em *pixels físicos*;
//!   monitores vizinhos encostam em pixels físicos. Se dividíssemos cada um pela própria
//!   escala, apareceriam buracos ou sobreposições na fronteira. Por isso usamos uma escala
//!   de referência única (a do monitor principal): `v = físico / escala_ref`.
//!   Dentro de um monitor com escala `s`, cada `v` vale `escala_ref / s` pixels CSS.
//!
//! ## Conversão usada pelo frontend
//! `css_local = (v - origem_v_do_monitor) × css_per_v`
//!
//! A física sempre roda em `v`. Cada janela só converte na hora de desenhar.

use serde::{Deserialize, Serialize};

/// Dados crus de um monitor, como o sistema informa (pixels físicos).
#[derive(Debug, Clone, PartialEq)]
pub struct RawMonitor {
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    /// Área útil (sem barra de tarefas / Dock / barra de menus), em pixels físicos.
    pub work_x: i32,
    pub work_y: i32,
    pub work_width: u32,
    pub work_height: u32,
    pub scale: f64,
    pub is_primary: bool,
}

/// Retângulo em unidades virtuais.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct RectV {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl RectV {
    pub fn right(&self) -> f64 { self.x + self.width }
    pub fn bottom(&self) -> f64 { self.y + self.height }
    #[allow(dead_code)] // usado nos testes e pela física no Rust (marco 6)
    pub fn contains(&self, px: f64, py: f64) -> bool {
        px >= self.x && px < self.right() && py >= self.y && py < self.bottom()
    }
}

/// Monitor já convertido para o espaço virtual. É o que vai para o frontend.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorV {
    /// Índice estável dentro da lista atual (0, 1, 2...). O rótulo da janela é `pet-<id>`.
    pub id: usize,
    pub name: String,
    /// Monitor inteiro, em v.
    pub bounds: RectV,
    /// Área útil, em v. O "chão" padrão é `work_area.bottom()`.
    pub work_area: RectV,
    /// Escala de DPI do próprio monitor (1.0, 1.25, 1.5, 2.0...).
    pub scale: f64,
    /// Quantos pixels CSS do webview desse monitor valem 1 v.
    pub css_per_v: f64,
    pub is_primary: bool,
    /// Posição e tamanho físicos da janela que cobre o monitor.
    pub physical_x: i32,
    pub physical_y: i32,
    pub physical_width: u32,
    pub physical_height: u32,
}

/// Layout completo: monitores e o retângulo que envolve todos.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    pub monitors: Vec<MonitorV>,
    pub union: RectV,
    /// Escala de referência usada no modo "físico" (Windows). No macOS é sempre 1.
    pub reference_scale: f64,
}

/// Como o sistema monta a área de trabalho.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DesktopModel {
    /// macOS: posições em pontos × escala do próprio monitor.
    Points,
    /// Windows/Linux X11: posições em pixels físicos contínuos.
    Physical,
}

impl DesktopModel {
    pub fn current() -> Self {
        if cfg!(target_os = "macos") { DesktopModel::Points } else { DesktopModel::Physical }
    }
}

fn sane_scale(s: f64) -> f64 {
    if s.is_finite() && s > 0.1 { s } else { 1.0 }
}

/// Converte a lista crua para o espaço virtual.
pub fn build_layout(raw: &[RawMonitor], model: DesktopModel) -> Layout {
    let reference_scale = match model {
        DesktopModel::Points => 1.0,
        DesktopModel::Physical => raw
            .iter()
            .find(|m| m.is_primary)
            .or_else(|| raw.first())
            .map(|m| sane_scale(m.scale))
            .unwrap_or(1.0),
    };

    let monitors: Vec<MonitorV> = raw
        .iter()
        .enumerate()
        .map(|(id, m)| {
            let s = sane_scale(m.scale);
            // Divisor que leva pixels físicos deste monitor para v.
            let div = match model {
                DesktopModel::Points => s,
                DesktopModel::Physical => reference_scale,
            };
            let to_v = |x: i32, y: i32, w: u32, h: u32| RectV {
                x: x as f64 / div,
                y: y as f64 / div,
                width: w as f64 / div,
                height: h as f64 / div,
            };
            MonitorV {
                id,
                name: m.name.clone(),
                bounds: to_v(m.x, m.y, m.width, m.height),
                work_area: to_v(m.work_x, m.work_y, m.work_width, m.work_height),
                scale: s,
                // css = físico / s ; v = físico / div  ⇒  css/v = div / s
                css_per_v: div / s,
                is_primary: m.is_primary,
                physical_x: m.x,
                physical_y: m.y,
                physical_width: m.width,
                physical_height: m.height,
            }
        })
        .collect();

    let union = union_of(monitors.iter().map(|m| m.bounds));
    Layout { monitors, union, reference_scale }
}

fn union_of(rects: impl Iterator<Item = RectV>) -> RectV {
    let mut it = rects.peekable();
    if it.peek().is_none() {
        return RectV { x: 0.0, y: 0.0, width: 0.0, height: 0.0 };
    }
    let (mut l, mut t, mut r, mut b) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    for rc in it {
        l = l.min(rc.x);
        t = t.min(rc.y);
        r = r.max(rc.right());
        b = b.max(rc.bottom());
    }
    RectV { x: l, y: t, width: r - l, height: b - t }
}

#[allow(dead_code)] // usado pela física a partir do marco 2
impl Layout {
    /// Monitor que contém o ponto (em v), se houver.
    pub fn monitor_at(&self, x: f64, y: f64) -> Option<&MonitorV> {
        self.monitors.iter().find(|m| m.bounds.contains(x, y))
    }

    /// Converte um ponto em v para pixels CSS locais da janela do monitor.
    pub fn to_local_css(&self, monitor_id: usize, x: f64, y: f64) -> Option<(f64, f64)> {
        let m = self.monitors.get(monitor_id)?;
        Some(((x - m.bounds.x) * m.css_per_v, (y - m.bounds.y) * m.css_per_v))
    }
}

// ---------------------------------------------------------------- testes

#[cfg(test)]
mod tests {
    use super::*;

    fn raw(name: &str, x: i32, y: i32, w: u32, h: u32, scale: f64, primary: bool) -> RawMonitor {
        RawMonitor {
            name: name.into(),
            x, y, width: w, height: h,
            work_x: x, work_y: y, work_width: w, work_height: h.saturating_sub((40.0 * scale) as u32),
            scale, is_primary: primary,
        }
    }

    #[test]
    fn single_monitor_physical_100() {
        let l = build_layout(&[raw("A", 0, 0, 1920, 1080, 1.0, true)], DesktopModel::Physical);
        assert_eq!(l.monitors[0].bounds, RectV { x: 0.0, y: 0.0, width: 1920.0, height: 1080.0 });
        assert_eq!(l.monitors[0].css_per_v, 1.0);
        assert_eq!(l.monitors[0].work_area.bottom(), 1040.0);
    }

    /// Windows: principal 4K a 150% e secundário 1080p a 100% à direita.
    /// No desktop físico eles encostam em x = 3840. No espaço v também têm de encostar.
    #[test]
    fn windows_mixed_dpi_monitors_stay_adjacent() {
        let l = build_layout(
            &[raw("4K", 0, 0, 3840, 2160, 1.5, true), raw("FHD", 3840, 0, 1920, 1080, 1.0, false)],
            DesktopModel::Physical,
        );
        let (a, b) = (&l.monitors[0], &l.monitors[1]);
        assert_eq!(l.reference_scale, 1.5);
        assert!((a.bounds.right() - b.bounds.x).abs() < 1e-9, "sem buraco nem sobreposição");
        // No principal, 1 v = 1 px CSS. No de 100%, 1 v = 1,5 px CSS (= 1,5 px físico).
        assert!((a.css_per_v - 1.0).abs() < 1e-9);
        assert!((b.css_per_v - 1.5).abs() < 1e-9);
        // A largura do secundário em CSS local precisa dar exatamente 1920 px.
        assert!((b.bounds.width * b.css_per_v - 1920.0).abs() < 1e-9);
        assert!((a.bounds.width * a.css_per_v - 2560.0).abs() < 1e-9);
    }

    /// macOS: Retina (2x) com monitor externo 1x à esquerda (posição negativa).
    #[test]
    fn macos_points_with_negative_origin() {
        // Retina 1512x982 pontos → 3024x1964 físicos. Externo 1920x1080 pontos a x = -1920 pontos.
        let l = build_layout(
            &[raw("Retina", 0, 0, 3024, 1964, 2.0, true), raw("Ext", -1920, 0, 1920, 1080, 1.0, false)],
            DesktopModel::Points,
        );
        let (a, b) = (&l.monitors[0], &l.monitors[1]);
        assert_eq!(a.bounds, RectV { x: 0.0, y: 0.0, width: 1512.0, height: 982.0 });
        assert_eq!(b.bounds.x, -1920.0);
        assert_eq!(b.bounds.right(), a.bounds.x, "encostados em pontos");
        assert_eq!(a.css_per_v, 1.0);
        assert_eq!(b.css_per_v, 1.0);
        assert_eq!(l.union, RectV { x: -1920.0, y: 0.0, width: 3432.0, height: 1080.0 });
    }

    #[test]
    fn monitor_at_and_local_css() {
        let l = build_layout(
            &[raw("A", 0, 0, 1920, 1080, 1.0, true), raw("B", 1920, -200, 1280, 1024, 1.25, false)],
            DesktopModel::Physical,
        );
        assert_eq!(l.monitor_at(100.0, 100.0).unwrap().id, 0);
        assert_eq!(l.monitor_at(1920.0, 0.0).unwrap().id, 1, "borda esquerda pertence ao monitor B");
        assert!(l.monitor_at(5000.0, 0.0).is_none());
        // Ponto (2020, -100) v → B começa em (1920, -200) v; css_per_v = 1/1.25 = 0.8.
        let (cx, cy) = l.to_local_css(1, 2020.0, -100.0).unwrap();
        assert!((cx - 80.0).abs() < 1e-9);
        assert!((cy - 80.0).abs() < 1e-9);
    }

    #[test]
    fn primary_is_reference_even_if_not_first() {
        let l = build_layout(
            &[raw("B", -1280, 0, 1280, 1024, 1.0, false), raw("A", 0, 0, 2560, 1440, 1.25, true)],
            DesktopModel::Physical,
        );
        assert_eq!(l.reference_scale, 1.25);
        assert!((l.monitors[0].bounds.right() - l.monitors[1].bounds.x).abs() < 1e-9);
    }

    #[test]
    fn bad_scale_is_treated_as_one() {
        let l = build_layout(&[raw("A", 0, 0, 800, 600, 0.0, true)], DesktopModel::Points);
        assert_eq!(l.monitors[0].scale, 1.0);
        assert_eq!(l.monitors[0].bounds.width, 800.0);
    }

    #[test]
    fn empty_list() {
        let l = build_layout(&[], DesktopModel::Physical);
        assert!(l.monitors.is_empty());
        assert_eq!(l.union.width, 0.0);
    }
}
