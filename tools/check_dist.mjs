// Confere o que vai ser publicado e falha se houver algo além do jogo:
// arquivo fora da lista, source map, segredo ou acesso de debug.
// Nunca mostra o valor encontrado, só o tipo e o arquivo.
//
//   node tools/check_dist.mjs [pasta]
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const dir = process.argv[2] ?? 'dist';
const ALLOWED = /^(index\.html|sw\.js|favicon\.svg|licencas\.txt|assets\/[\w.-]+\.(js|css|woff2?|glb))$/;
const FORBIDDEN = {
  'source map': /sourceMappingURL/,
  'acesso de debug': /__bocha/,
  'chave OpenAI/Anthropic': /\bsk-[\w-]{20,}/,
  'token do GitHub': /\bgh[pousr]_\w{30,}|\bgithub_pat_\w{30,}/,
  'chave da AWS': /\bAKIA[0-9A-Z]{16}\b/,
  'chave do Google': /\bAIza[\w-]{35}/,
  'token do Slack': /\bxox[abprs]-[\w-]{10,}/,
  'chave do Stripe': /\b[sr]k_(live|test)_\w{16,}/,
  'chave secreta do Supabase': /\bsb_secret_\w+/,
  'token JWT': /\beyJ[\w-]{15,}\.eyJ[\w-]{15,}\./,
  'chave privada': /-----BEGIN [A-Z ]*PRIVATE KEY/,
  'endereço com senha': /\b[a-z][a-z+]*:\/\/[^\s/:@"'`]+:[^\s/@"'`]+@/,
};

const files = readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => !f.isDirectory())
  .map((f) => relative(dir, join(f.parentPath, f.name)).split(sep).join('/'));
const problems = [];
if (!files.includes('index.html')) problems.push('index.html não encontrado');
for (const f of files) {
  if (!ALLOWED.test(f)) problems.push(`${f}: arquivo não previsto na publicação`);
  const text = readFileSync(join(dir, f), 'latin1');
  for (const [name, pattern] of Object.entries(FORBIDDEN)) if (pattern.test(text)) problems.push(`${f}: ${name}`);
}
if (problems.length) {
  console.error(`Publicação bloqueada:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`build conferido: ${files.length} arquivos, nada além do jogo`);
