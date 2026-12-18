import { describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { players } from '#lib/server/db/schema.ts';
import { ping } from '#lib/server/ping.ts';

const seed = () =>
	db
		.insert(players)
		.values([
			{ id: 'me', discordId: '111', displayName: 'Me' },
			{ id: 'them', discordId: '222', displayName: 'Them' },
			{ id: 'gone', discordId: null, displayName: 'Former player 3f9a' }
		])
		.run();

describe('ping', () => {
	it('copies a mention of the player and opens the scheduling channel', () => {
		seed();
		expect(ping('me', 'them')).toEqual({
			message: '<@222> yo, when gaem? ',
			url: 'https://discord.com/channels/test-guild/test-channel'
		});
	});

	it('is off when logged out, on your own page, or for an erased or unknown player', () => {
		seed();
		expect(ping(null, 'them')).toBeNull();
		expect(ping('me', 'me')).toBeNull();
		expect(ping('me', 'gone')).toBeNull();
		expect(ping('me', 'nobody')).toBeNull();
	});

	it('is off while no scheduling channel is set', async () => {
		seed();
		vi.resetModules();
		vi.doMock('$app/env/private', () => ({
			DATABASE_URL: ':memory:',
			GUILD_ID: 'g',
			SCHEDULING_CHANNEL_ID: ''
		}));
		const { ping } = await import('#lib/server/ping.ts');
		expect(ping('me', 'them')).toBeNull();
		vi.doUnmock('$app/env/private');
	});
});
