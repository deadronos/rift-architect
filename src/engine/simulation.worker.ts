/// <reference lib="webworker" />

import { TICK_MS } from './data';
import { createSimulationDriver, type SimulationCommand } from './simulationDriver';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const driver = createSimulationDriver((event) => scope.postMessage(event));

scope.onmessage = ({ data }: MessageEvent<SimulationCommand>) => driver.receive(data);
scope.setInterval(driver.pump, TICK_MS / 4);
