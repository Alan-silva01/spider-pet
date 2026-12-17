//! macOS: camadas Metal por cima das janelas do personagem, desenhadas com wgpu.

use super::{box_rect_v, parse_frame, parse_model, view_proj, FrameData, ModelData};
use crate::state::AppState;
use crate::windows_manager;
use bytemuck::{Pod, Zeroable};
use objc2::rc::Retained;
use objc2::MainThreadMarker;
use objc2_app_kit::NSView;
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_quartz_core::{CALayer, CAMetalLayer, CATransaction};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use wgpu::util::DeviceExt;

const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Bgra8UnormSrgb;
const DEPTH: wgpu::TextureFormat = wgpu::TextureFormat::Depth32Float;
const SAMPLES: u32 = 4;

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct Globals {
    view_proj: [[f32; 4]; 4],
    shadow: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct MeshGpu {
    model: [f32; 16],
    color: [f32; 4],
    pbr: [f32; 4],
    emissive: [f32; 4],
}

struct Gpu {
    device: wgpu::Device,
    queue: wgpu::Queue,
    instance: wgpu::Instance,
    opaque: wgpu::RenderPipeline,
    transparent: wgpu::RenderPipeline,
    shadow: wgpu::RenderPipeline,
    layout: wgpu::BindGroupLayout,
}

struct Model {
    vbuf: wgpu::Buffer,
    ibuf: wgpu::Buffer,
    opaque_count: u32,
    total_count: u32,
    materials: Vec<[f32; 12]>,
    meshes: wgpu::Buffer,
    globals: wgpu::Buffer,
    bind: wgpu::BindGroup,
    scratch: Vec<MeshGpu>,
}

/// Camada de um monitor (uma por janela `pet-N`).
struct Target {
    view_ptr: usize,
    layer: Retained<CAMetalLayer>,
    surface: wgpu::Surface<'static>,
    size: (u32, u32),
    msaa: wgpu::TextureView,
    depth: wgpu::TextureView,
    hidden: bool,
}

struct Renderer {
    gpu: Gpu,
    model: Option<Model>,
    targets: HashMap<String, Target>,
    warned: bool,
    failures: u32,
}

/// Estado guardado pelo Tauri. Só é tocado na thread principal (conferido com
/// `MainThreadMarker`), por isso pode ficar num `Mutex` compartilhado.
#[derive(Default)]
pub struct NativeRender(Mutex<Option<MainOnly>>, AtomicBool);

impl NativeRender {
    /// Liga a placa de vídeo (na inicialização, thread principal). `SPIDERPET_WEBGL=1`
    /// força o desenho antigo pelo WebView (para comparar).
    pub fn init() -> Self {
        let me = Self::default();
        if std::env::var("SPIDERPET_WEBGL").is_ok_and(|v| v == "1") {
            log::info!("desenho nativo desligado (SPIDERPET_WEBGL=1)");
            return me;
        }
        match init_gpu() {
            Ok(gpu) => {
                *me.0.lock().unwrap() = Some(MainOnly(Box::new(Renderer { gpu, model: None, targets: HashMap::new(), warned: false, failures: 0 })));
                me.1.store(true, Ordering::Relaxed);
            }
            Err(e) => log::warn!("desenho nativo indisponível, usando o WebView: {e}"),
        }
        me
    }

    /// As janelas desenham o personagem pelo WebView quando isto é falso.
    pub fn available(&self) -> bool {
        self.1.load(Ordering::Relaxed)
    }

    /// Falhou no meio do caminho: desliga e avisa todas as janelas para voltarem ao WebView.
    fn give_up(&self, app: &AppHandle, why: &str) {
        if self.1.swap(false, Ordering::Relaxed) {
            log::warn!("desenho nativo desligado: {why}");
            let _ = app.emit("native-render-off", ());
        }
    }
}

struct MainOnly(Box<Renderer>);
// SAFETY: só acessado na thread principal (os comandos conferem `MainThreadMarker`).
unsafe impl Send for MainOnly {}
unsafe impl Sync for MainOnly {}

fn raw_body(request: &Request<'_>) -> Result<Vec<u8>, String> {
    match request.body() {
        InvokeBody::Raw(b) => Ok(b.clone()),
        _ => Err("esperava dados binários".into()),
    }
}

/// Recebe as malhas do boneco (uma vez). Erro = o frontend continua com o WebView.
#[tauri::command]
pub fn native_model(window: WebviewWindow, app: AppHandle, request: Request<'_>) -> Result<(), String> {
    if window.label() != windows_manager::pet_label(0) {
        return Err("operação não permitida nesta janela".into());
    }
    MainThreadMarker::new().ok_or("precisa da thread principal")?;
    let data = parse_model(&raw_body(&request)?)?;
    let state = app.state::<NativeRender>();
    let mut guard = state.0.lock().unwrap();
    let r = &mut guard.as_mut().ok_or("desenho nativo indisponível")?.0;
    r.model = Some(build_model(&r.gpu, &data));
    log::info!(
        "desenho nativo: modelo com {} peças, {} vértices, {} triângulos",
        data.materials.len(),
        data.vertices.len(),
        data.indices.len() / 3
    );
    Ok(())
}

/// Um quadro: posiciona a camada em cada monitor que o personagem toca e desenha.
#[tauri::command]
pub fn native_frame(window: WebviewWindow, app: AppHandle, request: Request<'_>) -> Result<(), String> {
    if window.label() != windows_manager::pet_label(0) {
        return Err("operação não permitida nesta janela".into());
    }
    let mtm = MainThreadMarker::new().ok_or("precisa da thread principal")?;
    let state = app.state::<NativeRender>();
    let mut guard = state.0.lock().unwrap();
    let r = &mut guard.as_mut().ok_or("desenho nativo não iniciado")?.0;
    let body = raw_body(&request)?;
    let monitors = app.state::<AppState>().layout.lock().unwrap().monitors.clone();
    let result = r
        .model
        .as_ref()
        .map(|m| m.materials.len())
        .ok_or_else(|| "sem modelo".to_string())
        .and_then(|n| parse_frame(&body, n))
        .and_then(|frame| render(r, &app, mtm, &frame, &monitors));
    if let Err(e) = result {
        // Uma falha isolada (ex.: quadro perdido) é tolerada; repetida, desliga.
        r.failures += 1;
        if !r.warned {
            r.warned = true;
            log::warn!("desenho nativo: {e}");
        }
        if r.failures >= 30 {
            drop(guard);
            state.give_up(&app, &e);
        }
        return Err(e);
    }
    r.failures = 0;
    Ok(())
}

fn init_gpu() -> Result<Gpu, String> {
    let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor { backends: wgpu::Backends::METAL, ..Default::default() });
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::LowPower,
        compatible_surface: None,
        force_fallback_adapter: false,
    }))
    .ok_or("sem placa de vídeo compatível")?;
    let (device, queue) = pollster::block_on(adapter.request_device(
        &wgpu::DeviceDescriptor {
            label: Some("teia"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::downlevel_defaults(),
            memory_hints: wgpu::MemoryHints::MemoryUsage,
        },
        None,
    ))
    .map_err(|e| format!("placa de vídeo: {e}"))?;

    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("hero"),
        source: wgpu::ShaderSource::Wgsl(include_str!("hero.wgsl").into()),
    });
    let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("hero"),
        entries: &[
            wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 1,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Storage { read_only: true },
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
        ],
    });
    let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: Some("hero"), bind_group_layouts: &[&layout], push_constant_ranges: &[] });
    let vertex_layout = wgpu::VertexBufferLayout {
        array_stride: 28,
        step_mode: wgpu::VertexStepMode::Vertex,
        attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32],
    };
    // Premultiplicado: a camada do macOS compõe assim.
    let over = wgpu::BlendState {
        color: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha, operation: wgpu::BlendOperation::Add },
        alpha: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha, operation: wgpu::BlendOperation::Add },
    };
    let make = |label: &str, vs: &str, fs: &str, buffers: &[wgpu::VertexBufferLayout], blend: Option<wgpu::BlendState>, depth_write: bool, compare: wgpu::CompareFunction| {
        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(label),
            layout: Some(&pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some(vs), compilation_options: Default::default(), buffers },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some(fs),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format: FORMAT, blend, write_mask: wgpu::ColorWrites::ALL })],
            }),
            primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: DEPTH,
                depth_write_enabled: depth_write,
                depth_compare: compare,
                stencil: Default::default(),
                bias: Default::default(),
            }),
            multisample: wgpu::MultisampleState { count: SAMPLES, ..Default::default() },
            multiview: None,
            cache: None,
        })
    };
    let opaque = make("opaco", "vs_main", "fs_main", std::slice::from_ref(&vertex_layout), None, true, wgpu::CompareFunction::Less);
    let transparent = make("transparente", "vs_main", "fs_main", std::slice::from_ref(&vertex_layout), Some(over), false, wgpu::CompareFunction::Less);
    let shadow = make("sombra", "vs_shadow", "fs_shadow", &[], Some(over), false, wgpu::CompareFunction::Always);
    log::info!("desenho nativo: placa de vídeo pronta ({})", adapter.get_info().name);
    Ok(Gpu { device, queue, instance, opaque, transparent, shadow, layout })
}

