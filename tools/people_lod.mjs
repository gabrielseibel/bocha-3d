// Acrescenta ao people.glb uma versão leve de cada personagem (para a torcida).
// Só cria uma segunda lista de índices sobre os MESMOS vértices: o arquivo quase
// não cresce. O acessor fica em extras.lod da primitiva (lido em characters.ts).
//
//   node tools/people_lod.mjs [arquivo.glb] [fração de triângulos]
//
// Rode de novo sempre que o Blender gerar o people.glb (pode repetir: refaz a versão leve).
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

const file = process.argv[2] ?? 'public/models/people.glb';
const ratio = Number(process.argv[3] ?? 0.45);
await MeshoptSimplifier.ready;

const glb = readFileSync(file);
const jsonLen = glb.readUInt32LE(12);
const json = JSON.parse(glb.toString('utf8', 20, 20 + jsonLen));
let bin = glb.subarray(28 + jsonLen, 28 + jsonLen + json.buffers[0].byteLength);

// desfaz uma execução anterior (os acessores leves ficam sempre no fim)
const prims = json.meshes.flatMap((m) => m.primitives);
const old = prims.map((p) => p.extras?.lod).filter((i) => i !== undefined);
if (old.length) {
  const first = Math.min(...old);
  const view = json.accessors[first].bufferView;
  bin = bin.subarray(0, json.bufferViews[view].byteOffset);
  json.accessors.length = first;
  json.bufferViews.length = view;
}

const TYPES = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function read(i) {
  const a = json.accessors[i];
  const v = json.bufferViews[a.bufferView];
  if (v.byteStride) throw new Error('atributos intercalados não são suportados');
  const T = TYPES[a.componentType];
  const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const n = a.count * SIZE[a.type];
  return new T(new Uint8Array(bin.subarray(start, start + n * T.BYTES_PER_ELEMENT)).buffer);
}

const chunks = [bin];
let length = bin.length;
for (const m of json.meshes) {
  for (const p of m.primitives) {
    const pos = read(p.attributes.POSITION);
    const nor = read(p.attributes.NORMAL);
    const col = read(p.attributes.COLOR_0);
    const count = pos.length / 3;
    const max = col instanceof Float32Array ? 1 : col instanceof Uint16Array ? 65535 : 255;
    // normal + parte do corpo (cor), para não borrar o limite entre roupa e pele
    const attr = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      attr.set(nor.subarray(i * 3, i * 3 + 3), i * 4);
      attr[i * 4 + 3] = Math.floor((col[i * 4] / max) * 10);
    }
    const idx = Uint32Array.from(read(p.indices));
    const target = Math.floor((idx.length * ratio) / 3) * 3;
    const [out, error] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, attr, 4, [0.2, 0.2, 0.2, 1], null, target, 1);
    const lod = Buffer.from(Uint16Array.from(out).buffer);
    const pad = Buffer.alloc((4 - (length % 4)) % 4);
    chunks.push(pad, lod);
    length += pad.length;
    json.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: lod.length, target: 34963 });
    length += lod.length;
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: 5123, count: out.length, type: 'SCALAR' });
    p.extras = { ...p.extras, lod: json.accessors.length - 1 };
    console.log(m.name, idx.length / 3, '->', out.length / 3, 'triângulos, erro', error.toFixed(4));
  }
}

json.buffers[0].byteLength = length;
const body = Buffer.concat([...chunks, Buffer.alloc((4 - (length % 4)) % 4)]);
let text = Buffer.from(JSON.stringify(json));
text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
const head = Buffer.alloc(20);
head.writeUInt32LE(0x46546c67, 0);
head.writeUInt32LE(2, 4);
head.writeUInt32LE(28 + text.length + body.length, 8);
head.writeUInt32LE(text.length, 12);
head.writeUInt32LE(0x4e4f534a, 16);
const binHead = Buffer.alloc(8);
binHead.writeUInt32LE(body.length, 0);
binHead.writeUInt32LE(0x004e4942, 4);
writeFileSync(file, Buffer.concat([head, text, binHead, body]));
console.log(file, glb.length, '->', 28 + text.length + body.length, 'bytes');
