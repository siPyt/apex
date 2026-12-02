# Test Suite — APEX SOVEREIGN

**Version**: `2026.12.01-00002`

## Structure
- `.project/tests/unit/unityBridge.test.ts`: Unity WebGL bridge — build detection (404 / SPA fallback / bad manifests), telemetry parsing, and the touch-control input buffer (slots, clamping, accumulators, counters).
- `.project/tests/unit/combatMath.test.ts`: Unit tests (Arrange-Act-Assert) validating Sovereign damage absorption, Kahndaq barrier regeneration, zombie horde threat scaling, radial car-throw/SHAZAM explosions, and district telemetry.

## Execution
```bash
npm run test
npm run test:coverage
```
