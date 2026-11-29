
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


/**
 * Weist einem regulären Unterrichtsblock
 * einen geeigneten Raum zu.
 */
function assignAutoPlanningRoomToPlacement(
  data,
  state,
  placement
) {
  if (placement.block.type !== "regular") {
    return {
      success: false,
      reason: "Dieser Blocktyp wird hier nicht verarbeitet."
    };
  }

  const candidates = getAutoPlanningRoomCandidates(
    data,
    state,
    placement.block,
    placement.weekday,
    placement.periodStart,
    placement.periodEnd
  );

  for (const candidate of candidates) {
    const reserved = reserveAutoPlanningRoom(
      state,
      candidate.room.id,
      placement.weekday,
      placement.periodStart,
      placement.periodEnd
    );

    if (!reserved) {
      continue;
    }

    placement.roomId = candidate.room.id;
    placement.roomName = candidate.room.name;
    placement.roomIsFallback = candidate.isFallback;

    return {
      success: true,
      room: candidate.room,
      isFallback: candidate.isFallback
    };
  }

  return {
    success: false,
    reason: "Kein geeigneter freier Raum verfügbar."
  };
}


/**
 * Führt die automatische Raumzuweisung
 * für alle regulären Unterrichtsblöcke durch.
 */
function assignAutoPlanningRooms(data, state) {
  const placements = state.placements.filter(
    placement =>
      placement.block.type === "regular"
  );

  const assigned = [];
  const unassigned = [];

  for (const placement of placements) {
    const result = assignAutoPlanningRoomToPlacement(
      data,
      state,
      placement
    );

    if (result.success) {
      assigned.push({
        placement,
        room: result.room,
        isFallback: result.isFallback
      });
    } else {
      unassigned.push({
        placement,
        reason: result.reason
      });
    }
  }

  return {
    assigned,
    unassigned,
    total: placements.length,
    assignedCount: assigned.length,
    unassignedCount: unassigned.length,
    isComplete: unassigned.length === 0
  };
}


