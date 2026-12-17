// Desenho do Teia direto na placa de vídeo (macOS, sem WebView).
//
// Imita o MeshStandardMaterial do Three.js com as mesmas luzes da versão WebGL:
// direcional principal + preenchimento + contorno + hemisfério (céu/chão) + um
// "ambiente" aproximado (no lugar do RoomEnvironment) + emissivo, e no fim o
// tom de cor ACES Filmic com exposição 1,05. A saída é linear; a superfície é sRGB.

struct Globals {
  view_proj: mat4x4<f32>,
  // x = y do chão (alturas), y = espalhamento em x, z = opacidade, w = sem uso
  shadow: vec4<f32>,
};

struct Mesh {
  model: mat4x4<f32>,
  color: vec4<f32>,     // rgb linear, a = opacidade
  pbr: vec4<f32>,       // x = rugosidade, y = metal
  emissive: vec4<f32>,  // rgb linear (já com a intensidade)
};

@group(0) @binding(0) var<uniform> g: Globals;
@group(0) @binding(1) var<storage, read> meshes: array<Mesh>;

struct VsOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) normal: vec3<f32>,
  @location(1) @interpolate(flat) mesh: u32,
  // Sinal do determinante: peça espelhada inverte qual lado é a frente (como o Three.js).
  @location(2) @interpolate(flat) mirror: f32,
};

@vertex
fn vs_main(@location(0) pos: vec3<f32>, @location(1) nrm: vec3<f32>, @location(2) mesh_f: f32) -> VsOut {
  let i = u32(mesh_f + 0.5);
  let m = meshes[i].model;
  let world = m * vec4<f32>(pos, 1.0);
  // Normal com escala não uniforme e espelhamento: cofatores das colunas × sinal do determinante.
  let c0 = m[0].xyz;
  let c1 = m[1].xyz;
  let c2 = m[2].xyz;
  let cof = mat3x3<f32>(cross(c1, c2), cross(c2, c0), cross(c0, c1));
  let det = dot(c0, cross(c1, c2));
  var out: VsOut;
  out.clip = g.view_proj * world;
  out.normal = cof * nrm * sign(det);
  out.mesh = i;
  out.mirror = sign(det);
  return out;
}

const PI: f32 = 3.14159265;

fn srgb(c: vec3<f32>) -> vec3<f32> {
  // Cores das luzes foram dadas em hex sRGB no Three.js (convertidas para linear).
  return select(pow((c + 0.055) / 1.055, vec3<f32>(2.4)), c / 12.92, c <= vec3<f32>(0.04045));
}

fn d_ggx(a: f32, nh: f32) -> f32 {
  let a2 = a * a;
  let d = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d);
}

fn v_smith(a: f32, nl: f32, nv: f32) -> f32 {
  let a2 = a * a;
  let gv = nl * sqrt(a2 + (1.0 - a2) * nv * nv);
  let gl = nv * sqrt(a2 + (1.0 - a2) * nl * nl);
  return 0.5 / max(gv + gl, 1e-6);
}

fn f_schlick(f0: vec3<f32>, vh: f32) -> vec3<f32> {
  let f = exp2((-5.55473 * vh - 6.98316) * vh);
  return f0 * (1.0 - f) + vec3<f32>(f);
}

// Luz direcional: irradiância × (difuso de Lambert + especular GGX), como no Three.js.
fn direct(l: vec3<f32>, col: vec3<f32>, n: vec3<f32>, v: vec3<f32>, diff: vec3<f32>, f0: vec3<f32>, a: f32) -> vec3<f32> {
  let nl = clamp(dot(n, l), 0.0, 1.0);
  if (nl <= 0.0) { return vec3<f32>(0.0); }
  let h = normalize(l + v);
  let nv = clamp(dot(n, v), 1e-4, 1.0);
  let nh = clamp(dot(n, h), 0.0, 1.0);
  let vh = clamp(dot(v, h), 0.0, 1.0);
  let irr = nl * col;
  let spec = f_schlick(f0, vh) * (v_smith(a, nl, nv) * d_ggx(a, nh));
  return irr * (diff / PI + spec);
}

