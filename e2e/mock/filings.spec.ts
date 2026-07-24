import { filingsTests } from '../specs/filings.tests';

// Runs against E2E_MOCK_DATA=true (see e2e/README.md). Body shared with
// e2e/live/filings.spec.ts — see e2e/specs/filings.tests.ts.
filingsTests({ mock: true });