fn build_model(gpu: &Gpu, d: &ModelData) -> Model {
    let dev = &gpu.device;
    let vbuf = dev.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("vértices"),
        contents: bytemuck::cast_slice(&d.vertices),
        usage: wgpu::BufferUsages::VERTEX,
    });
    let ibuf = dev.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("índices"),
        contents: bytemuck::cast_slice(&d.indices),
        usage: wgpu::BufferUsages::INDEX,
    });
    let meshes = dev.create_buffer(&wgpu::BufferDescriptor {
        label: Some("peças"),
        size: (d.materials.len() * std::mem::size_of::<MeshGpu>()) as u64,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let globals = dev.create_buffer(&wgpu::BufferDescriptor {
        label: Some("globais"),
        size: std::mem::size_of::<Globals>() as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let bind = dev.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("hero"),
        layout: &gpu.layout,
        entries: &[
            wgpu::BindGroupEntry { binding: 0, resource: globals.as_entire_binding() },
            wgpu::BindGroupEntry { binding: 1, resource: meshes.as_entire_binding() },
        ],
    });
    Model {
        vbuf,
        ibuf,
        opaque_count: d.opaque_count,
        total_count: d.indices.len() as u32,
        materials: d.materials.clone(),
        meshes,
        globals,
        bind,
        scratch: vec![MeshGpu::zeroed(); d.materials.len()],
    }
}

/// Cria (ou recria, se a janela mudou) a camada Metal por cima da janela `label`.
fn ensure_target<'a>(gpu: &Gpu, targets: &'a mut HashMap<String, Target>, app: &AppHandle, label: &str, _mtm: MainThreadMarker) -> Result<Option<&'a mut Target>, String> {
    let Some(w) = app.get_webview_window(label) else {
        targets.remove(label);
        return Ok(None);
    };
    let view_ptr = w.ns_view().map_err(|e| e.to_string())? as usize;
    if targets.get(label).is_some_and(|t| t.view_ptr != view_ptr) {
        targets.remove(label); // janela recriada (monitores mudaram)
    }
    if !targets.contains_key(label) {
        // SAFETY: ponteiro da NSView viva da janela, na thread principal.
        let view: &NSView = unsafe { &*(view_ptr as *const NSView) };
        view.setWantsLayer(true);
        let parent: Retained<CALayer> = view.layer().ok_or("a janela não tem camada")?;
        let layer = CAMetalLayer::new();
        let scale = view.window().map(|w| w.backingScaleFactor()).unwrap_or(2.0);
        layer.setContentsScale(scale);
        layer.setZPosition(1000.0);
        layer.setHidden(true);
        parent.addSublayer(&layer);
        // SAFETY: a camada fica viva enquanto o Target existir (guardamos o Retained).
        let surface = unsafe {
            gpu.instance.create_surface_unsafe(wgpu::SurfaceTargetUnsafe::CoreAnimationLayer(Retained::as_ptr(&layer) as *mut _))
        }
        .map_err(|e| format!("superfície: {e}"))?;
        let (msaa, depth) = attachments(&gpu.device, 1, 1);
        targets.insert(label.to_string(), Target { view_ptr, layer, surface, size: (0, 0), msaa, depth, hidden: true });
        log::info!("desenho nativo: camada criada em {label} (escala {scale})");
    }
    Ok(targets.get_mut(label))
}

