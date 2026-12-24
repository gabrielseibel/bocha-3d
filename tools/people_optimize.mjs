// Prepara o people.glb exportado pelo Blender para a web:
//
// 1. versão leve de cada personagem (para a torcida): só uma segunda lista de
//    índices sobre os MESMOS vértices. O acessor fica em extras.lod da
//    primitiva (lido em characters.ts);
// 2. vértices quantizados (KHR_mesh_quantization, lido pelo GLTFLoader sem
//    decodificador): posição em 16 bits, o resto em 8.
//
//   node tools/people_optimize.mjs entrada.glb [saida.glb] [fração de triângulos da versão leve]
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

const input = process.argv[2];
if (!input) throw new Error('uso: node tools/people_optimize.mjs entrada.glb [saida.glb] [fração]');
const output = process.argv[3] ?? 'public/models/people.glb';
const ratio = Number(process.argv[4] ?? 0.45);
await MeshoptSimplifier.ready;

const glb = readFileSync(input);
const jsonLen = glb.readUInt32LE(12);
const src = JSON.parse(glb.toString('utf8', 20, 20 + jsonLen));
const bin = glb.subarray(28 + jsonLen);
if (src.extensionsUsed?.includes('KHR_mesh_quantization')) throw new Error('arquivo já otimizado: use o que saiu do Blender');

const TYPES = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
/** valores do acessor já como números (normalizados viram 0..1) */
function read(i) {
  const a = src.accessors[i];
  const v = src.bufferViews[a.bufferView];
  if (v.byteStride) throw new Error('atributos intercalados não são suportados');
  const T = TYPES[a.componentType];
  const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const raw = new T(new Uint8Array(bin.subarray(start, start + a.count * SIZE[a.type] * T.BYTES_PER_ELEMENT)).buffer);
  return a.normalized ? Float32Array.from(raw, (x) => x / (T === Uint8Array ? 255 : 65535)) : raw;
}

const out = { ...src, accessors: [], bufferViews: [], extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'] };
const chunks = [];
let length = 0;
/** grava um acessor; `stride` completa cada elemento até múltiplo de 4 bytes, como o glTF exige */
function write(data, type, componentType, { target, normalized, min, max } = {}) {
  const n = SIZE[type];
  const count = data.length / n;
  const elem = n * data.BYTES_PER_ELEMENT;
  const stride = target === 34962 ? Math.ceil(elem / 4) * 4 : elem;
  const from = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const to = Buffer.alloc(Math.ceil((stride * count) / 4) * 4);
  for (let i = 0; i < count; i++) from.copy(to, i * stride, i * elem, (i + 1) * elem);
  out.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: stride * count, ...(stride !== elem && { byteStride: stride }), ...(target && { target }) });
  chunks.push(to);
  length += to.length;
  out.accessors.push({ bufferView: out.bufferViews.length - 1, componentType, count, type, ...(normalized && { normalized }), ...(min && { min, max }) });
  return out.accessors.length - 1;
}
const VERTEX = 34962;
const INDEX = 34963;

