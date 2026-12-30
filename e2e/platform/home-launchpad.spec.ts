import { test, expect, gotoApp } from '../support/fixtures';
import { toMinorUnits } from '../support/money';

/**
 * Home dashboard (X01) — the launchpad. It is read-only: no money moves here, but
 * every block must deep-link to its live surface and the headline figures must be
 * truthful.
 *
 * Green guards: the page renders its signature blocks, and the four quick actions
 * each navigate to a live payments surface.
 *
 * Two fixed regressions are guarded (see qa-findings):
 *  - PLT-Q-01: the "See all" links of the Spending and Activity blocks lead to
 *    /budgets and /activity; they were disabled "Soon" stubs.
 *  - PLT-Q-03: the "Net worth" headline includes the investment portfolio; it used
 *    to leave it out.
 */

test('home renders the launchpad blocks', async ({ page }) => {
	await gotoApp(page, '/home');
	// The greeting is a quiet eyebrow now (net worth owns the hero), and the net-worth
	// figure leads — assert both render.
	await expect(page.getByText(/Good to see you/)).toBeVisible();
	await expect(page.locator('.figure').first()).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Start something' })).toBeVisible();
	// "Total across wallets" now appears twice by design: once as the visible eyebrow, once as
	// the sr-only prefix inside the figure heading so the heading does not read as a bare
	// number. Assert the visible eyebrow specifically rather than matching both (X06).
	await expect(page.locator('p.gok-eyebrow', { hasText: 'Total across wallets' })).toBeVisible();
});

test('quick actions each launch a live payments surface', async ({ page }) => {
	const cases: Array<[string, RegExp]> = [
		['Send', /\/payments\/transfer$/],
		['Request', /\/payments\/request$/],
		['Top up', /\/payments\/topup$/],
		['Exchange', /\/payments\/exchange$/]
	];
	for (const [label, url] of cases) {
		await gotoApp(page, '/home');
		await page.getByRole('button', { name: label, exact: true }).click();
		await expect(page).toHaveURL(url);
		await expect(page.locator('main#main')).toBeVisible();
	}
});

test(
	'PLT-Q-01: spend + activity blocks deep-link to their live surfaces (not disabled "Soon")',
	async ({ page }) => {
		await gotoApp(page, '/home');
		// Both /budgets and /activity are live (in the sidenav) — these must be
		// navigating links, not disabled "Soon" stubs. Each block's link is named
		// "See all →", so find it inside its own block.
		const seeBudgets = page
			.getByRole('region', { name: 'Spending' })
			.getByRole('link', { name: /See all/ });
		await expect(seeBudgets).toBeEnabled();
		await seeBudgets.click();
		await expect(page).toHaveURL(/\/budgets$/);

		await gotoApp(page, '/home');
		const seeActivity = page
			.getByRole('complementary', { name: 'Activity' })
			.getByRole('link', { name: /See all/ });
		await expect(seeActivity).toBeEnabled();
		await seeActivity.click();
		await expect(page).toHaveURL(/\/activity$/);
	}
);

test(
	'PLT-Q-03: net worth headline includes the investment portfolio',
	async ({ page }) => {
		await gotoApp(page, '/invest');
		const portfolio = toMinorUnits(
			(await page.getByRole('heading', { level: 2, name: /€/ }).textContent()) ?? ''
		);
		expect(portfolio).not.toBeNull();

		await gotoApp(page, '/home');
		const netWorth = toMinorUnits(
			(await page.locator('.figure').first().textContent()) ?? ''
		);
		expect(netWorth).not.toBeNull();
		// The home "Net worth" must be at least the portfolio value; it was far
		// smaller when it left investments out.
		expect(netWorth as number).toBeGreaterThanOrEqual(portfolio as number);
	}
);
