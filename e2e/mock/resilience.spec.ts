import { resilienceTests } from '../specs/resilience.tests';

// Runs against E2E_MOCK_DATA=true (see e2e/README.md). Body shared with
// e2e/live/resilience.spec.ts — see e2e/specs/resilience.tests.ts.
resilienceTests();
