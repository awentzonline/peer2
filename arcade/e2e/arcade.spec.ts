import { expect, type Page, test } from '@playwright/test';

const players = (page: Page) => page.locator('#players li');
const status = (page: Page) => page.getByRole('status');

for (const name of ['Monsters vs. Mob', 'Last Car Rolling', 'Trailblazer', 'Tailgate']) {
  test(`${name}: from the page into a room, and back`, async ({ page }) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('response', (response) => {
      if (response.status() >= 400) problems.push(response.url());
    });
    await page.goto('/');
    const poster = page.getByRole('link', { name });
    await poster.click();
    await page.getByRole('link', { name: 'All games' }).click();
    await poster.click();
    await page.getByLabel('Room').fill(crypto.randomUUID());
    await page.getByRole('button', { name: 'Client-server' }).click();
    await expect(status(page)).toContainText('Connected');
    await expect(players(page).filter({ hasText: 'You' })).toBeVisible();
    expect(problems).toEqual([]);
  });
}

test('peer-to-peer: two players meet in a room of one game', async ({ page: one, context }) => {
  const link = `/derby/?mode=p2p&room=${crypto.randomUUID()}`;
  await one.goto(link);
  await expect(players(one).filter({ hasText: 'You' })).toBeVisible();
  const two = await context.newPage();
  await two.goto(link);
  await expect(players(two).filter({ hasText: 'Player 1' })).toBeVisible();
  await expect(players(one).filter({ hasText: 'Player 2' })).toBeVisible();
});
