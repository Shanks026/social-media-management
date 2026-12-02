/**
 * Group a message's reactions by emoji for its pills, oldest emoji first.
 *
 * @param {{ emoji: string, user_id: string }[]} reactions
 * @param {Record<string, { full_name?: string, email?: string }>} memberMap
 * @param {string} currentUserId
 * @returns {{ emoji: string, count: number, reactedByMe: boolean, reactorNames: string }[]}
 */
export function groupReactions(reactions, memberMap, currentUserId) {
  const map = new Map()
  for (const r of reactions || []) {
    if (!map.has(r.emoji)) map.set(r.emoji, [])
    map.get(r.emoji).push(r.user_id)
  }
  return Array.from(map.entries()).map(([emoji, userIds]) => ({
    emoji,
    count: userIds.length,
    reactedByMe: userIds.includes(currentUserId),
    reactorNames: userIds
      .map((uid) => memberMap[uid]?.full_name || memberMap[uid]?.email || 'Someone')
      .join(', '),
  }))
}
