# Finthesis MVP – Core Flows E2E Test Plan

## Application Overview

Finthesis MVP is a single-page TanStack Start app for exploring stock data: overview (price/quote), dividends, SEC filings (with sentiment), company news, and financial statements, plus a persisted watchlist and an interactive price chart. All e2e tests run with MOCK_PROVIDERS=true against deterministic fixtures in src/server/mock-data/ (default seeded symbols include AAPL and GOOG). Assertions must be structural/behavioral only (presence of headings, table rows, counts, pagination/filter state changes, persistence across reload) — never exact prices, percentages, or dollar figures, since those come from fixtures that may change. The dashboard (index route, "/") has three regions: a sidebar Watchlist (add/remove ticker input + list), a ticker-symbol combobox + Load button + "star" watchlist toggle at the top of main, and below it a grid of panels: Overview (price/quote), Dividends, SEC filings, News, Financial statements, and a Price chart with range/type controls.

## Test Scenarios

### 1. Dashboard load

**Seed:** `e2e/dashboard.spec.ts`

#### 1.1. Dashboard loads with default symbol and all panels populated

**File:** `e2e/dashboard/dashboard-load.spec.ts`

**Steps:**
  1. Navigate to the app root ("/") with a fresh/blank state
    - expect: The page title is "Finthesis MVP"
    - expect: The header renders "Finthesis MVP" heading and a theme toggle button
  2. Inspect the sidebar
    - expect: A "Watchlist" heading is visible
    - expect: An "Add a symbol" textbox and "Add" button are visible
    - expect: The watchlist list contains at least one default ticker button (e.g. AAPL)
  3. Inspect the main ticker controls
    - expect: A "Ticker symbol" combobox is visible with a non-empty value
    - expect: A "Load" button is visible
    - expect: A watchlist star toggle button is visible next to the ticker controls
  4. Inspect the Overview panel for the loaded symbol
    - expect: A company name heading is visible
    - expect: A price value and currency code are visible
    - expect: The symbol, exchange, and sector/industry line is visible
    - expect: A price change value and a day-range string are visible
  5. Inspect the Dividends panel
    - expect: A "Dividends" heading is visible
    - expect: Trailing 12-month total and "Latest" summary lines are visible
    - expect: A "Dividend history" table renders with "Ex-date" and "Amount (USD)" columns and at least one data row
  6. Inspect the SEC filings panel
    - expect: A "SEC filings" heading and a "Filter by form type" select (defaulted to "All filings") are visible
    - expect: A "Recent SEC filings" table renders with Form/Filed/Sentiment/Document columns and at least one row
    - expect: Each row's Document cell contains a "View ↗" link that opens in a new tab and points to a sec.gov URL
  7. Inspect the News panel
    - expect: A "News" heading, a "Browse" toggle button, and an "Items per page" group (5/10/15/20, one pressed) are visible
    - expect: A list of news items renders, each with a headline link (opens in new tab) and a "source · time ago" line
    - expect: A "News pages" navigation shows "Page 1 of N" with "Previous" disabled on page 1
  8. Inspect the Financial statements panel
    - expect: A "Financial statements" heading is visible with "Statement type" (Income/Balance/Cash Flow) and "Reporting period" (Annual/Quarterly) button groups, each with exactly one pressed option
    - expect: A statement table renders with a "Line item" column plus one column per reporting period, and at least one data row (e.g. Revenue)
  9. Inspect the price chart panel
    - expect: A "Stock: <SYMBOL> — N days" summary line is visible
    - expect: A "Chart range" select is visible with an option selected (e.g. 1M)
    - expect: A "Chart type" button group (Candles/Area/Overlay/Stacked) is visible with exactly one pressed
    - expect: The chart area renders axis labels (dates and price values) and a draggable brush/slider region

#### 1.2. Financial statement type and period toggles update the rendered table

**File:** `e2e/dashboard/dashboard-load.spec.ts`

**Steps:**
  1. Navigate to "/" and locate the Financial statements panel with Income/Annual selected by default
    - expect: The table caption reads "Income statement — Annual"
  2. Click the "Balance" statement-type button
    - expect: "Balance" becomes the pressed button and "Income" is no longer pressed
    - expect: The table caption updates to reflect the Balance sheet
    - expect: The table's row set changes to balance-sheet line items
  3. Click the "Quarterly" reporting-period button
    - expect: "Quarterly" becomes pressed and "Annual" is no longer pressed
    - expect: The table's column headers change to quarterly period-end dates
    - expect: The table caption updates to reflect "Quarterly"
  4. Click the "Cash Flow" statement-type button
    - expect: The table caption updates to "Cash Flow statement — Quarterly" (or equivalent) and row line items change accordingly

