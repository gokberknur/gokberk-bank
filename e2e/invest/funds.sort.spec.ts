import { test, expect, gotoApp } from '../support/fixtures';

/**
 * Funds explorer (V06) — the page owns the sort and hands it to gok-table as an array. The table
 * must show that sort in its header, and a header click must reorder the rows.
 */
test('the funds table shows its sort and reorders on a header click', async ({ page }) => {
	await gotoApp(page, '/invest/funds');

	const header = (name: string) => page.getByRole('columnheader', { name });
	const sortBy = (name: string) => header(name).getByRole('button').click();
	const firstFund = page.getByRole('row').nth(1); // row 0 is the header

	// Default: largest fund first.
	await expect(header('Fund size')).toHaveAttribute('aria-sort', 'descending');
	await expect(firstFund).toContainText('IWDA');

	// A new column sorts high to low, and the header mark moves with it.
	await sortBy('1Y return');
	await expect(header('1Y return')).toHaveAttribute('aria-sort', 'descending');
	await expect(header('Fund size')).toHaveAttribute('aria-sort', 'none');
	await expect(firstFund).toContainText('SXR8');

	// The sorted column reverses.
	await sortBy('1Y return');
	await expect(header('1Y return')).toHaveAttribute('aria-sort', 'ascending');
	await expect(firstFund).toContainText('IBGL');
});
