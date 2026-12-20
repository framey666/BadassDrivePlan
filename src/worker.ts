/// <reference lib="webworker" />
// Model fitting, bootstrap ensemble and day planning run here, off the UI thread.
import { handle, type WorkerIn } from './workerCore';

self.onmessage = (ev: MessageEvent<WorkerIn>) => { self.postMessage(handle(ev.data)); };