fn attachments(dev: &wgpu::Device, w: u32, h: u32) -> (wgpu::TextureView, wgpu::TextureView) {
    let make = |format, label| {
        dev.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: SAMPLES,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        })
        .create_view(&Default::default())
    };
    (make(FORMAT, "msaa"), make(DEPTH, "profundidade"))
}

fn render(r: &mut Renderer, app: &AppHandle, mtm: MainThreadMarker, f: &FrameData, monitors: &[crate::monitors::MonitorV]) -> Result<(), String> {
    // Peças: matriz do quadro + material fixo.
    {
        let model = r.model.as_mut().ok_or("sem modelo")?;
        for (k, m) in f.matrices.iter().enumerate() {
            let mat = &model.materials[k];
            model.scratch[k] = MeshGpu {
                model: *m,
                color: [mat[0], mat[1], mat[2], mat[3]],
                pbr: [mat[4], mat[5], 0.0, 0.0],
                emissive: [mat[8], mat[9], mat[10], 0.0],
            };
        }
        let g = Globals { view_proj: view_proj(), shadow: [f.shadow[1], f.shadow[2], f.shadow[0], 0.0] };
        r.gpu.queue.write_buffer(&model.globals, 0, bytemuck::bytes_of(&g));
        r.gpu.queue.write_buffer(&model.meshes, 0, bytemuck::cast_slice(&model.scratch));
    }

    let (left, top, w_pt, h_pt) = box_rect_v(f.x, f.y, f.height_v);
    let live: Vec<String> = monitors.iter().map(|m| windows_manager::pet_label(m.id)).collect();
    r.targets.retain(|label, _| live.contains(label));

    CATransaction::begin();
    CATransaction::setDisableActions(true);
    let mut result = Ok(());
    for m in monitors {
        let label = windows_manager::pet_label(m.id);
        let b = &m.bounds;
        let touches = left < b.right() && left + w_pt > b.x && top < b.bottom() && top + h_pt > b.y;
        if !touches {
            if let Some(t) = r.targets.get_mut(&label) {
                if !t.hidden {
                    t.layer.setHidden(true);
                    t.hidden = true;
                }
            }
            continue;
        }
        if let Err(e) = draw_on(r, app, mtm, &label, m, f, (left, top, w_pt, h_pt)) {
            result = Err(e);
        }
    }
    CATransaction::commit();
    result
}

