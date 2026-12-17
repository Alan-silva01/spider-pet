//! Desenho nativo do Teia (macOS): placa de vídeo direto, sem passar pelo WebView.
//!
//! Por quê: medido em 16/12/2026, cada quadro desenhado pelo WebView custa ~0,5% de CPU
//! (qualquer coisa: 3D, uma bolinha 2D ou só limpar). A 30 quadros/s, ~14%. Aqui o
//! Teia vira uma camada `CAMetalLayer` própria, por cima da janela transparente de cada
//! monitor, desenhada com `wgpu` (Metal). O WebView fica parado (só balão e teia).
//!
//! Como funciona:
//! - `native_model` (uma vez): a janela principal manda as malhas do boneco (as mesmas
//!   do Three.js: posições, normais, índices e materiais), em binário.
//! - `native_frame` (cada quadro): manda onde ele está e a matriz de cada peça. Aqui a
//!   camada é posicionada no monitor certo e o boneco é desenhado.
//!
//! Tudo roda na thread principal (comandos síncronos do Tauri), onde o AppKit exige.
//! Se algo falhar, o frontend volta para o desenho pelo WebView.

#[cfg(target_os = "macos")]
mod mac;
#[cfg(target_os = "macos")]
pub use mac::*;

/// Fora do macOS: ainda sem desenho nativo (o WebView desenha).
#[cfg(not(target_os = "macos"))]
mod other {
    #[derive(Default)]
    pub struct NativeRender;

    impl NativeRender {
        pub fn init() -> Self {
            Self
        }
        pub fn available(&self) -> bool {
            false
        }
    }

    #[tauri::command]
    pub fn native_model(_request: tauri::ipc::Request<'_>) -> Result<(), String> {
        Err("desenho nativo indisponível neste sistema".into())
    }

    #[tauri::command]
    pub fn native_frame(_request: tauri::ipc::Request<'_>) -> Result<(), String> {
        Err("desenho nativo indisponível neste sistema".into())
    }
}
#[cfg(not(target_os = "macos"))]
pub use other::*;

/// Caixa de desenho em volta do personagem, em alturas (igual a `BOX` em frame.ts).
pub const BOX_LEFT: f32 = -0.85;
pub const BOX_RIGHT: f32 = 0.85;
pub const BOX_TOP: f32 = 1.3;
pub const BOX_BOTTOM: f32 = -0.3;

/// Câmera ortográfica do Three.js (caixa BOX, perto −10, longe 10, câmera em z = 5)
/// para a profundidade 0..1 do wgpu. Coluna a coluna.
pub fn view_proj() -> [[f32; 4]; 4] {
    let (l, r, t, b) = (BOX_LEFT, BOX_RIGHT, BOX_TOP, BOX_BOTTOM);
    let sx = 2.0 / (r - l);
    let sy = 2.0 / (t - b);
    [
        [sx, 0.0, 0.0, 0.0],
        [0.0, sy, 0.0, 0.0],
        // profundidade = (15 − z) / 20  (z = 1 mais perto da câmera → menor)
        [0.0, 0.0, -1.0 / 20.0, 0.0],
        [-(r + l) / (r - l), -(t + b) / (t - b), 15.0 / 20.0, 1.0],
    ]
}

/// Malhas do boneco, lidas do binário que a janela principal manda.
#[derive(Debug, PartialEq)]
pub struct ModelData {
    /// Por peça: [r, g, b, opacidade, rugosidade, metal, 0, 0, er, eg, eb, 0] (cores lineares).
    pub materials: Vec<[f32; 12]>,
    /// Por vértice: [px, py, pz, nx, ny, nz, peça].
    pub vertices: Vec<[f32; 7]>,
    pub indices: Vec<u32>,
    /// Os primeiros `opaque_count` índices são das peças opacas; o resto, transparentes.
    pub opaque_count: u32,
}

fn read_u32(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}
fn read_f32(b: &[u8], i: usize) -> f32 {
    f32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}

