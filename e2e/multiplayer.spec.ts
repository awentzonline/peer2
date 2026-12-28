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
// Tests run in parallel against one server, so each needs its own room.
const newRoom = () => crypto.randomUUID();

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

    // Both directions: each player moves to the arena edge and the other one sees it.
    await two.keyboard.down('KeyD');
    await expect(one.getByText('Player 2: 10.0, 0.0')).toBeVisible();
    await expect(two.getByText('You: 10.0, 0.0')).toBeVisible();
    await one.keyboard.down('ArrowUp');
    await expect(two.getByText('Player 1: -4.0, -10.0')).toBeVisible();

    await two.getByLabel('Message').fill('wasd ünïcode 👋');
    await two.keyboard.press('Enter');
    await expect(one.getByText('Player 2: wasd ünïcode 👋')).toBeVisible();
    await expect(two.getByText('You: wasd ünïcode 👋')).toBeVisible();

    await two.close();
    await expect(players(one)).toHaveCount(1, { timeout: 2000 });
    expect(errors).toEqual([]);
  });
}

test('p2p: guests are told when the host leaves', async ({ page: host, context }) => {
  const url = `/?mode=p2p&room=${newRoom()}`;
  await host.goto(url);
  await expect(status(host)).toHaveText('Hosting (p2p)');
  const guest = await context.newPage();
  await guest.goto(url);
  await expect(status(guest)).toHaveText('Connected to host (p2p)');

  await host.close();
  await expect(status(guest)).toHaveText(/^Disconnected: The host/);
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
  await page.goto(`/?mode=server&room=${newRoom()}`);
  await page.keyboard.down('KeyD');
  await expect(page.getByText('You: 10.0, 0.0')).toBeVisible();
  await page.keyboard.up('KeyD');

  await cut();
  await expect(status(page)).toHaveText('Reconnecting…');
  await expect(status(page)).toHaveText('Connected to server');
  await expect(page.getByText('You: 10.0, 0.0')).toBeVisible();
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
  const url = `/?mode=p2p&room=${newRoom()}`;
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
