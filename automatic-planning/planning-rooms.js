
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
const placements = state.placements
  .filter(
    placement =>
      placement.block.type === "regular"
  )
  .sort((a, b) => {
    const subjectA = data.subjects.find(
      subject => subject.id === a.block.subjectId
    );

    const subjectB = data.subjects.find(
      subject => subject.id === b.block.subjectId
    );

    const requiresSpecialistRoomA =
      Boolean(subjectA?.required_room_type);

    const requiresSpecialistRoomB =
      Boolean(subjectB?.required_room_type);

    return (
      Number(requiresSpecialistRoomB) -
      Number(requiresSpecialistRoomA)
    );
  });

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

/**
 * Prüft unabhängig die Raumzuweisungen.
 */
function validateAutoPlanningRooms(data, state) {
  const conflicts = [];
  const unassigned = [];
  const roomOccupancy = new Map();

  const placements = state.placements.filter(
    placement =>
      placement.block.type === "regular"
  );

  for (const placement of placements) {
    if (!placement.roomId) {
      unassigned.push({
        placement,
        reason: "Kein Raum zugewiesen."
      });

      continue;
    }

    const room = data.rooms.find(
      item => item.id === placement.roomId
    );

    if (!room || room.is_active === false) {
      conflicts.push({
        placement,
        reason: "Raum existiert nicht oder ist inaktiv."
      });

      continue;
    }

    for (
      let period = placement.periodStart;
      period <= placement.periodEnd;
      period++
    ) {
      const key =
        `${placement.roomId}:${placement.weekday}:${period}`;

      if (roomOccupancy.has(key)) {
        conflicts.push({
          placement,
          reason:
            `Raum ${room.name} ist gleichzeitig mehrfach belegt.`
        });
      } else {
        roomOccupancy.set(key, placement);
      }
    }
  }

  return {
    valid: conflicts.length === 0,
    conflictCount: conflicts.length,
    conflicts,
    unassigned,
    total: placements.length,
    assignedCount:
      placements.length - unassigned.length - conflicts.length,
    unassignedCount: unassigned.length
  };
}

/**
 * Weist jedem einzelnen Schienenkurs
 * einen eigenen geeigneten Raum zu.
 */
function assignAutoPlanningTrackRooms(data, state) {
  const trackPlacements = state.placements.filter(
    placement =>
      placement.block.type === "track"
  );

  const assigned = [];
  const unassigned = [];

  for (const placement of trackPlacements) {
    const usedRoomIds = new Set();

    for (const assignment of placement.assignments || []) {
      const subject = data.subjects.find(
        item => item.id === assignment.subjectId
      );

      const requiredRoomType =
        subject?.required_room_type || null;

      const availableRooms = data.rooms.filter(room =>
        !usedRoomIds.has(room.id) &&
        isAutoPlanningRoomAvailable(
          state,
          room.id,
          placement.weekday,
          placement.periodStart,
          placement.periodEnd
        )
      );

      let candidates = [];

      if (requiredRoomType) {
        candidates = availableRooms.filter(
          room =>
            room.room_type === requiredRoomType
        );
      }

      let isFallback = false;

      if (candidates.length === 0) {
        candidates = availableRooms.filter(
          room =>
            String(room.room_type || "")
              .toLowerCase()
              .includes("klassenraum")
        );

        isFallback = Boolean(requiredRoomType);
      }

      const room = candidates[0];

      if (!room) {
        unassigned.push({
          placement,
          assignment,
          reason:
            "Kein geeigneter freier Raum für diesen Schienenkurs."
        });

        continue;
      }

      const reserved = reserveAutoPlanningRoom(
        state,
        room.id,
        placement.weekday,
        placement.periodStart,
        placement.periodEnd
      );

      if (!reserved) {
        unassigned.push({
          placement,
          assignment,
          reason: "Raum konnte nicht reserviert werden."
        });

        continue;
      }

      usedRoomIds.add(room.id);

      assignment.roomId = room.id;
      assignment.roomName = room.name;
      assignment.roomIsFallback = isFallback;

      assigned.push({
        placement,
        assignment,
        room,
        isFallback
      });
    }
  }

  return {
    assigned,
    unassigned,
    assignedCount: assigned.length,
    unassignedCount: unassigned.length,
    isComplete: unassigned.length === 0
  };
}

/**
 * Prüft die Raumzuweisungen einzelner Schienenkurse
 * einschließlich möglicher Konflikte mit regulären Blöcken.
 */
function validateAutoPlanningTrackRooms(data, state) {
  const conflicts = [];
  const unassigned = [];
  const roomOccupancy = new Map();

  let totalCourses = 0;
  let assignedCourses = 0;

  // Zuerst alle regulären Raumbelegungen übernehmen.
  const regularPlacements = state.placements.filter(
    placement =>
      placement.block.type === "regular"
  );

  for (const placement of regularPlacements) {
    if (!placement.roomId) {
      continue;
    }

    for (
      let period = placement.periodStart;
      period <= placement.periodEnd;
      period++
    ) {
      const key =
        `${placement.roomId}:${placement.weekday}:${period}`;

      roomOccupancy.set(key, placement);
    }
  }

  // Anschließend die einzelnen Schienenkurse prüfen.
  const trackPlacements = state.placements.filter(
    placement =>
      placement.block.type === "track"
  );

  for (const placement of trackPlacements) {
    for (const assignment of placement.assignments || []) {
      totalCourses++;

      if (!assignment.roomId) {
        unassigned.push({
          placement,
          assignment,
          reason: "Kein Raum zugewiesen."
        });

        continue;
      }

      const room = data.rooms.find(
        item => item.id === assignment.roomId
      );

      if (!room) {
        conflicts.push({
          placement,
          assignment,
          reason: "Raum existiert nicht oder ist nicht aktiv."
        });

        continue;
      }

      let hasConflict = false;

      for (
        let period = placement.periodStart;
        period <= placement.periodEnd;
        period++
      ) {
        const key =
          `${assignment.roomId}:${placement.weekday}:${period}`;

        if (roomOccupancy.has(key)) {
          conflicts.push({
            placement,
            assignment,
            reason:
              `Raum ${room.name} ist gleichzeitig mehrfach belegt.`
          });

          hasConflict = true;
        } else {
          roomOccupancy.set(key, placement);
        }
      }

      if (!hasConflict) {
        assignedCourses++;
      }
    }
  }

  return {
    valid: conflicts.length === 0,
    conflictCount: conflicts.length,
    conflicts,
    unassigned,
    totalCourses,
    assignedCourses,
    unassignedCount: unassigned.length
  };
}