/// Formato: u32 [peças, vértices, índices, índices opacos], depois materiais (12 f32
/// por peça), vértices (7 f32) e índices (u32). Tudo little-endian. Valida tudo.
pub fn parse_model(b: &[u8]) -> Result<ModelData, String> {
    if b.len() < 16 {
        return Err("modelo curto demais".into());
    }
    let (m, v, i, io) = (read_u32(b, 0) as usize, read_u32(b, 4) as usize, read_u32(b, 8) as usize, read_u32(b, 12));
    if m == 0 || m > 256 || v == 0 || v > 300_000 || i == 0 || i > 900_000 || i % 3 != 0 || io as usize > i || io % 3 != 0 {
        return Err("modelo com tamanhos inválidos".into());
    }
    let expected = 16 + m * 48 + v * 28 + i * 4;
    if b.len() != expected {
        return Err("modelo com tamanho de arquivo inválido".into());
    }
    let mut p = 16;
    let mut materials = Vec::with_capacity(m);
    for _ in 0..m {
        let mut a = [0f32; 12];
        for x in a.iter_mut() {
            *x = read_f32(b, p);
            p += 4;
        }
        if a.iter().any(|x| !x.is_finite()) {
            return Err("material inválido".into());
        }
        materials.push(a);
    }
    let mut vertices = Vec::with_capacity(v);
    for _ in 0..v {
        let mut a = [0f32; 7];
        for x in a.iter_mut() {
            *x = read_f32(b, p);
            p += 4;
        }
        if a.iter().any(|x| !x.is_finite()) || a[6] < 0.0 || a[6] as usize >= m {
            return Err("vértice inválido".into());
        }
        vertices.push(a);
    }
    let mut indices = Vec::with_capacity(i);
    for _ in 0..i {
        let x = read_u32(b, p);
        p += 4;
        if x as usize >= v {
            return Err("índice inválido".into());
        }
        indices.push(x);
    }
    Ok(ModelData { materials, vertices, indices, opaque_count: io })
}

/// Um quadro: onde está o pé (v), a altura (v), a sombra e a matriz de cada peça.
#[derive(Debug, PartialEq)]
pub struct FrameData {
    pub x: f64,
    pub y: f64,
    pub height_v: f64,
    /// Opacidade da sombra (0 = sem sombra), altura dela (alturas) e espalhamento.
    pub shadow: [f32; 3],
    /// Resolução pedida pela qualidade (1, 1,5 ou 3 pixels por ponto).
    pub render_scale: f32,
    /// 16 números por peça (coluna a coluna, em alturas, pé na origem). Peça escondida = zeros.
    pub matrices: Vec<[f32; 16]>,
}

/// Formato (f32): [x, y, alturaV, sombraOpac, sombraY, sombraEsp, escala, peças, matrizes...].
pub fn parse_frame(b: &[u8], mesh_count: usize) -> Result<FrameData, String> {
    if b.len() % 4 != 0 || b.len() < 32 {
        return Err("quadro curto demais".into());
    }
    let f: Vec<f32> = (0..b.len() / 4).map(|k| read_f32(b, k * 4)).collect();
    if f.iter().any(|x| !x.is_finite()) {
        return Err("quadro com número inválido".into());
    }
    let n = f[7] as usize;
    if n != mesh_count || f.len() != 8 + n * 16 {
        return Err("quadro não combina com o modelo".into());
    }
    if !(8.0..=4000.0).contains(&f[2]) || f[0].abs() > 1e6 || f[1].abs() > 1e6 {
        return Err("posição ou altura fora do esperado".into());
    }
    let matrices = (0..n)
        .map(|k| {
            let mut a = [0f32; 16];
            a.copy_from_slice(&f[8 + k * 16..8 + (k + 1) * 16]);
            a
        })
        .collect();
    Ok(FrameData {
        x: f[0] as f64,
        y: f[1] as f64,
        height_v: f[2] as f64,
        shadow: [f[3].clamp(0.0, 1.0), f[4], f[5].clamp(0.1, 4.0)],
        render_scale: f[6].clamp(0.5, 3.0),
        matrices,
    })
}