fn draw_on(
    r: &mut Renderer,
    app: &AppHandle,
    mtm: MainThreadMarker,
    label: &str,
    m: &crate::monitors::MonitorV,
    f: &FrameData,
    (left, top, w_pt, h_pt): (f64, f64, f64, f64),
) -> Result<(), String> {
    let Renderer { gpu, model, targets, .. } = r;
    let Some(t) = ensure_target(gpu, targets, app, label, mtm)? else { return Ok(()) };
    // Posição da camada dentro da janela do monitor (1 v = 1 ponto no macOS).
    let parent_flipped = t.layer.superlayer().map(|p| p.isGeometryFlipped()).unwrap_or(false);
    let parent_h = t.layer.superlayer().map(|p| p.bounds().size.height).unwrap_or(m.bounds.height);
    let lx = left - m.bounds.x;
    let ly_top = top - m.bounds.y;
    let y = if parent_flipped { ly_top } else { parent_h - ly_top - h_pt };
    t.layer.setFrame(CGRect::new(CGPoint::new(lx, y), CGSize::new(w_pt, h_pt)));
    if t.hidden {
        t.layer.setHidden(false);
        t.hidden = false;
    }

    // Tamanho em pixels: pontos × escala da qualidade (no máximo a da tela).
    let backing = t.layer.contentsScale() as f32;
    let s = f.render_scale.min(backing).max(0.5) as f64;
    let size = (((w_pt * s).round() as u32).max(1), ((h_pt * s).round() as u32).max(1));
    if size != t.size {
        t.surface.configure(
            &gpu.device,
            &wgpu::SurfaceConfiguration {
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                format: FORMAT,
                width: size.0,
                height: size.1,
                present_mode: wgpu::PresentMode::Fifo,
                desired_maximum_frame_latency: 2,
                alpha_mode: wgpu::CompositeAlphaMode::PostMultiplied,
                view_formats: vec![],
            },
        );
        let (msaa, depth) = attachments(&gpu.device, size.0, size.1);
        t.msaa = msaa;
        t.depth = depth;
        t.size = size;
    }

    let frame = t.surface.get_current_texture().map_err(|e| format!("quadro: {e}"))?;
    let view = frame.texture.create_view(&Default::default());
    let model = model.as_ref().ok_or("sem modelo")?;
    let mut enc = gpu.device.create_command_encoder(&Default::default());
    encode(&mut enc, gpu, model, &t.msaa, &t.depth, &view, f.shadow[0] > 0.01);
    gpu.queue.submit(Some(enc.finish()));
    frame.present();
    Ok(())
}

