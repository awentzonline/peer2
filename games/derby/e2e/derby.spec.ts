import { expect, type Page, test } from '@playwright/test';

const cars = (page: Page) => page.locator('#players li');
const car = (page: Page, name: string) => cars(page).filter({ hasText: name });
const status = (page: Page) => page.getByRole('status');
const newRoom = () => crypto.randomUUID();

const placeOf = async (page: Page, name: string) => {
  const { x, z } = await car(page, name).evaluate((row) => ({ ...(row as HTMLElement).dataset }));
  return { x: Number(x), z: Number(z) };
};
const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);
const totalDamage = (page: Page) =>
  cars(page).evaluateAll((rows) =>
    rows.reduce((sum, row) => sum + Number((row as HTMLElement).dataset.damage), 0),
  );
const started = (page: Page) => expect(page.locator('#clock')).toContainText('still rolling');

for (const mode of ['server', 'p2p'] as const) {
  test(`${mode}: two players drive, crash and leave among computer drivers`, async ({
    page: one,
    context,
  }) => {
    const errors: string[] = [];
    context.on('weberror', (error) => errors.push(error.error().message));
    const room = newRoom();
    await one.goto(`/?mode=${mode}&room=${room}`);
    await expect(car(one, 'You')).toBeVisible();
    // The second player has a bad connection.
    const two = await context.newPage();
    await two.goto(`/?mode=${mode}&room=${room}&lag=60&jitter=20&loss=3`);
    await expect(car(one, 'Player 2')).toBeVisible();
    await expect(car(two, 'Player 1')).toBeVisible();
    await expect(cars(one)).toHaveCount(8);

    await started(two);
    const before = await placeOf(one, 'Player 2');
    await two.keyboard.down('KeyW');
    await expect
      .poll(async () => distance(before, await placeOf(one, 'Player 2')))
      .toBeGreaterThan(5);
    await two.keyboard.press('KeyC'); // the driver's seat draws without errors
    await expect.poll(() => totalDamage(one), { timeout: 20_000 }).toBeGreaterThan(50);
    await two.keyboard.up('KeyW');

    // Both see the same: after all, it matters who hit whom.
    await expect
      .poll(async () => Math.abs((await totalDamage(one)) - (await totalDamage(two))))
      .toBeLessThan(60);

    // A computer driver takes the car over.
    await two.close();
    await expect(car(one, 'Player 2')).toHaveCount(0, { timeout: 3000 });
    await expect(cars(one)).toHaveCount(8);
    expect(errors).toEqual([]);
  });
}

test('p2p: the round goes on, damage included, when the host leaves', async ({ browser }) => {
  const url = `/?mode=p2p&room=${newRoom()}`;
  const join = async () => {
    const page = await (await browser.newContext()).newPage();
    await page.goto(url);
    await expect(car(page, 'You')).toBeVisible();
    return page;
  };
  const host = await join();
  const guest = await join();
  await expect(car(host, 'Player 2')).toBeVisible();
  await expect.poll(() => totalDamage(guest), { timeout: 25_000 }).toBeGreaterThan(80);

  const before = await totalDamage(guest);
  await host.close();
  await expect(status(guest)).toHaveText('Hosting (p2p)', { timeout: 5000 });
  await expect(car(guest, 'Player 1')).toHaveCount(0);
  await expect(cars(guest)).toHaveCount(8);
  expect(await totalDamage(guest)).toBeGreaterThan(before * 0.8);
  // The computer drivers are still at it.
  await expect.poll(() => totalDamage(guest), { timeout: 20_000 }).toBeGreaterThan(before + 40);
});
