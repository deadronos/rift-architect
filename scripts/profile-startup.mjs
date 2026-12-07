import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';

const chrome =
  process.env.PROFILE_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const dist = resolve(process.env.PROFILE_DIST ?? 'dist');
const base = process.env.PROFILE_BASE ?? '/';
const repetitions = Number(process.env.PROFILE_RUNS ?? 3);
const sampleMs = Number(process.env.PROFILE_SAMPLE_MS ?? 3000);
const throttle =
  process.env.PROFILE_THROTTLE === '1'
    ? { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 93_750 }
    : undefined;
if (
  !base.startsWith('/') ||
  !base.endsWith('/') ||
  !Number.isInteger(repetitions) ||
  repetitions < 1 ||
  !Number.isFinite(sampleMs) ||
  sampleMs < 1000
) {
  throw new Error(
    'Use a base path with leading/trailing slashes, positive run count and sample >= 1000 ms.',
  );
}
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const transfers = [];
const files = new Map(
  await Promise.all(
    (await readdir(dist, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const path = join(entry.parentPath, entry.name);
        return [path, gzipSync(await readFile(path))];
      }),
  ),
);
const manifest = JSON.parse(await readFile(join(dist, '.vite/manifest.json'), 'utf8'));
const shellFiles = new Set(['index.html']);
function addEntry(key) {
  const { file, css = [], imports = [] } = manifest[key];
  if (shellFiles.has(file)) return;
  shellFiles.add(file);
  for (const stylesheet of css) shellFiles.add(stylesheet);
  for (const dependency of imports) addEntry(dependency);
}
addEntry('index.html');
const shellRequiredAssets = [...shellFiles].map((name) => ({
  name,
  bytes: files.get(join(dist, name)).length,
}));
const server = createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const requested = pathname === base ? 'index.html' : pathname.slice(base.length);
  const filename = resolve(dist, requested);
  if (!pathname.startsWith(base) || relative(dist, filename).startsWith('..')) {
    res.writeHead(404).end();
    return;
  }
  const compressed = files.get(filename);
  if (!compressed) {
    res.writeHead(404).end();
    return;
  }
  res.on('finish', () =>
    transfers.push({ name: requested, bytes: compressed.length, end: Date.now() }),
  );
  res
    .writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Length': compressed.length,
      'Content-Encoding': 'gzip',
      'Content-Type': mime[extname(filename)] ?? 'application/octet-stream',
    })
    .end(compressed);
});