out.meshes = src.meshes.map((mesh, mi) => {
  if (mesh.primitives.length !== 1) throw new Error(`${mesh.name}: esperada uma primitiva`);
  const skins = new Set(src.nodes.filter((n) => n.mesh === mi).map((n) => n.skin));
  if (skins.size !== 1 || skins.has(undefined)) throw new Error(`${mesh.name}: esperado um esqueleto só dela`);
  const p = mesh.primitives[0];
  const pos = read(p.attributes.POSITION);
  const nor = read(p.attributes.NORMAL);
  const col = read(p.attributes.COLOR_0);
  const joints = read(p.attributes.JOINTS_0);
  const weights = read(p.attributes.WEIGHTS_0);
  const idx = read(p.indices);
  const count = pos.length / 3;

  // ---- versão leve: normal + parte do corpo (cor), para não borrar o limite entre roupa e pele
  const attr = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    attr.set(nor.subarray(i * 3, i * 3 + 3), i * 4);
    attr[i * 4 + 3] = Math.floor(col[i * 4] * 10);
  }
  const target = Math.floor((idx.length * ratio) / 3) * 3;
  const [light, error] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(idx), pos, 3, attr, 4, [0.2, 0.2, 0.2, 1], null, target, 1);
  console.log(mesh.name, idx.length / 3, '->', light.length / 3, 'triângulos, erro', error.toFixed(4));

  // ---- posição: p = centro + escala * q, com escala única para não entortar as normais
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], pos[i]);
    hi[i % 3] = Math.max(hi[i % 3], pos[i]);
  }
  const center = lo.map((v, k) => (v + hi[k]) / 2);
  const scale = Math.max(...lo.map((v, k) => (hi[k] - v) / 2));
  const qpos = Int16Array.from(pos, (v, i) => Math.round(((v - center[i % 3]) / scale) * 32767));
  // a malha com esqueleto ignora a transformação do nó: ela entra nas matrizes de repouso dos ossos
  const skin = out.skins[[...skins][0]];
  const ibm = Float32Array.from(read(skin.inverseBindMatrices));
  for (let m = 0; m < ibm.length; m += 16) {
    for (let r = 0; r < 4; r++) {
      ibm[m + 12 + r] += ibm[m + r] * center[0] + ibm[m + 4 + r] * center[1] + ibm[m + 8 + r] * center[2];
      for (let c = 0; c < 3; c++) ibm[m + c * 4 + r] *= scale;
    }
  }
  skin.inverseBindMatrices = write(ibm, 'MAT4', 5126);

  // ---- pesos: 8 bits somando exatamente 255
  const qw = new Uint8Array(weights.length);
  for (let i = 0; i < weights.length; i += 4) {
    const w = [...weights.subarray(i, i + 4)];
    const sum = w[0] + w[1] + w[2] + w[3];
    const q = w.map((x) => Math.round((x / sum) * 255));
    q[w.indexOf(Math.max(...w))] += 255 - (q[0] + q[1] + q[2] + q[3]);
    qw.set(q, i);
  }
  // ---- cor: só o canal R (parte do corpo) é usado
  const qc = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    qc.set([Math.round(col[i * 4] * 255), 0, 0, 255], i * 4);
    if (Math.floor((qc[i * 4] / 255) * 10) !== Math.floor(col[i * 4] * 10)) throw new Error(`${mesh.name}: parte do corpo perdida em 8 bits`);
  }
  const q3 = [0, 1, 2].map((k) => qpos.filter((_, i) => i % 3 === k));
  const attributes = {
    POSITION: write(qpos, 'VEC3', 5122, { target: VERTEX, normalized: true, min: q3.map((a) => a.reduce((x, y) => Math.min(x, y))), max: q3.map((a) => a.reduce((x, y) => Math.max(x, y))) }),
    NORMAL: write(Int8Array.from(nor, (v) => Math.round(v * 127)), 'VEC3', 5120, { target: VERTEX, normalized: true }),
    COLOR_0: write(qc, 'VEC4', 5121, { target: VERTEX, normalized: true }),
    JOINTS_0: write(Uint8Array.from(joints), 'VEC4', 5121, { target: VERTEX }),
    WEIGHTS_0: write(qw, 'VEC4', 5121, { target: VERTEX, normalized: true }),
  };
  const indices = write(Uint16Array.from(idx), 'SCALAR', 5123, { target: INDEX });
  const lod = write(Uint16Array.from(light), 'SCALAR', 5123, { target: INDEX });
  return { ...mesh, primitives: [{ ...p, attributes, indices, extras: { ...p.extras, lod } }] };
});

out.buffers = [{ byteLength: length }];
let text = Buffer.from(JSON.stringify(out));
text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
const head = Buffer.alloc(20);
head.writeUInt32LE(0x46546c67, 0);
head.writeUInt32LE(2, 4);
head.writeUInt32LE(28 + text.length + length, 8);
head.writeUInt32LE(text.length, 12);
head.writeUInt32LE(0x4e4f534a, 16);
const binHead = Buffer.alloc(8);
binHead.writeUInt32LE(length, 0);
binHead.writeUInt32LE(0x004e4942, 4);
writeFileSync(output, Buffer.concat([head, text, binHead, ...chunks]));
console.log(input, glb.length, '->', output, 28 + text.length + length, 'bytes');
