import { MOCK_NOT_FOUND_SYMBOL } from '../../src/server/mock-data/constants';
import { searchTests } from '../specs/search.tests';

// Runs against E2E_MOCK_DATA=true (see e2e/README.md). Body shared with
// e2e/live/search.spec.ts — see e2e/specs/search.tests.ts. `MOCK_NOT_FOUND_SYMBOL` is
// imported straight from the fixture so it can't drift from what's actually absent.
searchTests({ notFoundSymbol: MOCK_NOT_FOUND_SYMBOL });