#### 1.3. Chart range and chart type controls update the price chart

**File:** `e2e/dashboard/dashboard-load.spec.ts`

**Steps:**
  1. Navigate to "/" and note the chart's default range selection (1M) and the "Stock: <SYMBOL> — N days" summary
    - expect: The chart renders axis date labels spanning roughly the selected range
  2. Select a different range from the "Chart range" select (e.g. "1Y")
    - expect: The select's selected option updates to "1Y"
    - expect: The "— N days" summary count changes to reflect the wider range
    - expect: The chart's axis date labels update to span the new range
  3. Click the "Area" chart-type button
    - expect: "Area" becomes the pressed chart-type button and "Candles" is no longer pressed
    - expect: The chart re-renders without console errors
  4. Click each remaining chart-type button ("Overlay", "Stacked", back to "Candles")
    - expect: Each click updates the pressed state to the clicked button
    - expect: The chart continues to render its axis labels after each switch

### 2. Stock search and overview

**Seed:** `e2e/search-overview.spec.ts`

#### 2.1. Searching a new symbol via the ticker combobox loads its overview and dependent panels

**File:** `e2e/search-overview/search-overview.spec.ts`

**Steps:**
  1. Navigate to "/" (default symbol AAPL loaded)
    - expect: The Overview panel shows the AAPL company heading
  2. Clear the "Ticker symbol" combobox and type a different known mock symbol (e.g. "GOOG")
    - expect: Autocomplete suggestions may appear (if the combobox supports a listbox of matches)
  3. Click the "Load" button (or select the suggestion / submit)
    - expect: The URL/app state updates to reflect the new symbol
    - expect: The Overview panel heading, price, and symbol/exchange line update to the new company
    - expect: The Dividends, SEC filings, News, and Financial statements panels reload with data scoped to the new symbol (tables/lists repopulate without leftover stale rows from the previous symbol)
    - expect: The price chart's "Stock: <SYMBOL>" label updates to the new symbol
  4. Type an unknown/invalid ticker (e.g. "ZZZZZZ") into the combobox and submit via Load
    - expect: The app shows a clear not-found/error state for the Overview panel (e.g. an error or empty message) rather than a blank crash
    - expect: Other panels either show a matching empty/error state or remain unaffected, and no unhandled console error/dialog appears
  5. Re-enter a valid previously-loaded symbol (e.g. AAPL) and submit
    - expect: The Overview panel recovers and shows AAPL data again

#### 2.2. Load button is disabled or no-ops on empty ticker input

**File:** `e2e/search-overview/search-overview.spec.ts`

**Steps:**
  1. Navigate to "/" and clear the "Ticker symbol" combobox completely, then attempt to click "Load" or submit
    - expect: The app does not navigate to a broken/empty-symbol state: either the Load action is disabled/no-op, or a validation message is shown, and the previously loaded symbol's panels remain intact

### 3. Watchlist

**Seed:** `e2e/watchlist.spec.ts`

#### 3.1. Add a ticker to the watchlist and select it

**File:** `e2e/watchlist/watchlist.spec.ts`

**Steps:**
  1. Navigate to "/" with the default watchlist (AAPL, GOOG)
    - expect: The sidebar watchlist list shows exactly the default tickers
  2. Type a new valid mock symbol (e.g. "MSFT") into the "Add a symbol" textbox and click "Add"
    - expect: A new list item for the added symbol appears in the sidebar watchlist
    - expect: The input field clears after adding
  3. Click the newly added ticker's button in the sidebar watchlist
    - expect: The main Ticker symbol combobox and all data panels (Overview, Dividends, SEC filings, News, Financial statements, chart) update to show data for the newly selected symbol
    - expect: The star/watchlist toggle button near the ticker controls reflects the "in watchlist" (pressed/active) state for this symbol

#### 3.2. Remove a ticker from the watchlist

**File:** `e2e/watchlist/watchlist.spec.ts`