fn aces(c0: vec3<f32>) -> vec3<f32> {
  let input = mat3x3<f32>(
    vec3<f32>(0.59719, 0.07600, 0.02840),
    vec3<f32>(0.35458, 0.90834, 0.13383),
    vec3<f32>(0.04823, 0.01566, 0.83777));
  let output = mat3x3<f32>(
    vec3<f32>(1.60475, -0.10208, -0.00327),
    vec3<f32>(-0.53108, 1.10813, -0.07276),
    vec3<f32>(-0.07367, -0.00605, 1.07602));
  var c = c0 * (1.05 / 0.6);
  c = input * c;
  let a = c * (c + 0.0245786) - 0.000090537;
  let b = c * (0.983729 * c + 0.4329510) + 0.238081;
  c = output * (a / b);
  return clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn shade(n_in: vec3<f32>, i: u32) -> vec4<f32> {
  let mt = meshes[i];
  let n = normalize(n_in);
  let v = vec3<f32>(0.0, 0.0, 1.0); // câmera ortográfica olhando para −z
  let rough = clamp(mt.pbr.x, 0.0525, 1.0);
  let a = rough * rough;
  let metal = mt.pbr.y;
  let base = mt.color.rgb;
  let diff = base * (1.0 - metal);
  let f0 = mix(vec3<f32>(0.04), base, metal);

  var c = vec3<f32>(0.0);
  c += direct(normalize(vec3<f32>(1.5, 2.5, 3.0)), vec3<f32>(2.2), n, v, diff, f0, a);
  c += direct(normalize(vec3<f32>(-2.0, 1.0, 2.0)), srgb(vec3<f32>(0.749, 0.914, 1.0)) * 0.8, n, v, diff, f0, a);
  c += direct(normalize(vec3<f32>(0.0, 2.0, -3.0)), srgb(vec3<f32>(1.0, 0.886, 0.690)) * 0.9, n, v, diff, f0, a);

  // Hemisfério (céu azulado em cima, chão grafite embaixo).
  let w = 0.5 * n.y + 0.5;
  let hemi = mix(srgb(vec3<f32>(0.188, 0.2, 0.227)), srgb(vec3<f32>(0.918, 0.965, 1.0)), w) * 0.7;
  // Ambiente de "estúdio" aproximado (intensidade 0,35): claro em cima, mais escuro embaixo.
  // No Three.js: hemisfério entra como irradiância × Lambert (÷ π); o ambiente (IBL) entra
  // como radiância × intensidade, sem ÷ π.
  let env_d = mix(0.4, 0.9, w) * 0.35;
  c += hemi * diff / PI + diff * env_d;

  // Reflexo do ambiente (aproximação do Three.js: DFG analítico).
  let r = reflect(-v, n);
  let env_s = mix(0.35, 1.0, 0.5 * r.y + 0.5) * 0.35;
  let nv = clamp(dot(n, v), 0.0, 1.0);
  let c0 = vec4<f32>(-1.0, -0.0275, -0.572, 0.022);
  let c1 = vec4<f32>(1.0, 0.0425, 1.04, -0.04);
  let rr = rough * c0 + c1;
  let a004 = min(rr.x * rr.x, exp2(-9.28 * nv)) * rr.x + rr.y;
  let fab = vec2<f32>(-1.04, 1.04) * a004 + rr.zw;
  c += env_s * (f0 * fab.x + vec3<f32>(fab.y));

  c += mt.emissive.rgb;
  let alpha = mt.color.a;
  // Saída pré-multiplicada (a camada do macOS espera assim).
  return vec4<f32>(aces(c) * alpha, alpha);
}

@fragment
fn fs_main(in: VsOut, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
  // Só a frente das faces aparece (lentes e copo são abertos/planos; o Three.js esconde o verso).
  if (front != (in.mirror > 0.0)) {
    discard;
  }
  return shade(in.normal, in.mesh);
}

// ---------------------------------------------------------------- sombra de contato

struct ShadowOut {
  @builtin(position) clip: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_shadow(@builtin(vertex_index) vi: u32) -> ShadowOut {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0),
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, 1.0), vec2<f32>(-1.0, 1.0));
  let k = corners[vi];
  // Plano 0,8 × 0,09 (alturas) atrás dos pés, esticado em x pelo espalhamento.
  let p = vec4<f32>(k.x * 0.4 * g.shadow.y, g.shadow.x + k.y * 0.045, -0.6, 1.0);
  var out: ShadowOut;
  out.clip = g.view_proj * p;
  out.uv = k;
  return out;
}

@fragment
fn fs_shadow(in: ShadowOut) -> @location(0) vec4<f32> {
  // Mesmo degradê radial da textura do Three.js: 0,9 no centro, 0,4 no meio, 0 na borda.
  let r = length(in.uv);
  var a = 0.0;
  if (r < 0.5) {
    a = mix(0.9, 0.4, r / 0.5);
  } else if (r < 1.0) {
    a = mix(0.4, 0.0, (r - 0.5) / 0.5);
  }
  let alpha = a * g.shadow.z;
  return vec4<f32>(0.0, 0.0, 0.0, alpha);
}
