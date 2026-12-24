import { defineConfig } from 'vitest/config';
import { serviceWorker } from './tools/serviceWorker';
import { thirdPartyLicenses } from './tools/thirdPartyLicenses';

// base: './' mantém os caminhos relativos: o build funciona em
// gabrielseibel.github.io/bocha-3d/ e em qualquer outro subcaminho.
export default defineConfig({
  base: './',
  plugins: [serviceWorker({ enabled: true }), thirdPartyLicenses()],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: false, // o .map entregaria o código-fonte original
    chunkSizeWarningLimit: 900,
  },
  server: { port: 5191, host: true },
  preview: { port: 5192 },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
