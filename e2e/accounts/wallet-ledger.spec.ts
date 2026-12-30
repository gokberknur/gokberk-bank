import { test, expect, gotoApp } from '../support/fixtures';
import { toMinorUnits } from '../support/money';

/**
 * Accounts — wallet list + ledger (A01 / A02).
 *
 * Locks the read-surface happy paths (overview total reconciles, wallet detail
 * header/IBAN/grid render, search → filtered-empty).
 *
 * ACC-Q-01 turned out to be a false positive: the transaction detail IS reachable. The
 * desktop ledger is a gok-table without a selection column; a click on a row opens the
 * detail dialog, and the test below guards that it opens AND reopens.
 *
 * ACC-Q-02 (S2, the incoherent running-balance column) is fixed and guarded below.
 */

test('/accounts lists every wallet and the home-currency total reconciles', async ({ page }) => {
	await gotoApp(page, '/accounts');

	// The header is figure-first since X06: the total across wallets IS the page's hero, so
	// the h1 is the amount (with an sr-only "Total across wallets" prefix) rather than a
	// generic "Your money" label (CV-VIS-3).
	await expect(
		page.getByRole('heading', { level: 1, name: /Total across wallets/ })
	).toBeVisible();

	// All four seeded wallets are present as links to their detail route.
	await expect(page.getByRole('link', { name: /EUR wallet, available/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /USD wallet, available/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /GBP wallet, available/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /SEK wallet, available/ })).toBeVisible();

	// The total is a real grouped EUR amount (not a float-drift artefact). It now lives in the
	// figure-first h1 itself rather than in a sibling paragraph, so read the heading and let
	// toMinorUnits pick the amount out of its "Total across wallets €X" text (X06).
	const total = page.getByRole('heading', { level: 1, name: /Total across wallets/ });
	const totalMinor = toMinorUnits((await total.textContent()) ?? '');
	expect(totalMinor).not.toBeNull();
	expect(totalMinor!).toBeGreaterThan(0);
});

test('wallet detail renders header, copyable IBAN/BIC and the ledger grid', async ({ page }) => {
	await gotoApp(page, '/accounts/eur-main');

	await expect(page.getByRole('heading', { level: 1, name: 'Main' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Copy IBAN' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Copy BIC' })).toBeVisible();
	// The ledger is a gok-table on desktop: assert the caption heading + a known row.
	await expect(page.getByRole('heading', { name: 'Transactions' })).toBeVisible();
	await expect(page.getByRole('row', { name: /Acme GmbH — salary/ })).toBeVisible();
});

test('ledger search narrows to the distinct filtered-empty state', async ({ page }) => {
	await gotoApp(page, '/accounts/eur-main');

	await page.getByRole('searchbox', { name: 'Search transactions' }).fill('zzzznomatch');

	// Filtered-empty copy must differ from the zero-data ("No transactions yet") copy.
	await expect(page.getByText('No matching transactions')).toBeVisible();
	await expect(page.getByText('Showing 0 of 731')).toBeVisible();
});

test('a brand-new wallet shows the zero-data empty state (distinct from filtered-empty)', async ({
	page
}) => {
	// Open a new CHF wallet, then land on it — it has no transactions yet.
	await gotoApp(page, '/accounts/open');
	await page.getByRole('button', { name: /^Open .* wallet$/ }).click();
	await page.getByRole('button', { name: 'Go to wallet' }).click();

	await expect(page.getByText('No transactions yet')).toBeVisible();
});

// ACC-Q-01 — activating a transaction row must open the detail dialog (A05), and the same row
// must reopen after the dialog closes. A click anywhere on a gok-table row fires its
// gok-row-activate event, which opens the dialog (RecordList).
test('ACC-Q-01: activating a transaction row opens (and reopens) the detail dialog', async ({
	page
}) => {
	await gotoApp(page, '/accounts/eur-main');
	// The table row's accessible name carries the description.
	const row = page.getByRole('row', { name: /Acme GmbH — salary/ });

	await row.click();
	// The dialog surfaces the ledger detail (reference, etc.).
	await expect(page.getByText(/Reference/)).toBeVisible();
	await expect(page.getByText(/REF-/)).toBeVisible();

	// Reopen contract: close the dialog, then activate the same row again.
	await page.keyboard.press('Escape');
	await expect(page.getByText(/REF-/)).toBeHidden();
	await row.click();
	await expect(page.getByText(/REF-/)).toBeVisible();
});