// Runs in the page before any app code. The first draw excludes blank canvas clears.
function installProbe() {
  const nativeRaf = window.requestAnimationFrame.bind(window);
  let frameTimestamp;
  let shell;
  const draws = [];
  let renderer;
  let firstDraw;
  let firstCheckpoint;
  let peakEnemies = 0;
  let crowded = false;
  const instanceCounts = new Set();
  const NativeWorker = window.Worker;
  window.Worker = class extends NativeWorker {
    constructor(url, options) {
      super(url, options);
      this.addEventListener('message', ({ data }) => {
        if (data.type === 'checkpoint') firstCheckpoint ??= performance.now();
        if (data.type !== 'render') return;
        const enemies = data.frame.world.enemies;
        if (crowded) {
          const fixture = Array.from({ length: 120 }, (_, index) => {
            const x = (index % 12) - 5.5;
            const z = Math.floor(index / 12) - 4.5;
            return {
              x,
              z,
              prevX: x,
              prevZ: z,
              facing: 0,
              kind: index < 90 ? 'melee' : 'ranged',
              hp: 100,
              maxHp: 100,
              lastHitTick: -100,
              chillTicks: 0,
            };
          });
          enemies.splice(0, enemies.length, ...fixture);
        }
        peakEnemies = Math.max(peakEnemies, enemies.length);
      });
    }
  };
  function recordDraw(instances = 0) {
    firstDraw ??= performance.now();
    if (crowded && instances) instanceCounts.add(instances);
    if (!renderer) {
      const ext = this.getExtension('WEBGL_debug_renderer_info');
      renderer = ext
        ? this.getParameter(ext.UNMASKED_RENDERER_WEBGL)
        : this.getParameter(this.RENDERER);
    }
    const last = draws.at(-1);
    if (last && last.frame === frameTimestamp) {
      last.calls++;
    } else {
      draws.push({ frame: frameTimestamp ?? performance.now(), calls: 1 });
    }
  }

  window.requestAnimationFrame = (callback) =>
    nativeRaf((timestamp) => {
      frameTimestamp = timestamp;
      try {
        callback(timestamp);
      } finally {
        frameTimestamp = undefined;
      }
    });

  // Hook own methods only: inherited methods already run the wrapper in the parent prototype.
  for (const prototype of [
    window.WebGLRenderingContext.prototype,
    window.WebGL2RenderingContext.prototype,
  ]) {
    const methods = {
      drawArrays: -1,
      drawElements: -1,
      drawArraysInstanced: 3,
      drawElementsInstanced: 4,
    };
    for (const [name, instanceIndex] of Object.entries(methods)) {
      if (!Object.hasOwn(prototype, name)) continue;
      const nativeDraw = prototype[name];
      prototype[name] = function (...args) {
        recordDraw.call(this, args[instanceIndex]);
        return nativeDraw.apply(this, args);
      };
    }
  }

  function findShell() {
    if (!document.querySelector('#app-shell [aria-label="Save Data"]')?.getClientRects().length) {
      nativeRaf(findShell);
      return;
    }
    // The following frame gives the composed shell a paint opportunity.
    nativeRaf(() => {
      shell = performance.now();
    });
  }
  nativeRaf(findShell);
  window.__riftProfile = {
    readStartup: () => ({
      shell,
      firstDraw,
      renderer,
      firstCheckpoint,
      timeOrigin: performance.timeOrigin,
      fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
      width: innerWidth,
      height: innerHeight,
      dpr: devicePixelRatio,
      visibility: document.visibilityState,
    }),
    setCrowded: (value) => {
      crowded = value;
    },
    sample: async (duration) => {
      draws.length = 0;
      peakEnemies = 0;
      instanceCounts.clear();
      const start = performance.now();
      await new Promise((resolve) => setTimeout(resolve, duration));
      return {
        elapsed: performance.now() - start,
        draws: draws.slice(),
        peakEnemies,
        instanceCounts: [...instanceCounts],
      };
    },
  };
}

function inspect(socket) {
  let seq = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    const callback = pending.get(message.id);
    if (!callback) return;
    pending.delete(message.id);
    if (message.error) callback.reject(new Error(message.error.message));
    else callback.resolve(message.result);
  });
  return (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
}

async function until(read, timeout = 20_000) {
  const end = Date.now() + timeout;
  do {
    const result = await read();
    if (result) return result;
    await delay(50);
  } while (Date.now() < end);
  throw new Error('Timed out waiting for Chrome or the dungeon canvas.');
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * p) - 1];
}

function summarize({ elapsed, draws, peakEnemies, instanceCounts }) {
  const cadence = draws.slice(1).map((draw, index) => draw.frame - draws[index].frame);
  return {
    durationMs: elapsed,
    drawFrames: draws.length,
    callsPerFrameP50: percentile(
      draws.map((draw) => draw.calls),
      0.5,
    ),
    callsPerFrameMax: draws.length ? Math.max(...draws.map((draw) => draw.calls)) : 0,
    peakEnemies,
    instanceCounts,
    frameIntervalMsP50: percentile(cadence, 0.5),
    frameIntervalMsP95: percentile(cadence, 0.95),
  };
}

