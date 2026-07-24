import { searchTests } from '../specs/search.tests';

// Hits the real API and real upstream providers (see e2e/README.md). Body shared with
// e2e/mock/search.spec.ts — see e2e/specs/search.tests.ts. A defensively-invalid symbol
// (rather than the mock fixture's constant) since live providers can't guarantee a symbol
// is absent the way the mock fixture does on purpose.
searchTests({ notFoundSymbol: 'ZZZZINVALID' });
