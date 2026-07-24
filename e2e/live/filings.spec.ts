import { filingsTests } from '../specs/filings.tests';

// Hits the real API and real upstream providers (see e2e/README.md). Body shared with
// e2e/mock/filings.spec.ts — see e2e/specs/filings.tests.ts.
filingsTests({ mock: false });
