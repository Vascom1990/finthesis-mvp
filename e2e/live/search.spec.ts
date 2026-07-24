import { searchTests } from '../specs/search.tests';

// Hits the real API and real upstream providers (see e2e/README.md). Body shared with
// e2e/mock/search.spec.ts — see e2e/specs/search.tests.ts.
searchTests({ mock: false });
