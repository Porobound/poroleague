import { eq } from 'drizzle-orm';
import { GUILD_ID, SCHEDULING_CHANNEL_ID } from '$app/env/private';
import { pingMessage } from '#lib/discord.ts';
import { db } from '#lib/server/db/index.ts';
import { players } from '#lib/server/db/schema.ts';

// The "Ping in Discord" button: a logged-in member pings another player in the scheduling channel.
// Null hides it: logged out, their own page, no channel set, or an erased player (no Discord id).
export function ping(viewerId: string | null, playerId: string) {
	if (!viewerId || viewerId === playerId || !SCHEDULING_CHANNEL_ID) return null;
	const discordId = db
		.select({ discordId: players.discordId })
		.from(players)
		.where(eq(players.id, playerId))
		.get()?.discordId;
	if (!discordId) return null;
	return {
		message: pingMessage(discordId),
		url: `https://discord.com/channels/${GUILD_ID}/${SCHEDULING_CHANNEL_ID}`
	};
}
