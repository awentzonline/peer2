import { expect, type Page, test } from '@playwright/test';

const scouts = (page: Page) => page.locator('#players li');
const scout = (page: Page, name: string) => scouts(page).filter({ hasText: name });
const status = (page: Page) => page.getByRole('status');
const survivors = (page: Page) => page.locator('#survivors b');
const banner = (page: Page) => page.locator('#banner');
const newRoom = () => crypto.randomUUID();

const xOf = async (page: Page, name: string) =>
  Number(await scout(page, name).evaluate((row) => (row as HTMLElement).dataset.x));
const wagonsAt = async (page: Page) =>
  Number(await page.locator('#where').evaluate((text) => (text as HTMLElement).dataset.x));

/** Walks west, which is where everybody looks at first, and plants a flag there. */
async function leadOn(page: Page): Promise<void> {
  const from = await xOf(page, 'You');
  await page.keyboard.down('KeyW');
  await expect.poll(() => xOf(page, 'You'), { timeout: 20_000 }).toBeGreaterThan(from + 12);
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyF', { delay: 120 });
}

for (const mode of ['server', 'p2p'] as const) {
  test(`${mode}: two scouts lead the wagons on, and make them halt`, async ({
    page: one,
    context,
  }) => {
    const errors: string[] = [];
    context.on('weberror', (error) => errors.push(error.error().message));
    const room = newRoom();
    await one.goto(`/?mode=${mode}&room=${room}`);
    await expect(scout(one, 'You')).toBeVisible();
    await expect(survivors(one)).toHaveText('24');
    await expect(banner(one)).toContainText('plant a flag');
    // The second player has a bad connection.
    const two = await context.newPage();
    await two.goto(`/?mode=${mode}&room=${room}&lag=60&jitter=20&loss=3`);
    await expect(scout(one, 'Player 2')).toBeVisible();
    await expect(scout(two, 'Player 1')).toBeVisible();

    await leadOn(two);
    for (const page of [one, two])
      await expect(banner(page)).toHaveAttribute('data-phase', 'travel');
    const start = await wagonsAt(one);
    await expect.poll(() => wagonsAt(one), { timeout: 20_000 }).toBeGreaterThan(start + 3);
    expect(Math.abs((await wagonsAt(one)) - (await wagonsAt(two)))).toBeLessThan(3);

    // Either of them can call a halt.
    await one.bringToFront();
    await one.keyboard.press('KeyH', { delay: 120 });
    await expect(banner(two)).toHaveText(/next flag|camp/);

    await two.close();
    await expect(scouts(one)).toHaveCount(1, { timeout: 3000 });
    expect(errors).toEqual([]);
  });
}

test('p2p: the journey goes on when the host leaves', async ({ browser }) => {
  const url = `/?mode=p2p&room=${newRoom()}`;
  const join = async () => {
    const page = await (await browser.newContext()).newPage();
    await page.goto(url);
    await expect(scout(page, 'You')).toBeVisible();
    return page;
  };
  const host = await join();
  const guest = await join();
  await expect(scout(host, 'Player 2')).toBeVisible();
  await leadOn(guest);
  const start = await wagonsAt(guest);
  await expect.poll(() => wagonsAt(guest), { timeout: 20_000 }).toBeGreaterThan(start + 2);

  const before = await wagonsAt(guest);
  await host.close();
  await expect(status(guest)).toHaveText('Hosting (p2p)', { timeout: 5000 });
  await expect(scouts(guest)).toHaveCount(1);
  await expect(survivors(guest)).toHaveText('24');
  expect(await wagonsAt(guest)).toBeGreaterThan(before - 1);
  await expect.poll(() => wagonsAt(guest), { timeout: 20_000 }).toBeGreaterThan(before + 2);
});
