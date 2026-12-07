import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'silent',
});

try {
  const { runOfflineEconomyBenchmark } = await vite.ssrLoadModule(
    '/scripts/offline-economy-benchmark.ts',
  );
  console.log(JSON.stringify(runOfflineEconomyBenchmark(), null, 2));
} finally {
  await vite.close();
}
