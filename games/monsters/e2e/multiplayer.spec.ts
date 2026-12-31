import { expect, type Page, test } from '@playwright/test';

const modes = [
  {
    mode: 'server',
    button: 'Client-server',
    first: 'Connected to server',
    second: 'Connected to server',
  },
  {
    mode: 'p2p',
    button: 'Peer-to-peer',
    first: 'Hosting (p2p)',
    second: 'Connected to host (p2p)',
  },
];

const status = (page: Page) => page.getByRole('status');
const players = (page: Page) => page.locator('#players li');
const player = (page: Page, name: string) => players(page).filter({ hasText: name });
/** Where a page shows a player. The edges of the street are at x = 0 and z = ±2.6. */
const expectAt = async (page: Page, name: string, place: { x?: string; z?: string }) => {
  for (const [axis, value] of Object.entries(place)) {
    await expect(player(page, name)).toHaveAttribute(`data-${axis}`, value);
  }
};
// Tests run in parallel against one server, so each needs its own room.
const newRoom = () => crypto.randomUUID();
// Up to six pages draw at once on one graphics chip, which is slow at 60 frames per second.
const CALM = '&fps=30';

for (const { mode, button, first, second } of modes) {
  test(`${mode}: two players move, chat and leave`, async ({ page: one, context }) => {
    const errors: string[] = [];
    context.on('weberror', (error) => errors.push(error.error().message));
    const room = newRoom();

    await one.goto('/');
    await one.getByLabel('Room').fill(room);
    await one.getByRole('button', { name: button }).click();
    await expect(status(one)).toHaveText(first);

    // The second player has a bad connection.
    const two = await context.newPage();
    await two.goto(`/?mode=${mode}&room=${room}&lag=60&jitter=20&loss=3`);
    await expect(status(two)).toHaveText(second);
    await expect(players(one)).toHaveCount(2);
    await expect(players(two)).toHaveCount(2);

    // Both directions: each player walks to an edge and the other one sees it.
    await two.keyboard.down('KeyA');
    await expectAt(one, 'Player 2', { x: '0.0', z: '1.2' });
    await expectAt(two, 'You', { x: '0.0', z: '1.2' });
    await one.keyboard.down('ArrowUp');
    await expectAt(two, 'Player 1', { x: '3.0', z: '-2.6' });

    await two.getByLabel('Message').fill('wasd ünïcode 👋');
    await two.keyboard.press('Enter');
    await expect(one.getByText('Player 2: wasd ünïcode 👋')).toBeVisible();
    await expect(two.getByText('You: wasd ünïcode 👋')).toBeVisible();

    await two.close();
    await expect(players(one)).toHaveCount(1, { timeout: 2000 });
    expect(errors).toEqual([]);
  });
}

for (const how of ['leaves', 'crashes'] as const) {
  test(`p2p: the game goes on when the host ${how}`, async ({ browser }) => {
    const url = `/?mode=p2p&room=${newRoom()}${CALM}`;
    // Separate contexts get separate processes, so that a crash only hits one of them.
    const join = async () => {
      const page = await (await browser.newContext()).newPage();
      await page.goto(url);
      await expect(player(page, 'You')).toBeVisible(); // so that ids follow the order
      return page;
    };
    const host = await join();
    await expect(status(host)).toHaveText('Hosting (p2p)');
    const guests = [await join(), await join()] as const;
    for (const guest of guests) await expect(players(guest)).toHaveCount(3);
    await guests[0].keyboard.press('KeyA', { delay: 2000 });
    await expectAt(guests[1], 'Player 2', { x: '0.0', z: '1.2' });

    if (how === 'leaves') await host.close();
    else host.goto('chrome://crash').catch(() => {});

    // One of them takes over, and both are still who and where they were.
    const states = async () => (await Promise.all(guests.map((g) => status(g).innerText()))).sort();
    await expect
      .poll(states, { timeout: how === 'leaves' ? 5000 : 20_000 })
      .toEqual(['Connected to host (p2p)', 'Hosting (p2p)']);
    await expectAt(guests[0], 'You', { x: '0.0', z: '1.2' });
    await expectAt(guests[1], 'Player 2', { x: '0.0', z: '1.2' });
    if (how === 'leaves') for (const guest of guests) await expect(players(guest)).toHaveCount(2);

    // It is a working game: moves arrive, and new players can join.
    await guests[1].keyboard.press('KeyS', { delay: 3000 });
    await expectAt(guests[0], 'Player 3', { z: '2.6' });
    const late = await join();
    await expectAt(late, 'Player 2', { x: '0.0', z: '1.2' });
  });
}

test('p2p: a host that hangs is replaced, and follows the others when it is back', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const url = `/?mode=p2p&room=${newRoom()}${CALM}`;
  const join = async () => {
    const page = await (await browser.newContext()).newPage();
    await page.goto(url);
    await expect(player(page, 'You')).toBeVisible();
    return page;
  };
  const host = await join();
  const guest = await join();
  await expect(players(host)).toHaveCount(2);

  const hang = host.evaluate(() => {
    for (const end = Date.now() + 26_000; Date.now() < end; );
  });
  await expect(status(guest)).toHaveText('Hosting (p2p)', { timeout: 25_000 });
  await hang;
  await expect(status(host)).toHaveText('Connected to host (p2p)', { timeout: 15_000 });
  await expect(players(guest)).toHaveCount(2);

  // They really are in the same game again.
  await host.keyboard.press('KeyS', { delay: 3000 });
  await expectAt(guest, 'Player', { z: '2.6' });
});

test('server: a player whose connection breaks comes back as the same player', async ({ page }) => {
  // Playwright sits between the page and the server, and can cut the connection.
  let cut = async () => {};
  await page.routeWebSocket(/\/ws\/play/, (socket) => {
    const server = socket.connectToServer();
    cut = async () => {
      await server.close({ code: 4000 });
      await socket.close({ code: 4000 });
    };
  });
  await page.goto(`/?mode=server&room=${newRoom()}${CALM}`);
  await page.keyboard.down('KeyA');
  await expectAt(page, 'You', { x: '0.0' });
  await page.keyboard.up('KeyA');

  await cut();
  await expect(status(page)).toHaveText('Reconnecting…');
  await expect(status(page)).toHaveText('Connected to server');
  await expectAt(page, 'You', { x: '0.0' });
  await expect(players(page)).toHaveCount(1);
});

test('p2p: the game survives losing the signaling server, and stays open to new players', async ({
  page: host,
  context,
}) => {
  let cut = async () => {};
  await host.routeWebSocket(/\/ws\/signal/, (socket) => {
    const server = socket.connectToServer();
    cut = async () => {
      await server.close({ code: 4000 });
      await socket.close({ code: 4000 });
    };
  });
  const url = `/?mode=p2p&room=${newRoom()}${CALM}`;
  await host.goto(url);
  await expect(status(host)).toHaveText('Hosting (p2p)');
  const guest = await context.newPage();
  await guest.goto(url);
  await expect(players(host)).toHaveCount(2);

  await cut();
  const late = await context.newPage();
  await late.goto(url);
  await expect(players(late)).toHaveCount(3, { timeout: 15_000 });
  await expect(status(guest)).toHaveText('Connected to host (p2p)');
});
