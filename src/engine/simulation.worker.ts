/// <reference lib="webworker" />

import { createScheduledSimulation, type SimulationCommand } from './simulationDriver';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const driver = createScheduledSimulation((event) => scope.postMessage(event));

scope.onmessage = ({ data }: MessageEvent<SimulationCommand>) => driver.receive(data);