/// Grava o desenho do boneco (sombra, peças opacas, transparentes) num passe.
fn encode(
    enc: &mut wgpu::CommandEncoder,
    gpu: &Gpu,
    model: &Model,
    msaa: &wgpu::TextureView,
    depth: &wgpu::TextureView,
    resolve: &wgpu::TextureView,
    shadow: bool,
) {
    let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some("teia"),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view: msaa,
            resolve_target: Some(resolve),
            ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Discard },
        })],
        depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
            view: depth,
            depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Discard }),
            stencil_ops: None,
        }),
        timestamp_writes: None,
        occlusion_query_set: None,
    });
    pass.set_bind_group(0, &model.bind, &[]);
    if shadow {
        pass.set_pipeline(&gpu.shadow);
        pass.draw(0..6, 0..1);
    }
    pass.set_vertex_buffer(0, model.vbuf.slice(..));
    pass.set_index_buffer(model.ibuf.slice(..), wgpu::IndexFormat::Uint32);
    if model.opaque_count > 0 {
        pass.set_pipeline(&gpu.opaque);
        pass.draw_indexed(0..model.opaque_count, 0, 0..1);
    }
    if model.total_count > model.opaque_count {
        pass.set_pipeline(&gpu.transparent);
        pass.draw_indexed(model.opaque_count..model.total_count, 0, 0..1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Desenha um quadrado sem janela (numa textura) e confere os pixels: no meio tem
    /// cor opaca, no canto é transparente, e a sombra escurece embaixo. Prova que o
    /// shader compila e que câmera, luz e transparência funcionam, sem olhar a tela.
    #[test]
    fn desenha_fora_da_tela() {
        let gpu = match init_gpu() {
            Ok(g) => g,
            Err(e) => {
                eprintln!("sem placa de vídeo neste ambiente, teste pulado: {e}");
                return;
            }
        };
        // Quadrado de 0,4 × 0,4 alturas na frente da câmera, normal +z, cor do traje.
        let n = [0.0, 0.0, 1.0];
        let v = |x: f32, y: f32| [x, y, 0.0, n[0], n[1], n[2], 0.0];
        let data = ModelData {
            materials: vec![[0.0044, 0.147, 0.133, 1.0, 0.42, 0.12, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]],
            vertices: vec![v(-0.2, 0.3), v(0.2, 0.3), v(0.2, 0.7), v(-0.2, 0.7)],
            indices: vec![0, 1, 2, 0, 2, 3],
            opaque_count: 6,
        };
        let mut model = build_model(&gpu, &data);
        let identity = [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0];
        model.scratch[0] = MeshGpu { model: identity, color: [0.0044, 0.147, 0.133, 1.0], pbr: [0.42, 0.12, 0.0, 0.0], emissive: [0.0; 4] };
        let g = Globals { view_proj: view_proj(), shadow: [0.0, 1.0, 0.45, 0.0] };
        gpu.queue.write_buffer(&model.globals, 0, bytemuck::bytes_of(&g));
        gpu.queue.write_buffer(&model.meshes, 0, bytemuck::cast_slice(&model.scratch));

        let (w, h) = (170u32, 160u32); // 1 pixel = 0,01 altura
        let target = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = target.create_view(&Default::default());
        let (msaa, depth) = attachments(&gpu.device, w, h);
        let row = (w * 4).div_ceil(256) * 256;
        let out = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: (row * h) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut enc = gpu.device.create_command_encoder(&Default::default());
        encode(&mut enc, &gpu, &model, &msaa, &depth, &view, true);
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo { texture: &target, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            wgpu::TexelCopyBufferInfo { buffer: &out, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: Some(h) } },
            wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
        );
        gpu.queue.submit(Some(enc.finish()));
        out.slice(..).map_async(wgpu::MapMode::Read, |_| {});
        gpu.device.poll(wgpu::Maintain::Wait);
        let px = out.slice(..).get_mapped_range();
        // BGRA. (x, y) em pixels a partir do topo-esquerda.
        let at = |x: u32, y: u32| {
            let i = (y * row + x * 4) as usize;
            (px[i + 2], px[i + 1], px[i], px[i + 3])
        };
        // Altura 0,5 (meio do quadrado) → y = (1,3 − 0,5) / 0,01 = 80; x = 0,85 / 0,01 = 85.
        let (r, gg, b, a) = at(85, 80);
        assert_eq!(a, 255, "meio do quadrado opaco");
        assert!(gg > r && gg > 40, "verde-petróleo iluminado: {r} {gg} {b}");
        assert_eq!(at(3, 3).3, 0, "canto transparente");
        // Sombra no chão (altura 0 → y = 130), no meio: preta e semitransparente.
        let (sr, _, _, sa) = at(85, 130);
        assert!(sa > 60 && sa < 255 && sr < 5, "sombra: alfa {sa}");
    }
}
