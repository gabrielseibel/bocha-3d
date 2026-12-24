import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/**
 * Publica licencas.txt com a licença de cada dependência que vai no jogo.
 * O build remove os comentários de licença do código, e a MIT e a OFL exigem o aviso junto.
 * Dependência sem arquivo LICENSE interrompe o build.
 */
export function thirdPartyLicenses(): Plugin {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  return {
    name: 'bocha-licencas',
    apply: 'build',
    generateBundle() {
      const { dependencies } = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
      const parts = Object.keys(dependencies).map((name) => {
        const { version, license } = JSON.parse(read(`node_modules/${name}/package.json`)) as { version: string; license: string };
        return `${'='.repeat(72)}\n${name} ${version} (${license})\n${'='.repeat(72)}\n\n${read(`node_modules/${name}/LICENSE`).trim()}\n`;
      });
      this.emitFile({ type: 'asset', fileName: 'licencas.txt', source: `Componentes de terceiros usados no Bocha 3D\n\n${parts.join('\n')}` });
    },
  };
}
