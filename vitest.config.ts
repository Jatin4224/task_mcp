import { defineConfig } from 'vitest/config';

/**
 * Longer timeouts than vitest's 5 s default: on a cold start (first run after a reboot, or with
 * antivirus scanning) loading LanceDB's native module and the ONNX runtime can take several
 * seconds while the test files run in parallel. A real hang still fails, just later.
 */
export default defineConfig({
  test: {
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
