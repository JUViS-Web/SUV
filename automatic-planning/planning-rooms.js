
/* =====================================================
   SUV – Automatische Raumplanung
   Modul: planning-rooms.js
   ===================================================== */

/**
 * Prüft, ob ein Raum während eines gesamten
 * Unterrichtsblocks verfügbar ist.
 */
function isAutoPlanningRoomAvailable(
  state,
  roomId,
  weekday,
  periodStart,
  periodEnd
) {
  if (!state || !roomId) {
    return false;
  }

  for (
    let period = periodStart;
    period <= periodEnd;
    period++
  ) {
    const key = `${roomId}:${weekday}:${period}`;

    if (state.roomOccupancy.has(key)) {
      return false;
    }
  }

  return true;
}

/**
 * Reserviert einen Raum für einen Unterrichtsblock.
 */
function reserveAutoPlanningRoom(
  state,
  roomId,
  weekday,
  periodStart,
  periodEnd
) {
  if (
    !isAutoPlanningRoomAvailable(
      state,
      roomId,
      weekday,
      periodStart,
      periodEnd
    )
  ) {
    return false;
  }

  for (
    let period = periodStart;
    period <= periodEnd;
    period++
  ) {
    const key = `${roomId}:${weekday}:${period}`;

    state.roomOccupancy.set(key, true);
  }

  return true;
}