**Steps:**
  1. Navigate to "/" with the default watchlist containing AAPL and GOOG
    - expect: Both "Remove AAPL" and "Remove GOOG" buttons are visible in the sidebar
  2. Click the "Remove GOOG" (×) button in the sidebar watchlist
    - expect: The GOOG list item disappears from the sidebar watchlist
    - expect: GOOG's ticker button and remove button are no longer present
  3. If GOOG was the currently selected/loaded symbol, observe the main panel
    - expect: The app falls back to a remaining watchlist symbol or a sensible default rather than erroring
  4. Click the star/watchlist toggle button while AAPL (still in the watchlist) is loaded, to remove it via the toggle instead of the sidebar
    - expect: AAPL disappears from the sidebar watchlist list
    - expect: The star toggle reflects the "not in watchlist" state for AAPL

#### 3.3. Watchlist changes persist across a page reload

**File:** `e2e/watchlist/watchlist.spec.ts`

**Steps:**
  1. Navigate to "/", add a new symbol (e.g. "MSFT") to the watchlist via the sidebar "Add" control, and remove an existing default symbol (e.g. "GOOG") via its × button
    - expect: The sidebar watchlist now shows AAPL and MSFT but not GOOG
  2. Reload the page (full navigation/refresh)
    - expect: After reload, the sidebar watchlist still shows AAPL and MSFT and does not show GOOG, confirming the change was persisted server-side rather than only in local component state

#### 3.4. Adding a duplicate or invalid symbol to the watchlist is handled gracefully

**File:** `e2e/watchlist/watchlist.spec.ts`

**Steps:**
  1. Navigate to "/" and type an already-present symbol (e.g. "AAPL") into the "Add a symbol" textbox, then click "Add"
    - expect: No duplicate list item is created for AAPL in the sidebar watchlist
  2. Type an empty value (just whitespace) into the "Add a symbol" textbox and click "Add"
    - expect: No new blank/invalid list item is added to the watchlist
  3. Type a clearly invalid/unknown symbol (e.g. "###") and click "Add"
    - expect: Either the app rejects the input with a validation message, or it adds the item but subsequently shows an empty/error state for that symbol's data when selected — no unhandled crash occurs

### 4. Company news

**Seed:** `e2e/news.spec.ts`

#### 4.1. Default news list paginates through available items

**File:** `e2e/news/news.spec.ts`

**Steps:**
  1. Navigate to "/" and locate the News panel with default page size (10) selected
    - expect: The news list shows up to 10 items
    - expect: The pagination status reads "Page 1 of N" with N > 1 and "Previous" disabled
  2. Click "Next" in the News pagination controls
    - expect: The status updates to "Page 2 of N"
    - expect: The list of news items changes to a different set of headlines than page 1
    - expect: "Previous" becomes enabled
  3. Click "Previous"
    - expect: The status returns to "Page 1 of N" and the original page-1 headlines reappear
  4. Navigate to the last page by repeatedly clicking "Next"
    - expect: "Next" becomes disabled on the final page
    - expect: The status shows "Page N of N"

#### 4.2. Changing items-per-page updates the news list size and resets pagination

**File:** `e2e/news/news.spec.ts`

**Steps:**
  1. Navigate to "/" and in the News panel's "Items per page" group, click "5"
    - expect: "5" becomes the pressed option
    - expect: The news list shows at most 5 items
    - expect: The pagination status recalculates total pages accordingly (more total pages than with page size 10)
  2. Click "20" in the "Items per page" group
    - expect: "20" becomes pressed and "5" is no longer pressed
    - expect: The news list shows up to 20 items
    - expect: The total page count decreases (fewer pages needed) and the current page resets to page 1 if it was out of range

#### 4.3. Browse panel: applying a date range filters the news list

**File:** `e2e/news/news.spec.ts`

**Steps:**
  1. Navigate to "/" and click the "Browse" toggle button in the News panel header
    - expect: The Browse panel expands, revealing a "Date range" control (defaulted to "Any date"), a "Count" textbox (placeholder "≤ 200"), and "Apply"/"Reset" buttons
    - expect: A status note about custom queries being fetched live (not cached) is visible
  2. Open the "Date range" control and select a bounded range that is known (from mock fixture dates) to include only a subset of news items
    - expect: The date-range control's label updates to reflect the chosen range (no longer "Any date")
  3. Click "Apply"
    - expect: The news list reloads and shows only items whose "time ago"/date falls within the selected range (fewer or equal items vs. the unfiltered list)
    - expect: The pagination status recalculates for the filtered result set
  4. Click "Reset"
    - expect: The Date range control reverts to "Any date"
    - expect: The news list reloads back to the full unfiltered set matching the current items-per-page setting

