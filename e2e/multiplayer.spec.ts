import { expect, test } from '@playwright/test';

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

for (const { mode, button, first, second } of modes) {
  test(`${mode}: two players see each other move and leave`, async ({ page: one, context }) => {
    const room = crypto.randomUUID(); // tests run in parallel against one server
    const errors: string[] = [];
    context.on('weberror', (error) => errors.push(error.error().message));

    await one.goto('/');
    await one.getByLabel('Room').fill(room);
    await one.getByRole('button', { name: button }).click();
    await expect(one.getByRole('status')).toHaveText(first);

    const two = await context.newPage();
    await two.goto(`/?mode=${mode}&room=${room}`);
    await expect(two.getByRole('status')).toHaveText(second);
    await expect(one.getByRole('listitem')).toHaveCount(2);
    await expect(two.getByRole('listitem')).toHaveCount(2);

    // Both directions: each player moves to the arena edge and the other one sees it.
    await two.keyboard.down('KeyD');
    await expect(one.getByText('Player: 10.0, 0.0')).toBeVisible();
    await one.keyboard.down('ArrowUp');
    await expect(two.getByText(/Player: .+, -10\.0/)).toBeVisible();

    await two.close();
    await expect(one.getByRole('listitem')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
}

test('p2p: guests are told when the host leaves', async ({ page: host, context }) => {
  const url = `/?mode=p2p&room=${crypto.randomUUID()}`;
  await host.goto(url);
  await expect(host.getByRole('status')).toHaveText('Hosting (p2p)');
  const guest = await context.newPage();
  await guest.goto(url);
  await expect(guest.getByRole('status')).toHaveText('Connected to host (p2p)');

  await host.close();
  await expect(guest.getByRole('status')).toHaveText('Disconnected');
});