await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const profile = await mkdtemp(join(tmpdir(), 'rift-profile-'));
const child = spawn(
  chrome,
  [
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,900',
    '--disable-background-networking',
    '--disable-extensions',
    `--user-data-dir=${profile}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);
let spawnError;
child.on('error', (error) => {
  spawnError = error;
});
let socket;
try {
  const debuggingPort = await until(async () => {
    if (spawnError) throw spawnError;
    return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split(
      '\n',
    )[0];
  });
  const api = `http://127.0.0.1:${debuggingPort}`;
  const version = await fetch(`${api}/json/version`).then((res) => res.json());
  const targets = await fetch(`${api}/json/list`).then((res) => res.json());
  socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const send = inspect(socket);
  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (response.exceptionDetails)
      throw new Error(response.exceptionDetails.exception?.description);
    return response.result.value;
  };
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  if (throttle) await send('Network.emulateNetworkConditions', throttle);
  await send('Network.setBlockedURLs', {
    urls: ['https://fonts.googleapis.com/*', 'https://fonts.gstatic.com/*'],
  });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${installProbe})()` });
  const url = `http://127.0.0.1:${server.address().port}${base}`;
  const enableEco = `[...document.querySelectorAll('button')]
    .find((button) => button.textContent.trim() === 'Eco').click()`;
  const runs = [];
  for (let i = 0; i < repetitions; i++) {
    await send('Page.navigate', { url: 'about:blank' });
    await until(async () =>
      evaluate('location.href === "about:blank" && document.readyState === "complete"'),
    );
    await send('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'all' });
    transfers.length = 0;
    await send('Page.navigate', { url });
    const startup = await until(async () => {
      const result = await evaluate('window.__riftProfile?.readStartup()');
      return result?.firstDraw && result.shell && result.firstCheckpoint && result.fcp && result;
    });
    if (startup.visibility !== 'visible') throw new Error('Keep the Chrome profiling tab visible.');
    if (/swiftshader|llvmpipe|software/i.test(startup.renderer)) {
      throw new Error(`Software renderer: ${startup.renderer}`);
    }

    const through = (milestone) =>
      throttle
        ? undefined
        : transfers
            .filter((entry) => entry.end <= startup.timeOrigin + milestone)
            .map(({ name, bytes }) => ({ name, bytes }));
    const usefulPaint = Math.max(startup.shell, startup.fcp);
    const shellAssets = through(usefulPaint);
    const hudAssets = through(startup.firstCheckpoint);
    const firstDrawAssets = through(startup.firstDraw);
    const initialEco = await evaluate(`[...document.querySelectorAll('button')]
      .find((button) => button.textContent.trim() === 'Eco')?.getAttribute('aria-pressed')`);
    if (initialEco !== 'false') throw new Error('Expected a new save with Eco disabled.');
    const running = summarize(await evaluate(`window.__riftProfile.sample(${sampleMs})`));
    await evaluate('window.__riftProfile.setCrowded(true)');
    await delay(300);
    const crowded = summarize(await evaluate(`window.__riftProfile.sample(${sampleMs})`));
    if (
      crowded.peakEnemies !== 120 ||
      ![90, 30].every((count) => crowded.instanceCounts.includes(count))
    ) {
      throw new Error('The crowded fixture did not submit both expected enemy batches.');
    }
    await evaluate('window.__riftProfile.setCrowded(false)');
    await evaluate('document.querySelector(\'[aria-label="Pause Simulation"]\').click()');
    await delay(750);
    const paused = summarize(await evaluate(`window.__riftProfile.sample(${sampleMs})`));
    await evaluate('document.querySelector(\'[aria-label="Resume Simulation"]\').click()');
    await evaluate(enableEco);
    await delay(750);
    const eco = summarize(await evaluate(`window.__riftProfile.sample(${sampleMs})`));
    runs.push({
      ...startup,
      usefulPaint,
      shellAssets,
      hudAssets,
      firstDrawAssets,
      running,
      crowded,
      paused,
      eco,
    });
  }
  console.log(
    JSON.stringify({ chrome: version.Browser, base, throttle, shellRequiredAssets, runs }, null, 2),
  );
} finally {
  socket?.close();
  child.kill();
  if (child.exitCode === null && child.signalCode === null && !spawnError) {
    await new Promise((resolve) => child.once('exit', resolve));
  }
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
