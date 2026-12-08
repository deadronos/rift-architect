import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const { values } = parseArgs({
  options: {
    seed: { type: 'string', default: '1' },
    count: { type: 'string', default: '100' },
    'max-seconds': { type: 'string', default: '90' },
    save: { type: 'string' },
    gambits: { type: 'string' },
    filter: { type: 'string' },
    'compare-gambits': { type: 'string' },
    'compare-filter': { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help) {
  console.log(`Usage: npm run simulate:rifts -- [options]
  --seed N                Start seed, uint32 (default 1)
  --count N               Independent trials on the same starting rift (default 100)
  --max-seconds N         Simulated time limit per trial (default 90)
  --save FILE             Optional exported save string instead of starter equipment
  --gambits FILE          Optional JSON array of Gambit slots
  --filter FILE           Optional JSON loot filter options (merged with save/defaults)
  --compare-gambits FILE  A/B against a second Gambit array using the same seeds
  --compare-filter FILE   A/B against a second filter using the same seeds`);
} else {
  const readJson = async (path, kind) => {
    if (!path) return undefined;
    const data = JSON.parse(await readFile(path, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data) !== (kind === 'gambits')) {
      throw new Error(`Invalid ${kind} JSON in ${path}`);
    }
    return data;
  };
  const server = await createServer({
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false },
  });
  try {
    const { simulateRifts } = await server.ssrLoadModule('/scripts/riftScenario.ts');
    const compareGambits = await readJson(values['compare-gambits'], 'gambits');
    const compareFilter = await readJson(values['compare-filter'], 'filter');
    const compare =
      compareGambits || compareFilter
        ? {
            ...(compareGambits && { gambits: compareGambits }),
            ...(compareFilter && { filter: compareFilter }),
          }
        : undefined;
    console.log(
      JSON.stringify(
        simulateRifts({
          seed: Number(values.seed),
          count: Number(values.count),
          maxSeconds: Number(values['max-seconds']),
          save: values.save ? (await readFile(values.save, 'utf8')).trim() : undefined,
          gambits: await readJson(values.gambits, 'gambits'),
          filter: await readJson(values.filter, 'filter'),
          compare,
        }),
        null,
        2,
      ),
    );
  } finally {
    await server.close();
  }
}
