/** Loopback and tests only. Stand in for PlayDrop's per-player view of a launch. */
export const playdrop = {
  social: {
    async getParty(player) {
      const prefix = "local-room:";
      if (!player.socialGrant.startsWith(prefix)) return null;
      const [roomId, id] = player.socialGrant.slice(prefix.length).split(":");
      const leaderUserId = Number(id);
      return {
        leaderUserId, members: [{ userId: player.userId }, { userId: leaderUserId }],
        launch: { revision: 1, status: "joining", roomId },
      };
    },
  },
};
