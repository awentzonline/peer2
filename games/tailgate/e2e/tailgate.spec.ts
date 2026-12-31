import { expect, type Page, test } from '@playwright/test';

const crowds = (page: Page) => page.locator('#players li');
const crowd = (page: Page, name: string) => crowds(page).filter({ hasText: name });
const status = (page: Page) => page.getByRole('status');
const newRoom = () => crypto.randomUUID();

const placeOf = async (page: Page, name: string) =>
  Number(await crowd(page, name).getAttribute('data-x'));
/** Where the first of the people aims: 0 is ahead, and half a turn is behind. */
const aimOf = async (page: Page, name: string) =>
  Number((await crowd(page, name).getAttribute('data-aim'))?.split(',')[0]);
const aliens = async (page: Page) =>
  Number(await page.locator('#players').getAttribute('data-alien'));

for (const mode of ['server', 'p2p'] as const) {
  test(`${mode}: two crowds run, aim and fight`, async ({ page: one, context }) => {
    const errors: string[] = [];
    context.on('weberror', (error) => errors.push(error.error().message));
    const room = newRoom();
    await one.goto(`/?mode=${mode}&room=${room}`);
    await expect(crowd(one, 'You')).toBeVisible();
    // The second player has a bad connection.
    const two = await context.newPage();
    await two.goto(`/?mode=${mode}&room=${room}&lag=60&jitter=20&loss=3`);
    await expect(crowd(one, 'Player 2')).toBeVisible();
    await expect(crowd(two, 'Player 1')).toBeVisible();
    await expect(two.locator('#crew li')).toHaveCount(5);

    // They follow the mouse, over the top to the other side.
    await two.mouse.move(300, 130);
    await expect.poll(() => aimOf(one, 'Player 2')).toBeLessThan(1.2);
    await two.mouse.move(10, 130);
    await expect.poll(() => aimOf(one, 'Player 2')).toBeGreaterThan(1.9);

    const before = await placeOf(one, 'Player 2');
    await two.keyboard.down('KeyD');
    await expect.poll(() => placeOf(one, 'Player 2')).toBeGreaterThan(before + 6);
    await two.keyboard.up('KeyD');
    await two.keyboard.down('KeyA');
    const turned = await placeOf(one, 'Player 2');
    await expect.poll(() => placeOf(one, 'Player 2')).toBeLessThan(turned - 3);
    await two.keyboard.up('KeyA');

    // Away from the camera, and back.
    const across = async () => Number(await crowd(one, 'Player 2').getAttribute('data-z'));
    const lane = await across();
    await two.keyboard.down('KeyW');
    await expect.poll(across).toBeLessThan(lane - 2);
    await two.keyboard.up('KeyW');
    await two.keyboard.down('KeyS');
    await expect.poll(across).toBeGreaterThan(lane);
    await two.keyboard.up('KeyS');

    // They come, and somebody shoots at them.
    await expect.poll(() => aliens(two), { timeout: 20_000 }).toBeGreaterThan(1);
    await two.mouse.down();
    await two.waitForTimeout(1500);
    await two.mouse.up();

    await two.close();
    await expect(crowd(one, 'Player 2')).toHaveCount(0, { timeout: 3000 });
    expect(errors).toEqual([]);
  });
}

test('everybody gets into the truck, drives off, and gets out again', async ({ page }) => {
  await page.goto(`/?mode=server&room=${newRoom()}`);
  const own = crowd(page, 'You');
  await expect(own).toBeVisible();
  await page.keyboard.down('KeyD');
  await expect(page.locator('#hint')).toContainText('Everybody in', { timeout: 20_000 });
  await page.keyboard.up('KeyD');
  await page.keyboard.press('KeyE', { delay: 100 });
  await expect.poll(async () => Number(await own.getAttribute('data-riding'))).toBeGreaterThan(2);
  await expect(page.locator('#health')).toBeVisible();
  const before = await placeOf(page, 'You');
  await page.keyboard.down('KeyA');
  await expect.poll(() => placeOf(page, 'You')).toBeLessThan(before - 6);
  await page.keyboard.up('KeyA');
  await page.keyboard.press('KeyE', { delay: 100 });
  await expect(own).toHaveAttribute('data-riding', '0');
  await expect(page.locator('#health')).toBeHidden();
});

test('p2p: the fight goes on when the host leaves', async ({ browser }) => {
  const url = `/?mode=p2p&room=${newRoom()}`;
  const join = async () => {
    const page = await (await browser.newContext()).newPage();
    await page.goto(url);
    await expect(crowd(page, 'You')).toBeVisible();
    return page;
  };
  const host = await join();
  const guest = await join();
  await expect(crowd(host, 'Player 2')).toBeVisible();
  await guest.keyboard.down('KeyD');
  await expect.poll(() => placeOf(guest, 'You')).toBeGreaterThan(105);
  await guest.keyboard.up('KeyD');

  await host.close();
  await expect(status(guest)).toHaveText('Hosting (p2p)', { timeout: 5000 });
  await expect(crowd(guest, 'Player 1')).toHaveCount(0);
  expect(await placeOf(guest, 'You')).toBeGreaterThan(100);
  await expect.poll(() => aliens(guest), { timeout: 20_000 }).toBeGreaterThan(1);
});
