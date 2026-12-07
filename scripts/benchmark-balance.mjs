import { createServer } from 'vite';

const seeds = process.argv.slice(2).map(Number);
if (seeds.some((seed) => !Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff)) {
  throw new Error('Seeds must be unsigned 32-bit integers.');
}

const server = await createServer({
  configFile: false,
  logLevel: 'silent',
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false },
});
try {
  const { benchmarkBalance } = await server.ssrLoadModule('/scripts/balanceScenario.ts');
  console.log(JSON.stringify(benchmarkBalance(seeds.length ? seeds : undefined), null, 2));
} finally {
  await server.close();
}
