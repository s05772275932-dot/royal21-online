function publicRoom(room, viewerId) {
  const finished = room.phase === 'finished';

  const players = Object.entries(room.players).map(([id, p]) => ({
    id,
    name: p.name,
    chips: p.chips,
    bet: p.bet,
    hand: finished || id === viewerId ? p.hand : [],
    status: p.status,
    result: p.result,
    isHost: id === room.host
  })).sort((a, b) => b.chips - a.chips);

  return {
    code: room.code,
    host: room.host,
    phase: room.phase,
    players,
    dealer: finished ? room.dealer : room.dealer.slice(0, 1),
    currentTurn: room.turnOrder[room.turnIndex] || null,
    message: room.message,
    round: room.round
  };
}

function broadcast(room) {
  for (const id of Object.keys(room.players)) {
    io.to(id).emit('roomUpdate', publicRoom(room, id));
  }
}
