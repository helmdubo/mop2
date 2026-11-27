// Где вызвана команда: данные для проверки категории (src/guard.ts), только из кэша discord.js.
// С намерением Guilds кэш получает все каналы сервера и активные треды, видимые боту. Бот не
// запрашивает каналы у Discord отдельно: чего нет в кэше, то считается «не в категории».

import type { Interaction } from 'discord.js';
import type { ChannelPlace } from '../guard.js';

export function placeOf(interaction: Interaction): ChannelPlace | null {
  const channelId = interaction.channelId;
  if (!interaction.inCachedGuild() || !channelId) return null;
  const channel = interaction.guild.channels.cache.get(channelId) ?? interaction.client.channels.cache.get(channelId);
  if (!channel || channel.isDMBased()) return null;
  if (channel.isThread()) {
    const parent = channel.parentId ? interaction.guild.channels.cache.get(channel.parentId) : undefined;
    return {
      guildId: interaction.guildId,
      isThread: true,
      parentId: channel.parentId,
      parentCategoryId: parent && !parent.isThread() ? parent.parentId : null,
    };
  }
  return {
    guildId: interaction.guildId,
    isThread: false,
    parentId: 'parentId' in channel ? channel.parentId : null,
    parentCategoryId: null,
  };
}