#### 4.4. Browse panel: setting a custom count limits the number of fetched items

**File:** `e2e/news/news.spec.ts`

**Steps:**
  1. Navigate to "/", click "Browse" to expand the panel, and type a small number (e.g. "3") into the "Count" textbox
    - expect: The textbox reflects the entered value
  2. Click "Apply"
    - expect: The news list (and total pages) reflect a result set capped at 3 items total, rather than the default full mock feed
  3. Enter a value exceeding the stated limit (e.g. "500", when placeholder says "≤ 200") and click "Apply"
    - expect: The app either clamps the request to the max allowed count, or surfaces a validation message, without crashing or hanging
  4. Enter a non-numeric value (e.g. "abc") into the Count textbox and click "Apply"
    - expect: The app rejects/ignores the invalid input (e.g. keeps previous results or shows a validation message) rather than sending a malformed request that errors the whole panel

### 5. Filings and dividends

**Seed:** `e2e/filings-dividends.spec.ts`

#### 5.1. SEC filings panel renders and supports form-type filtering

**File:** `e2e/filings-dividends/filings.spec.ts`

**Steps:**
  1. Navigate to "/" and locate the SEC filings panel with "All filings" selected by default
    - expect: The "Recent SEC filings" table shows rows for multiple form types (e.g. both 10-K and 10-Q present)
    - expect: Each row shows a Form, Filed date, a Sentiment badge with a label (e.g. "Positive 0.43") and hover title/tooltip text describing positive/negative/uncertainty word counts, and a "View ↗" document link opening in a new tab pointing at a sec.gov URL
  2. Select "10-K (annual)" from the "Filter by form type" select
    - expect: The table updates to show only rows with Form = "10-K"
    - expect: Rows for other form types (e.g. 10-Q) are no longer shown
  3. Select "10-Q (quarterly)"
    - expect: The table updates to show only 10-Q rows
  4. Select "8-K (events)"
    - expect: The table updates to show only 8-K rows, or shows an appropriate empty state if the mock fixture has no 8-K filings for this symbol
  5. Select "Key reports"
    - expect: The table shows the subset of key report form types (e.g. 10-K and 10-Q) as defined by the app's "key reports" grouping
  6. Re-select "All filings"
    - expect: The table reverts to showing all form types again

#### 5.2. SEC filings sentiment tooltip and status indicator behave correctly

**File:** `e2e/filings-dividends/filings.spec.ts`

**Steps:**
  1. Navigate to "/" and locate the SEC filings panel's live status indicator next to the form-type filter
    - expect: The status region does not show a persistent error state during normal load
  2. Hover over a Sentiment badge in a filings table row
    - expect: A tooltip/title is shown or accessible, containing the sentiment label, numeric score, and positive/negative/uncertainty word counts
  3. Click a "View ↗" document link
    - expect: A new browser tab/context opens (or the link's target=_blank/rel attributes are correct) rather than navigating away from the app in the same tab

#### 5.3. Dividends panel renders trailing total, latest dividend, and full history

**File:** `e2e/filings-dividends/dividends.spec.ts`

**Steps:**
  1. Navigate to "/" and locate the Dividends panel for the default symbol
    - expect: A "Trailing 12mo total: <amount> USD" summary line is visible
    - expect: A "Latest: <amount> USD (<date>)" summary line is visible, and its date matches the most recent row in the dividend history table
  2. Inspect the "Dividend history" table
    - expect: Columns "Ex-date" and "Amount (USD)" are present
    - expect: Rows are ordered from most recent ex-date to oldest
    - expect: Each row has a well-formed date and a numeric amount
  3. Switch to a different watchlist symbol with different dividend data (e.g. GOOG, which may pay no/irregular dividends)
    - expect: The Dividends panel updates to that symbol's data, showing either updated totals/rows or an appropriate empty/no-dividends state without erroring

#### 5.4. Filings and dividends panels show reasonable empty/error states for a symbol without data

**File:** `e2e/filings-dividends/dividends.spec.ts`

**Steps:**
  1. Load a symbol in the mock fixtures known to have no SEC filings or no dividend history (or simulate via an unsupported symbol if fixtures allow)
    - expect: The SEC filings table shows an empty-state message rather than a broken/undefined row
    - expect: The Dividends panel shows an empty-state message (e.g. "No dividend history available") rather than crashing or showing NaN/undefined values
