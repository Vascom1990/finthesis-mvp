import { resilienceTests } from '../specs/resilience.tests';

// Hits the real API and real upstream providers (see e2e/README.md). Body shared with
// e2e/mock/resilience.spec.ts — see e2e/specs/resilience.tests.ts.
resilienceTests();
