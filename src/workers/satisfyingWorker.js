// Off-thread Web Worker for Character Ball in Rings (brBuild director solver).
import { brBuild, mulberry } from '../../shared/satisfyingEngine.js';

self.onmessage = (e) => {
  const { id, P, st } = e.data;
  const rng = mulberry(st);
  const br = brBuild(P, rng);
  self.postMessage({ id, v: { br, after: rng.st() } });
};
