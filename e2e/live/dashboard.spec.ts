import { dashboardTests } from '../specs/dashboard.tests';

// Hits the real API and real upstream providers (see e2e/README.md). Body shared with
// e2e/mock/dashboard.spec.ts — see e2e/specs/dashboard.tests.ts. (Formerly smoke.spec.ts.)
dashboardTests();
