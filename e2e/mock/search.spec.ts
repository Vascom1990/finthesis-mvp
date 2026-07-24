import { searchTests } from '../specs/search.tests';

// Runs against E2E_MOCK_DATA=true (see e2e/README.md). Body shared with
// e2e/live/search.spec.ts — see e2e/specs/search.tests.ts.
searchTests({ mock: true });
