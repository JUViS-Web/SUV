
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


/**
 * Ermittelt geeignete Räume für einen Unterrichtsblock.
 * Fachräume haben Vorrang vor Klassenräumen.
 */
function getAutoPlanningRoomCandidates(
  data,
  state,
  block,
  weekday,
  periodStart,
  periodEnd
) {
  const subjectIds =
    block.type === "track"
      ? block.parallelGroups.map(group => group.subjectId)
      : [block.subjectId];

  const requiredRoomTypes = subjectIds
    .map(subjectId =>
      data.subjects.find(
        subject => subject.id === subjectId
      )?.required_room_type
    )
    .filter(Boolean);

  const requiredRoomType =
    requiredRoomTypes[0] || null;

  const availableRooms = data.rooms.filter(room =>
    isAutoPlanningRoomAvailable(
      state,
      room.id,
      weekday,
      periodStart,
      periodEnd
    )
  );

  if (requiredRoomType) {
    const specialistRooms = availableRooms.filter(
      room => room.room_type === requiredRoomType
    );

    if (specialistRooms.length > 0) {
      return specialistRooms.map(room => ({
        room,
        isFallback: false
      }));
    }
  }

  const classroomCandidates = availableRooms.filter(
    room =>
      String(room.room_type || "")
        .toLowerCase()
        .includes("klassenraum")
  );

  return classroomCandidates.map(room => ({
    room,
    isFallback: Boolean(requiredRoomType)
  }));
}