/// Retângulo da caixa de desenho (v): esquerda, topo, largura, altura.
pub fn box_rect_v(x: f64, y: f64, h: f64) -> (f64, f64, f64, f64) {
    let left = x + BOX_LEFT as f64 * h;
    let top = y - BOX_TOP as f64 * h;
    ((left), top, (BOX_RIGHT - BOX_LEFT) as f64 * h, (BOX_TOP - BOX_BOTTOM) as f64 * h)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model_bytes(m: u32, verts: &[[f32; 7]], idx: &[u32], opaque: u32) -> Vec<u8> {
        let mut b = Vec::new();
        for x in [m, verts.len() as u32, idx.len() as u32, opaque] {
            b.extend_from_slice(&x.to_le_bytes());
        }
        for _ in 0..m {
            for x in [0.1f32, 0.4, 0.4, 1.0, 0.4, 0.1, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0] {
                b.extend_from_slice(&x.to_le_bytes());
            }
        }
        for v in verts {
            for x in v {
                b.extend_from_slice(&x.to_le_bytes());
            }
        }
        for i in idx {
            b.extend_from_slice(&i.to_le_bytes());
        }
        b
    }

    #[test]
    fn le_um_modelo_valido_e_recusa_lixo() {
        let tri = [[0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0], [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0], [0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0]];
        let m = parse_model(&model_bytes(1, &tri, &[0, 1, 2], 3)).unwrap();
        assert_eq!(m.vertices.len(), 3);
        assert_eq!(m.opaque_count, 3);
        assert!(parse_model(&model_bytes(1, &tri, &[0, 1, 5], 3)).is_err(), "índice fora");
        let mut bad = tri;
        bad[0][6] = 2.0;
        assert!(parse_model(&model_bytes(1, &bad, &[0, 1, 2], 3)).is_err(), "peça inexistente");
        assert!(parse_model(&[0u8; 7]).is_err());
    }

    #[test]
    fn le_um_quadro() {
        let mut f = vec![100.0f32, 900.0, 160.0, 0.45, 0.0, 1.0, 1.5, 2.0];
        f.extend(std::iter::repeat_n(0.0, 32));
        let b: Vec<u8> = f.iter().flat_map(|x| x.to_le_bytes()).collect();
        let q = parse_frame(&b, 2).unwrap();
        assert_eq!(q.matrices.len(), 2);
        assert_eq!(q.render_scale, 1.5);
        assert!(parse_frame(&b, 3).is_err(), "número de peças diferente do modelo");
        let mut nan = f.clone();
        nan[0] = f32::NAN;
        let b2: Vec<u8> = nan.iter().flat_map(|x| x.to_le_bytes()).collect();
        assert!(parse_frame(&b2, 2).is_err());
    }

    #[test]
    fn camera_igual_a_do_three() {
        let m = view_proj();
        let apply = |x: f32, y: f32, z: f32| {
            let c = [
                m[0][0] * x + m[1][0] * y + m[2][0] * z + m[3][0],
                m[0][1] * x + m[1][1] * y + m[2][1] * z + m[3][1],
                m[0][2] * x + m[1][2] * y + m[2][2] * z + m[3][2],
            ];
            c
        };
        // Cantos da caixa viram os cantos da tela.
        let a = apply(BOX_LEFT, BOX_TOP, 0.0);
        assert!((a[0] + 1.0).abs() < 1e-5 && (a[1] - 1.0).abs() < 1e-5);
        let b = apply(BOX_RIGHT, BOX_BOTTOM, 0.0);
        assert!((b[0] - 1.0).abs() < 1e-5 && (b[1] + 1.0).abs() < 1e-5);
        // Mais perto da câmera (z maior) = profundidade menor, dentro de 0..1.
        let near = apply(0.0, 0.0, 1.0)[2];
        let far = apply(0.0, 0.0, -1.0)[2];
        assert!(near < far && near > 0.0 && far < 1.0);
    }

    #[test]
    fn caixa_em_volta_do_pe() {
        let (l, t, w, h) = box_rect_v(500.0, 900.0, 100.0);
        assert!((l - 415.0).abs() < 1e-3 && (t - 770.0).abs() < 1e-3);
        assert!((w - 170.0).abs() < 1e-3 && (h - 160.0).abs() < 1e-3);
    }
}