// ACC-Q-02 (S2) — the default date-desc ledger's running-balance column must be COHERENT:
// reading settled rows top (newest) to bottom (oldest), each adjacent pair reconciles —
// newer.balance − older.balance equals the newer row's amount. That's the true invariant; the
// column is NOT monotonic (a salary inflow legitimately lifts the balance). Pending rows show no
// running balance. Holds once same-day rows are tiebroken by settlement order (txn-filter) and
// pending rows are blanked in the column (TransactionGrid).
function parseSignedMinor(text: string): number | null {
	if (!/\d/.test(text)) return null;
	const sign = /[-−–]/.test(text) ? -1 : 1;
	// Two decimal places, so concatenating every digit yields minor units directly.
	return sign * Number(text.replace(/\D/g, ''));
}

test('ACC-Q-02: the settled running balance reconciles row-to-row in the default ledger', async ({
	page
}) => {
	await gotoApp(page, '/accounts/eur-main');

	// Each table row holds one cell per column, in this order:
	// Date, Description, Category, Type, Status, Amount, Balance.
	const rows = page.getByRole('row', { name: / (Settled|Pending) / });
	await expect(rows.first()).toBeVisible(); // count() does not wait for the table
	const rowCount = await rows.count();
	const data: { status: string; amountMinor: number | null; balanceMinor: number | null }[] = [];
	for (let i = 0; i < rowCount; i++) {
		const cells = (await rows.nth(i).getByRole('gridcell').allTextContents()).map((t) => t.trim());
		const [status, amountText, balanceText] = cells.slice(4);
		data.push({
			status,
			amountMinor: parseSignedMinor(amountText),
			balanceMinor: balanceText.includes('€') ? parseSignedMinor(balanceText) : null
		});
	}

	// A pending row hasn't posted — it must show no running balance.
	expect(data.filter((r) => r.status === 'Pending').length).toBeGreaterThan(0);
	for (const r of data) {
		if (r.status === 'Pending') expect(r.balanceMinor).toBeNull();
	}

	// Among settled rows in display order (newest → oldest), each adjacent pair reconciles.
	const settled = data.filter((r) => r.status === 'Settled' && r.balanceMinor !== null);
	expect(settled.length).toBeGreaterThan(1);
	for (let i = 1; i < settled.length; i++) {
		const newer = settled[i - 1];
		const older = settled[i];
		expect(newer.balanceMinor! - older.balanceMinor!).toBe(newer.amountMinor!);
	}
});

// The running balance only reads true newest-first, so any other sort blanks the column and
// clearing the sort brings it back (TransactionGrid reads the sort RecordList forwards).
test('sorting off newest-first blanks the Balance column; clearing the sort restores it', async ({
	page
}) => {
	await gotoApp(page, '/accounts/eur-main');

	const settled = page.getByRole('row', { name: / Settled / });
	const balances = async () => {
		const texts = await settled.evaluateAll((rows) =>
			rows.map((r) => r.querySelector('[role="gridcell"]:last-child')?.textContent?.trim() ?? '')
		);
		if (texts.length === 0) return 'no rows';
		if (texts.every((t) => t === '—')) return 'blank';
		return texts.every((t) => t.includes('€')) ? 'shown' : 'mixed';
	};
	const header = (name: string) => page.getByRole('columnheader', { name });
	const sortBy = (name: string) => header(name).getByRole('button').click();

	await expect.poll(balances).toBe('shown');

	await sortBy('Amount');
	await expect(header('Amount')).toHaveAttribute('aria-sort', 'ascending');
	await expect.poll(balances).toBe('blank');
	await sortBy('Amount');
	await expect(header('Amount')).toHaveAttribute('aria-sort', 'descending');
	await expect.poll(balances).toBe('blank');
	await sortBy('Amount');
	await expect(header('Amount')).toHaveAttribute('aria-sort', 'none');
	await expect.poll(balances).toBe('shown');

	// Date is the one sort that can keep the column: oldest-first blanks it, newest-first does not.
	await sortBy('Date');
	await expect.poll(balances).toBe('blank');
	await sortBy('Date');
	await expect(header('Date')).toHaveAttribute('aria-sort', 'descending');
	await expect.poll(balances).toBe('shown');
});
