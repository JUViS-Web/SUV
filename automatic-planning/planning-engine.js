
/* SUV – Automatische Stundenplanung
   Modul: Planungsdaten laden und vorbereiten */

window.suvAutoPlanningEngine = {
  data: null
};


async function loadAutoPlanningEngineData(
  schoolYearId,
  gradeLevelId
) {
  if (!schoolYearId || !gradeLevelId) {
    throw new Error(
      "Schuljahr oder Jahrgang fehlt."
    );
  }

  const [
    daysResult,
    timesResult,
    roomsResult,
    rulesResult,
    timeRulesResult,
    demandResult
  ] = await Promise.all([
    suvDb
      .from("school_days")
      .select("id, day_number, day_name, is_active")
      .eq("is_active", true)
      .order("day_number"),

    suvDb
      .from("lesson_times")
      .select(
        "id, lesson_number, start_time, end_time"
      )
      .order("lesson_number"),

    suvDb
      .from("rooms")
      .select(
        "id, name, room_type, capacity, equipment"
      )
      .eq("is_active", true)
      .order("name"),

    suvDb
      .from("planning_rules")
      .select(
      "id, rule_code, scope_type, grade_level_id, class_id, teacher_id, subject_id, room_id, rule_value, rule_strength, priority"
)
      .eq("school_year_id", schoolYearId)
      .eq("is_active", true)
      .order("priority"),

    suvDb
      .from("time_rules")
      .select(
      "id, teacher_id, class_id, room_id, subject_id, rule_type, weekday, period_from, period_to, reason, priority"
)
      .eq("school_year_id", schoolYearId),

    loadPlanningDemandData(
      schoolYearId,
      gradeLevelId
    )
  ]);

  const results = [
    daysResult,
    timesResult,
    roomsResult,
    rulesResult,
    timeRulesResult
  ];

  const failedResult = results.find(
    result => result.error
  );

  if (failedResult) {
    throw failedResult.error;
  }

  const classIds = demandResult.classes.map(
    item => item.id
  );

  let classTeachers = [];

  if (classIds.length > 0) {
    const { data, error } = await suvDb
      .from("class_teachers")
      .select("class_id, teacher_id")
      .in("class_id", classIds);

    if (error) throw error;

    classTeachers = data || [];
  }

  const subjectIds = [
    ...new Set(
      demandResult.demand.map(
        item => item.subjectId
      )
    )
  ];

  let subjects = [];

  if (subjectIds.length > 0) {
    const { data, error } = await suvDb
      .from("subjects")
      .select(
        "id, name, short_code, department, required_room_type"
      )
      .in("id", subjectIds);

    if (error) throw error;

    subjects = data || [];
  }

  const teacherData =
    window.suvPlanningTeacherData || {
      teachers: [],
      assignments: []
    };

  const engineData = {
    schoolYearId,
    gradeLevelId,

    schoolDays: daysResult.data || [],
    lessonTimes: timesResult.data || [],
    rooms: roomsResult.data || [],

    planningRules: rulesResult.data || [],
    timeRules: timeRulesResult.data || [],

        classes: demandResult.classes,
    demand: demandResult.demand,

    requirements: demandResult.requirements,
    regularBlocks: demandResult.regularBlocks,

    offerings: demandResult.offerings,
    classLinks: demandResult.classLinks,
    courseGroups: demandResult.groups,
    trackBlocks: demandResult.trackBlocks,

    subjects,

    classTeachers,

    teachers: teacherData.teachers,
    teacherSubjects: teacherData.assignments
  };

  window.suvAutoPlanningEngine.data =
    engineData;

  return engineData;
}

// Unterrichtsbedarfe in planbare Blöcke umwandeln

function buildAutoPlanningBlocks(data) {
  const blocks = [];

  // Reguläre Unterrichtsblöcke
  for (const classItem of data.classes) {
    for (const requirement of data.requirements) {
      const subject = data.subjects.find(
        item => item.id === requirement.subject_id
      );

      const replacedByTrack = data.classLinks.some(
        link =>
          link.class_id === classItem.id &&
          data.courseGroups.some(
            group =>
              group.offering_id ===
                link.grade_course_offering_id &&
              group.subject_id === requirement.subject_id
          )
      );

      if (replacedByTrack) {
        continue;
      }
       
      const matchingBlocks = data.regularBlocks
        .filter(
          block =>
            block.grade_subject_requirement_id ===
            requirement.id
        )
        .sort(
          (a, b) => a.block_number - b.block_number
        );

      for (const block of matchingBlocks) {
        
blocks.push({
  type: "regular",
  classId: classItem.id,
  className: classItem.name,
  subjectId: requirement.subject_id,
  subjectName: subject?.name || "Unbekannt",
  isClassTeacherLesson:
    subject?.name === "Klassenlehrerstunde",
  classTeacherIds: data.classTeachers
    .filter(item => item.class_id === classItem.id)
    .map(item => item.teacher_id),
  blockNumber: block.block_number,
  lessonBlockRequirementId: block.id,
  periodsCount: block.periods_count
});
      }
    }
  }

   // Schienenunterricht als gemeinsame Zeitblöcke
  for (const offering of data.offerings) {
    const participatingClasses = data.classLinks
      .filter(
        link =>
          link.grade_course_offering_id === offering.id
      )
      .map(link =>
        data.classes.find(
          item => item.id === link.class_id
        )
      )
      .filter(Boolean);
     
    if (participatingClasses.length === 0) {
      continue;
    }
     
    const matchingBlocks = data.trackBlocks
      .filter(
        block =>
          block.grade_course_offering_id === offering.id
      )
      .sort(
        (a, b) => a.block_number - b.block_number
      );

    const groups = data.courseGroups
      .filter(
        group => group.offering_id === offering.id
      )
      .map(group => {
        const subject = data.subjects.find(
          item => item.id === group.subject_id
        );

                const courseCount = Number(
          group.course_count || 0
        );

        return {
          subjectId: group.subject_id,
          subjectName: subject?.name || "Unbekannt",
          courseCount,
          weeklyPeriods: Number(
            group.weekly_periods || 0
          ),

          courses: Array.from(
            { length: courseCount },
            (_, index) => ({
              courseNumber: index + 1,
              teacherId: null,
              roomId: null
            })
          )
        };
      });

    for (const block of matchingBlocks) {
      blocks.push({
        type: "track",
        offeringId: offering.id,
        offeringName: offering.offering_name,

        participatingClassIds:
          participatingClasses.map(item => item.id),

        participatingClassNames:
          participatingClasses.map(item => item.name),

        blockNumber: block.block_number,
        periodsCount: block.periods_count,

        parallelGroups: groups
      });
    }
  }

  return blocks;
}


function createAutoPlanningPlacementState(data) {
  const slots = [];

  const schoolDays = [...data.schoolDays].sort(
    (a, b) => a.day_number - b.day_number
  );

  const lessonTimes = [...data.lessonTimes].sort(
    (a, b) => a.lesson_number - b.lesson_number
  );

  for (const day of schoolDays) {
    for (const lesson of lessonTimes) {
      slots.push({
        weekday: day.day_number,
        dayName: day.day_name,
        periodNumber: lesson.lesson_number,
        startTime: lesson.start_time,
        endTime: lesson.end_time
      });
    }
  }

  return {
    slots,
    placements: [],
    unplaced: [],
    classOccupancy: new Map(),
    teacherOccupancy: new Map(),
    subjectDays: new Map(),
    roomOccupancy: new Map(),
    conflicts: []
  };
}


function getAutoPlanningBlockTimeWindows(
  state,
  periodsCount
) {
  const windows = [];

  const days = [
    ...new Set(
      state.slots.map(slot => slot.weekday)
    )
  ];

  for (const weekday of days) {
    const daySlots = state.slots
      .filter(slot => slot.weekday === weekday)
      .sort(
        (a, b) => a.periodNumber - b.periodNumber
      );

    for (
      let index = 0;
      index <= daySlots.length - periodsCount;
      index++
    ) {
      const windowSlots = daySlots.slice(
        index,
        index + periodsCount
      );

      const isContinuous = windowSlots.every(
        (slot, slotIndex) =>
          slot.periodNumber ===
          windowSlots[0].periodNumber + slotIndex
      );

      if (!isContinuous) continue;

      windows.push({
        weekday,
        dayName: windowSlots[0].dayName,
        periodStart: windowSlots[0].periodNumber,
        periodEnd:
          windowSlots[windowSlots.length - 1].periodNumber,
        slots: windowSlots
      });
    }
  }

  return windows;
}


function isAutoPlanningClassAvailable(
  state,
  classId,
  weekday,
  periodStart,
  periodEnd
) {
  for (
    let period = periodStart;
    period <= periodEnd;
    period++
  ) {
    const key = `${classId}:${weekday}:${period}`;

    if (state.classOccupancy.has(key)) {
      return false;
    }
  }

  return true;
}


function isAutoPlanningTeacherAvailable(
  state,
  teacherId,
  weekday,
  periodStart,
  periodEnd
) {
  for (
    let period = periodStart;
    period <= periodEnd;
    period++
  ) {
    const key = `${teacherId}:${weekday}:${period}`;

    if (state.teacherOccupancy.has(key)) {
      return false;
    }
  }

  return true;
}


function isAutoPlanningSubjectAlreadyScheduled(
  state,
  classId,
  subjectId,
  weekday
) {
  const key = `${classId}:${subjectId}:${weekday}`;

  return state.subjectDays.has(key);
}


function reserveAutoPlanningBlock(
  state,
  block,
  timeWindow,
  teacherIds = []
) {
  const {
    weekday,
    periodStart,
    periodEnd
  } = timeWindow;

  const classIds =
    block.type === "track"
      ? block.participatingClassIds
      : [block.classId];

  const subjectIds =
    block.type === "track"
      ? block.parallelGroups.map(
          group => group.subjectId
        )
      : [block.subjectId];


  const uniqueTeacherIds = [
    ...new Set(teacherIds)
  ];

  for (const teacherId of uniqueTeacherIds) {
    if (
      !hasPlanningTeacherCapacity(
        teacherId,
        block.periodsCount
      )
    ) {
      return {
        success: false,
        reason: "Die Wochenstundenkapazität einer Lehrkraft ist ausgeschöpft."
      };
    }
  }

   
  if (
    periodEnd - periodStart + 1 !==
    Number(block.periodsCount)
  ) {
    return {
      success: false,
      reason: "Blockgröße stimmt nicht mit dem Zeitfenster überein."
    };
  }

  for (const classId of classIds) {
    if (
      !isAutoPlanningClassAvailable(
        state,
        classId,
        weekday,
        periodStart,
        periodEnd
      )
    ) {
      return {
        success: false,
        reason: "Eine Klasse ist bereits belegt."
      };
    }
  }

  for (const teacherId of uniqueTeacherIds) {
    if (
      !isAutoPlanningTeacherAvailable(
        state,
        teacherId,
        weekday,
        periodStart,
        periodEnd
      )
    ) {
      return {
        success: false,
        reason: "Eine Lehrkraft ist bereits belegt."
      };
    }
  }

  for (const classId of classIds) {
    for (const subjectId of subjectIds) {
      if (
        isAutoPlanningSubjectAlreadyScheduled(
          state,
          classId,
          subjectId,
          weekday
        )
      ) {
        return {
          success: false,
          reason: "Dieses Fach ist an diesem Tag bereits eingeplant."
        };
      }
    }
  }

  for (const classId of classIds) {
    for (
      let period = periodStart;
      period <= periodEnd;
      period++
    ) {
      state.classOccupancy.set(
        `${classId}:${weekday}:${period}`,
        true
      );
    }
  }

  for (const teacherId of uniqueTeacherIds) {
    for (
      let period = periodStart;
      period <= periodEnd;
      period++
    ) {
      state.teacherOccupancy.set(
        `${teacherId}:${weekday}:${period}`,
        true
      );
    }
  }

  for (const classId of classIds) {
    for (const subjectId of subjectIds) {
      state.subjectDays.set(
        `${classId}:${subjectId}:${weekday}`,
        true
      );
    }
  }

  for (const teacherId of uniqueTeacherIds) {
    if (
      !recordPlanningTeacherAssignment(
        teacherId,
        block.periodsCount
      )
    ) {
      throw new Error(
        "Lehrkraft konnte nicht im Wochenstundenkonto reserviert werden."
      );
    }
  }

   
   
  const placement = {
    block,
    weekday,
    periodStart,
    periodEnd,
    teacherIds: [...teacherIds]
  };

  state.placements.push(placement);

  return {
    success: true,
    placement
  };
}


function findAutoPlanningRegularBlockCandidates(
  data,
  state,
  block
) {
  if (block.type !== "regular") {
    return [];
  }

  const timeWindows =
    getAutoPlanningBlockTimeWindows(
      state,
      block.periodsCount
    );

  const candidates = [];

  for (const timeWindow of timeWindows) {
    const {
      weekday,
      periodStart,
      periodEnd
    } = timeWindow;

    if (
      !isAutoPlanningClassAvailable(
        state,
        block.classId,
        weekday,
        periodStart,
        periodEnd
      )
    ) {
      continue;
    }

    if (
      isAutoPlanningSubjectAlreadyScheduled(
        state,
        block.classId,
        block.subjectId,
        weekday
      )
    ) {
      continue;
    }

    let teacherCandidates = [];

    if (block.isClassTeacherLesson) {
      teacherCandidates =
        getAutoPlanningClassTeacherCandidates(
          data,
          block.classId,
          block.periodsCount
        );
    } else {
      teacherCandidates =
        getAutoPlanningQualifiedTeachers(
          data,
          block.subjectId,
          block.periodsCount
        );
    }

    const eligibleTeachers = [];

    for (const teacher of teacherCandidates) {
      if (
        !isAutoPlanningTeacherAvailable(
          state,
          teacher.id,
          weekday,
          periodStart,
          periodEnd
        )
      ) {
        continue;
      }

      const evaluation =
        evaluateAutoPlanningCandidate(
          data,
          block,
          weekday,
          periodStart,
          periodEnd,
          teacher.id
        );

      if (evaluation.allowed) {
        eligibleTeachers.push({
          teacher,
          evaluation
        });
      }
    }

    if (eligibleTeachers.length === 0) {
      continue;
    }

    
    if (!block.isClassTeacherLesson) {
      eligibleTeachers.sort((a, b) => {
        const scoreDifference =
          b.evaluation.score - a.evaluation.score;

        if (scoreDifference !== 0) {
          return scoreDifference;
        }

        return (
          a.teacher.workloadRatio -
          b.teacher.workloadRatio
        );
      });
    }

    const selectedTeachers =
      block.isClassTeacherLesson
        ? eligibleTeachers
        : eligibleTeachers.slice(0, 1);

    const teacherIds = selectedTeachers.map(
      item => item.teacher.id
    );

    const score = selectedTeachers.reduce(
      (sum, item) =>
        sum + item.evaluation.score,
      0
    );

    const deviations =
      selectedTeachers.flatMap(
        item => item.evaluation.deviations
      );

     

    candidates.push({
      block,
      timeWindow,
      teacherIds,
      score,
      deviations
    });
  }

  return candidates.sort(
    (a, b) => b.score - a.score
  );
}


function findAutoPlanningTrackBlockCandidates(
  data,
  state,
  block
) {
  if (block.type !== "track") {
    return [];
  }

  const timeWindows =
    getAutoPlanningBlockTimeWindows(
      state,
      block.periodsCount
    );

  const candidates = [];

  for (const timeWindow of timeWindows) {
    const {
      weekday,
      periodStart,
      periodEnd
    } = timeWindow;

    // Alle beteiligten Klassen müssen gleichzeitig frei sein
    const classesAvailable =
      block.participatingClassIds.every(classId =>
        isAutoPlanningClassAvailable(
          state,
          classId,
          weekday,
          periodStart,
          periodEnd
        )
      );

    if (!classesAvailable) continue;

    // Kein Fach darf an diesem Tag bereits stattfinden
    const subjectsAvailable =
      block.participatingClassIds.every(classId =>
        block.parallelGroups.every(group =>
          !isAutoPlanningSubjectAlreadyScheduled(
            state,
            classId,
            group.subjectId,
            weekday
          )
        )
      );

    if (!subjectsAvailable) continue;

    const selectedTeacherIds = new Set();
    const assignments = [];
    let totalScore = 0;
    let valid = true;

    // Für jeden parallelen Kurs eine eigene Lehrkraft finden
    for (const group of block.parallelGroups) {
      for (
        let courseNumber = 1;
        courseNumber <= group.courseCount;
        courseNumber++
      ) {
        const teacherCandidates =
          getAutoPlanningQualifiedTeachers(
            data,
            group.subjectId,
            block.periodsCount
          );

        const eligibleTeachers = [];

        for (const teacher of teacherCandidates) {
          if (selectedTeacherIds.has(teacher.id)) {
            continue;
          }

          if (
            !isAutoPlanningTeacherAvailable(
              state,
              teacher.id,
              weekday,
              periodStart,
              periodEnd
            )
          ) {
            continue;
          }

          const evaluation =
            evaluateAutoPlanningCandidate(
              data,
              block,
              weekday,
              periodStart,
              periodEnd,
              teacher.id,
              null,
              group.subjectId
            );

          if (evaluation.allowed) {
            eligibleTeachers.push({
              teacher,
              evaluation
            });
          }
        }

        eligibleTeachers.sort((a, b) => {
          const scoreDifference =
            b.evaluation.score - a.evaluation.score;

          if (scoreDifference !== 0) {
            return scoreDifference;
          }

          return (
            a.teacher.workloadRatio -
            b.teacher.workloadRatio
          );
        });

        if (eligibleTeachers.length === 0) {
          valid = false;
          break;
        }

        const selected = eligibleTeachers[0];

        selectedTeacherIds.add(selected.teacher.id);

        assignments.push({
          subjectId: group.subjectId,
          subjectName: group.subjectName,
          courseNumber,
          teacherId: selected.teacher.id
        });

        totalScore += selected.evaluation.score;
      }

      if (!valid) break;
    }

    if (!valid) continue;

    candidates.push({
      block,
      timeWindow,
      assignments,
      teacherIds: [...selectedTeacherIds],
      score: totalScore
    });
  }

  return candidates.sort(
    (a, b) => b.score - a.score
  );
}



function validateAutoPlanningPlacements(state, teachers) {
  const conflicts = [];

  const classSlots = new Map();
  const teacherSlots = new Map();
  const subjectDays = new Map();
   const teacherWeeklyHours = new Map();

  for (const placement of state.placements) {
    const block = placement.block;

    const classIds =
      block.type === "track"
        ? block.participatingClassIds
        : [block.classId];

    const subjectIds =
      block.type === "track"
        ? block.parallelGroups.map(
            group => group.subjectId
          )
        : [block.subjectId];

    const teacherIds = [
      ...new Set(placement.teacherIds || [])
    ];

    // Blockgröße prüfen
    if (
      placement.periodEnd -
        placement.periodStart + 1 !==
      Number(block.periodsCount)
    ) {
      conflicts.push({
        type: "block_size",
        message:
          "Blockgröße stimmt nicht mit der Platzierung überein.",
        block
      });
    }

    // Klassenbelegung prüfen
    for (const classId of classIds) {
      for (
        let period = placement.periodStart;
        period <= placement.periodEnd;
        period++
      ) {
        const key =
          `${classId}:${placement.weekday}:${period}`;

        if (classSlots.has(key)) {
          conflicts.push({
            type: "class_overlap",
            message: "Klasse ist doppelt belegt.",
            classId,
            weekday: placement.weekday,
            period
          });
        } else {
          classSlots.set(key, block);
        }
      }

      // Fach darf nur einmal täglich vorkommen
      for (const subjectId of subjectIds) {
        const key =
          `${classId}:${subjectId}:${placement.weekday}`;

        if (subjectDays.has(key)) {
          conflicts.push({
            type: "subject_repeat",
            message:
              "Fach ist mehrfach am selben Tag eingeplant.",
            classId,
            subjectId,
            weekday: placement.weekday
          });
        } else {
          subjectDays.set(key, block);
        }
      }
    }

    // Lehrkraftbelegung prüfen
     // Wöchentliche Lehrkraftstunden unabhängig summieren
for (const teacherId of teacherIds) {
  const currentHours =
    teacherWeeklyHours.get(teacherId) || 0;

  teacherWeeklyHours.set(
    teacherId,
    currentHours + Number(block.periodsCount)
  );
}
     
    for (const teacherId of teacherIds) {
      for (
        let period = placement.periodStart;
        period <= placement.periodEnd;
        period++
      ) {
        const key =
          `${teacherId}:${placement.weekday}:${period}`;

        if (teacherSlots.has(key)) {
          conflicts.push({
            type: "teacher_overlap",
            message:
              "Lehrkraft ist doppelt belegt.",
            teacherId,
            weekday: placement.weekday,
            period
          });
        } else {
          teacherSlots.set(key, block);
        }
      }
    }
  }

   // Wochenstunden gegen die zulässigen Lehrkraftstunden prüfen
for (const [teacherId, assignedHours] of teacherWeeklyHours) {
  const teacher = teachers.find(
    item => item.id === teacherId
  );

  if (!teacher) {
    conflicts.push({
      type: "teacher_missing",
      message: "Lehrkraft wurde nicht gefunden.",
      teacherId
    });

    continue;
  }

  const maxHours =
    Number(teacher.weekly_required_hours || 0);

  if (assignedHours > maxHours) {
    conflicts.push({
      type: "teacher_weekly_capacity",
      message: "Wöchentliche Höchststundenzahl überschritten.",
      teacherId,
      assignedHours,
      maxHours
    });
  }
}
   
  return {
    valid: conflicts.length === 0,
    conflictCount: conflicts.length,
    conflicts
  };
}



function placeAutoPlanningRegularBlocks(data, blocks) {
  // Wochenstundenkonto für diesen Planungslauf zurücksetzen
  resetPlanningTeacherWorkload();

  const state =
    createAutoPlanningPlacementState(data);

  const regularBlocks = blocks.filter(
    block => block.type === "regular"
  );

  // Zuerst die Blöcke mit den wenigsten Möglichkeiten planen
  const orderedBlocks = regularBlocks
    .map(block => ({
      block,
      initialCandidateCount:
        findAutoPlanningRegularBlockCandidates(
          data,
          state,
          block
        ).length
    }))
    .sort((a, b) => {
      if (
        a.initialCandidateCount !==
        b.initialCandidateCount
      ) {
        return (
          a.initialCandidateCount -
          b.initialCandidateCount
        );
      }

      return (
        b.block.periodsCount -
        a.block.periodsCount
      );
    });

  for (const item of orderedBlocks) {
    const block = item.block;

    // Kandidaten nach jeder vorherigen Platzierung neu berechnen
    const candidates =
      findAutoPlanningRegularBlockCandidates(
        data,
        state,
        block
      );

    if (candidates.length === 0) {
      state.unplaced.push({
        block,
        reason:
          "Kein zulässiger Zeitraum mit verfügbarer Lehrkraft gefunden."
      });

      continue;
    }

    let placed = false;
    let lastReason = null;

    // Beste Bewertung zuerst ausprobieren
    for (const candidate of candidates) {
      const reservation =
        reserveAutoPlanningBlock(
          state,
          block,
          candidate.timeWindow,
          candidate.teacherIds
        );

      if (reservation.success) {
        reservation.placement.score =
          candidate.score;

        reservation.placement.deviations =
          candidate.deviations;

        placed = true;
        break;
      }

      lastReason = reservation.reason;
    }

    if (!placed) {
      state.unplaced.push({
        block,
        reason:
          lastReason ||
          "Der Block konnte nicht reserviert werden."
      });
    }
  }

  return {
    ...state,
    totalRegularBlocks: regularBlocks.length,
    placedRegularBlocks: state.placements.length,
    unplacedRegularBlocks: state.unplaced.length,
    isComplete: state.unplaced.length === 0
  };
}

function placeAutoPlanningTrackBlocks(
  data,
  blocks,
  placementState
) {
  const trackBlocks = blocks.filter(
    block => block.type === "track"
  );

  const orderedBlocks = trackBlocks
    .map(block => ({
      block,
      candidateCount:
        findAutoPlanningTrackBlockCandidates(
          data,
          placementState,
          block
        ).length
    }))
    .sort((a, b) => {
      if (a.candidateCount !== b.candidateCount) {
        return a.candidateCount - b.candidateCount;
      }

      return b.block.periodsCount - a.block.periodsCount;
    });

  const unplacedTracks = [];

  for (const item of orderedBlocks) {
    const block = item.block;

    const candidates =
      findAutoPlanningTrackBlockCandidates(
        data,
        placementState,
        block
      );

    let placed = false;
    let lastReason = null;

    for (const candidate of candidates) {
      const reservation =
        reserveAutoPlanningBlock(
          placementState,
          block,
          candidate.timeWindow,
          candidate.teacherIds
        );

      if (reservation.success) {
        reservation.placement.score =
          candidate.score;

        reservation.placement.assignments =
          candidate.assignments;

        placed = true;
        break;
      }

      lastReason = reservation.reason;
    }

    if (!placed) {
      unplacedTracks.push({
        block,
        reason:
          lastReason ||
          "Kein zulässiger gemeinsamer Zeitraum mit ausreichend qualifizierten Lehrkräften gefunden."
      });
    }
  }

  return {
    ...placementState,
    totalTrackBlocks: trackBlocks.length,
    placedTrackBlocks:
      trackBlocks.length - unplacedTracks.length,
    unplacedTrackBlocks: unplacedTracks.length,
    unplacedTracks
  };
}



// Für einen Unterrichtsblock zutreffende Zeitregeln ermitteln

function getApplicableAutoPlanningTimeRules(
  data,
  block,
  weekday,
  periodStart,
  periodEnd,
  teacherId = null,
  roomId = null
) {
  const classIds =
    block.type === "track"
      ? block.participatingClassIds || []
      : [block.classId];

  const subjectIds =
    block.type === "track"
      ? (block.parallelGroups || []).map(
          group => group.subjectId
        )
      : [block.subjectId];

  return data.timeRules.filter(rule => {
    const overlaps =
      Number(rule.period_from) <= periodEnd &&
      Number(rule.period_to) >= periodStart;

    if (
      Number(rule.weekday) !== Number(weekday) ||
      !overlaps
    ) {
      return false;
    }

    if (
      rule.teacher_id &&
      rule.teacher_id !== teacherId
    ) {
      return false;
    }

    if (
      rule.room_id &&
      rule.room_id !== roomId
    ) {
      return false;
    }

    if (
      rule.class_id &&
      !classIds.includes(rule.class_id)
    ) {
      return false;
    }

    if (
      rule.subject_id &&
      !subjectIds.includes(rule.subject_id)
    ) {
      return false;
    }

    return true;
  });
}


function isAutoPlanningPlacementBlocked(
  data,
  block,
  weekday,
  periodStart,
  periodEnd,
  teacherId = null,
  roomId = null
) {
  const rules = getApplicableAutoPlanningTimeRules(
    data,
    block,
    weekday,
    periodStart,
    periodEnd,
    teacherId,
    roomId
  );

  return rules.some(
    rule => rule.rule_type === "blocked"
  );
}


function violatesAutoPlanningMustRules(
  data,
  block,
  weekday,
  periodStart,
  periodEnd,
  teacherId = null,
  roomId = null
) {
  const classIds =
    block.type === "track"
      ? block.participatingClassIds || []
      : [block.classId];

  const subjectIds =
    block.type === "track"
      ? (block.parallelGroups || []).map(
          group => group.subjectId
        )
      : [block.subjectId];

  const mustRules = data.timeRules.filter(rule => {
    if (rule.rule_type !== "must") {
      return false;
    }

    if (
      rule.teacher_id &&
      rule.teacher_id !== teacherId
    ) {
      return false;
    }

    if (
      rule.room_id &&
      rule.room_id !== roomId
    ) {
      return false;
    }

    if (
      rule.class_id &&
      !classIds.includes(rule.class_id)
    ) {
      return false;
    }

    if (
      rule.subject_id &&
      !subjectIds.includes(rule.subject_id)
    ) {
      return false;
    }

    return true;
  });

  return mustRules.some(rule =>
    Number(rule.weekday) !== Number(weekday) ||
    Number(periodStart) < Number(rule.period_from) ||
    Number(periodEnd) > Number(rule.period_to)
  );
}


function checkAutoPlanningPlacement(
  data,
  block,
  weekday,
  periodStart,
  periodEnd,
  teacherId = null,
  roomId = null
) {
  const blocked = isAutoPlanningPlacementBlocked(
    data,
    block,
    weekday,
    periodStart,
    periodEnd,
    teacherId,
    roomId
  );

  const violatesMust = violatesAutoPlanningMustRules(
    data,
    block,
    weekday,
    periodStart,
    periodEnd,
    teacherId,
    roomId
  );

  return {
    allowed: !blocked && !violatesMust,
    blocked,
    violatesMust,
    reason: blocked
      ? "Für diesen Zeitraum besteht eine Sperre."
      : violatesMust
        ? "Eine feste Zeitvorgabe wird nicht eingehalten."
        : null
  };
}


function evaluateAutoPlanningPreferences(
  data,
  block,
  weekday,
  periodStart,
  periodEnd,
  teacherId = null,
  roomId = null
) {
  const classIds =
    block.type === "track"
      ? block.participatingClassIds || []
      : [block.classId];

  const subjectIds =
    block.type === "track"
      ? (block.parallelGroups || []).map(
          group => group.subjectId
        )
      : [block.subjectId];

  const preferences = data.timeRules.filter(rule => {
    if (
      rule.rule_type !== "prefer" &&
      rule.rule_type !== "prefer_free"
    ) {
      return false;
    }

    if (
      rule.teacher_id &&
      rule.teacher_id !== teacherId
    ) {
      return false;
    }

    if (
      rule.room_id &&
      rule.room_id !== roomId
    ) {
      return false;
    }

    if (
      rule.class_id &&
      !classIds.includes(rule.class_id)
    ) {
      return false;
    }

    if (
      rule.subject_id &&
      !subjectIds.includes(rule.subject_id)
    ) {
      return false;
    }

    return true;
  });

  let score = 0;
  const deviations = [];
  const satisfied = [];

  for (const rule of preferences) {
    const priority = Number(rule.priority || 1);

const priorityWeight =
  Math.pow(preferences.length + 1, priority - 1);
     
    const sameDay =
      Number(rule.weekday) === Number(weekday);

    const overlaps =
      Number(periodStart) <= Number(rule.period_to) &&
      Number(periodEnd) >= Number(rule.period_from);

    if (rule.rule_type === "prefer") {
      if (
        sameDay &&
        Number(periodStart) >= Number(rule.period_from) &&
        Number(periodEnd) <= Number(rule.period_to)
      ) {
        score += priorityWeight;
        satisfied.push(rule);
      } else {
        score -= priorityWeight;
        deviations.push(rule);
      }
    }

    if (rule.rule_type === "prefer_free") {
      if (sameDay && overlaps) {
        score -= priorityWeight;
        deviations.push(rule);
      } else {
        score += priorityWeight;
        satisfied.push(rule);
      }
    }
  }

  return {
    score,
    satisfied,
    deviations
  };
}




function evaluateAutoPlanningCandidate(
  data,
  block,
  weekday,
  periodStart,
  periodEnd,
  teacherId = null,
  roomId = null,
  subjectId = null
) {
  const hardCheck = checkAutoPlanningPlacement(
    data,
    block,
    weekday,
    periodStart,
    periodEnd,
    teacherId,
    roomId
  );

  if (!hardCheck.allowed) {
    return {
      allowed: false,
      score: -Infinity,
      reason: hardCheck.reason,
      satisfied: [],
      deviations: []
    };
  }

  
if (teacherId) {
  if (block.isClassTeacherLesson) {
    const isAssignedClassTeacher =
      data.classTeachers.some(
        item =>
          item.class_id === block.classId &&
          item.teacher_id === teacherId
      );

    const hasCapacity =
      hasPlanningTeacherCapacity(
        teacherId,
        block.periodsCount
      );

    if (!isAssignedClassTeacher || !hasCapacity) {
      return {
        allowed: false,
        score: -Infinity,
        reason: !isAssignedClassTeacher
          ? "Lehrkraft ist keine Klassenlehrkraft dieser Klasse."
          : "Wochenstundenkapazität ausgeschöpft.",
        satisfied: [],
        deviations: []
      };
    }
  } else {
    const checkedSubjectId =
      subjectId ||
      (block.type === "regular"
        ? block.subjectId
        : null);

    if (checkedSubjectId) {
      const teacherCheck =
        checkAutoPlanningTeacherCandidate(
          data,
          checkedSubjectId,
          teacherId,
          block.periodsCount
        );

      if (!teacherCheck.eligible) {
        return {
          allowed: false,
          score: -Infinity,
          reason: teacherCheck.reason,
          satisfied: [],
          deviations: []
        };
      }
    }
  }
}


  const preferenceCheck =
    evaluateAutoPlanningPreferences(
      data,
      block,
      weekday,
      periodStart,
      periodEnd,
      teacherId,
      roomId
    );

  return {
    allowed: true,
    score: preferenceCheck.score,
    reason: null,
    satisfied: preferenceCheck.satisfied,
    deviations: []
      .concat(preferenceCheck.deviations)
  };
}


function getAutoPlanningClassTeacherCandidates(
  data,
  classId,
  periodsCount = 1
) {
  const teacherIds = [
    ...new Set(
      data.classTeachers
        .filter(item => item.class_id === classId)
        .map(item => item.teacher_id)
    )
  ];

  return teacherIds
    .map(teacherId => {
      const teacher = data.teachers.find(
        item => item.id === teacherId
      );

      if (
        !teacher ||
        !hasPlanningTeacherCapacity(
          teacherId,
          periodsCount
        )
      ) {
        return null;
      }

      const requiredHours =
        Number(teacher.weekly_required_hours || 0);

      const assignedPeriods =
        Number(
          window.suvPlanningTeacherData
            .assignedPeriods[teacherId] || 0
        );

      return {
        ...teacher,
        assignedPeriods,
        remainingHours:
          requiredHours - assignedPeriods,
        workloadRatio:
          assignedPeriods / requiredHours
      };
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        a.workloadRatio - b.workloadRatio
    );
}



function assignAutoPlanningClassTeachers(
  data,
  classId,
  periodsCount = 1
) {
  const candidates =
    getAutoPlanningClassTeacherCandidates(
      data,
      classId,
      periodsCount
    );

  if (candidates.length === 0) {
    return {
      success: false,
      teacherIds: [],
      reason: "Keine verfügbare Klassenlehrkraft"
    };
  }

  const assignedTeacherIds = [];

  for (const teacher of candidates) {
    if (
      hasPlanningTeacherCapacity(
        teacher.id,
        periodsCount
      )
    ) {
      if (
        recordPlanningTeacherAssignment(
          teacher.id,
          periodsCount
        )
      ) {
        assignedTeacherIds.push(teacher.id);
      }
    }
  }

  return {
    success: assignedTeacherIds.length > 0,
    teacherIds: assignedTeacherIds,
    reason:
      assignedTeacherIds.length > 0
        ? null
        : "Wochenstundenkapazität ausgeschöpft"
  };
}



function checkAutoPlanningTeacherCandidate(
  data,
  subjectId,
  teacherId,
  periodsCount = 1
) {
  const teacher = data.teachers.find(
    item => item.id === teacherId
  );

  if (!teacher) {
    return {
      eligible: false,
      qualified: false,
      hasCapacity: false,
      reason: "Lehrkraft wurde nicht gefunden."
    };
  }

  const qualified = data.teacherSubjects.some(
    assignment =>
      assignment.teacher_id === teacherId &&
      assignment.subject_id === subjectId
  );

  if (!qualified) {
    return {
      eligible: false,
      qualified: false,
      hasCapacity: false,
      reason: "Keine Lehrbefähigung für dieses Fach."
    };
  }

  const hasCapacity =
    hasPlanningTeacherCapacity(
      teacherId,
      periodsCount
    );

  if (!hasCapacity) {
    return {
      eligible: false,
      qualified: true,
      hasCapacity: false,
      reason: "Wochenstundenkapazität ausgeschöpft."
    };
  }

  return {
    eligible: true,
    qualified: true,
    hasCapacity: true,
    reason: null
  };
}



function getAutoPlanningQualifiedTeachers(
  data,
  subjectId,
  periodsCount = 1
) {
  const qualifiedTeachers = data.teacherSubjects
    .filter(
      assignment =>
        assignment.subject_id === subjectId
    )
    .map(assignment => assignment.teacher_id);

  const uniqueTeacherIds = [
    ...new Set(qualifiedTeachers)
  ];

  return uniqueTeacherIds
    .map(teacherId => {
      const check =
        checkAutoPlanningTeacherCandidate(
          data,
          subjectId,
          teacherId,
          periodsCount
        );

      if (!check.eligible) {
        return null;
      }

      const teacher = data.teachers.find(
        item => item.id === teacherId
      );

      if (!teacher) return null;

      const requiredHours =
        Number(teacher.weekly_required_hours || 0);

      const assignedPeriods =
        Number(
          window.suvPlanningTeacherData
            .assignedPeriods[teacherId] || 0
        );

      return {
        ...teacher,
        assignedPeriods,
        remainingHours:
          requiredHours - assignedPeriods,
        workloadRatio:
          assignedPeriods / requiredHours
      };
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        a.workloadRatio - b.workloadRatio
    );
}


function reserveAutoPlanningTeacher(
  data,
  subjectId,
  teacherId,
  periodsCount = 1
) {
  const check =
    checkAutoPlanningTeacherCandidate(
      data,
      subjectId,
      teacherId,
      periodsCount
    );

  if (!check.eligible) {
    return {
      success: false,
      reason: check.reason
    };
  }

  const recorded =
    recordPlanningTeacherAssignment(
      teacherId,
      periodsCount
    );

  if (!recorded) {
    return {
      success: false,
      reason:
        "Die Wochenstundenkapazität reicht nicht aus."
    };
  }

  const teacher = data.teachers.find(
    item => item.id === teacherId
  );

  const assignedPeriods =
    Number(
      window.suvPlanningTeacherData
        .assignedPeriods[teacherId] || 0
    );

  const requiredHours =
    Number(teacher.weekly_required_hours || 0);

  return {
    success: true,
    teacher,
    assignedPeriods,
    remainingHours:
      requiredHours - assignedPeriods
  };
}


function findAutoPlanningHardRuleConflicts(data) {
  const hardRules = (data.timeRules || []).filter(
    rule =>
      rule.rule_type === "blocked" ||
      rule.rule_type === "must"
  );

  const conflicts = [];
  const scopes = [
    "teacher_id",
    "class_id",
    "room_id",
    "subject_id"
  ];

  for (let i = 0; i < hardRules.length; i++) {
    for (let j = i + 1; j < hardRules.length; j++) {
      const first = hardRules[i];
      const second = hardRules[j];

      if (first.rule_type === second.rule_type) {
        continue;
      }

      if (
        Number(first.weekday) !==
        Number(second.weekday)
      ) {
        continue;
      }

      const overlaps =
        Number(first.period_from) <=
          Number(second.period_to) &&
        Number(second.period_from) <=
          Number(first.period_to);

      if (!overlaps) {
        continue;
      }

      const sameScope = scopes.some(
        scope =>
          first[scope] &&
          first[scope] === second[scope]
      );

      if (!sameScope) {
        continue;
      }

      conflicts.push({
        firstRule: first,
        secondRule: second,
        weekday: first.weekday,
        periodFrom: Math.max(
          Number(first.period_from),
          Number(second.period_from)
        ),
        periodTo: Math.min(
          Number(first.period_to),
          Number(second.period_to)
        )
      });
    }
  }

  return conflicts;
}


// Testfunktion für die Planungsengine

document
  .getElementById("autoPlanningEngineTestButton")
  .addEventListener("click", async () => {
    const button = document.getElementById(
      "autoPlanningEngineTestButton"
    );

    const result = document.getElementById(
      "autoPlanningEngineTestResult"
    );

    const schoolYearId =
      document.getElementById(
        "autoPlanningSchoolYear"
      ).value;

    const gradeLevelId =
      document.getElementById(
        "autoPlanningGrade"
      ).value;

    if (!schoolYearId || !gradeLevelId) {
      result.textContent =
        "Bitte zuerst ein Schuljahr und einen Jahrgang auswählen.";
      return;
    }

    button.disabled = true;
    button.textContent = "Planungsdaten werden geladen ...";
    result.textContent = "";

    try {
            const data = await loadAutoPlanningEngineData(
        schoolYearId,
        gradeLevelId
      );

      const blocks = buildAutoPlanningBlocks(data);

const hardRuleConflicts =
  findAutoPlanningHardRuleConflicts(data);
       
      const regularBlockCount = blocks.filter(
        item => item.type === "regular"
      ).length;

      const trackBlockCount = blocks.filter(
        item => item.type === "track"
      ).length;

      const totalBlockPeriods = blocks.reduce(
        (sum, item) =>
          sum + Number(item.periodsCount || 0),
        0
      );

      const invalidBlocks = blocks.filter(
        item =>
          !item.periodsCount ||
          item.periodsCount < 1 ||
          !Number.isInteger(Number(item.periodsCount))
      ).length;

      const totalTrackCourses = blocks
        .filter(item => item.type === "track")
        .reduce(
          (sum, block) =>
            sum +
            block.parallelGroups.reduce(
              (groupSum, group) =>
                groupSum + group.courses.length,
              0
            ),
          0
        );

      const invalidTrackGroups = blocks
        .filter(item => item.type === "track")
        .reduce(
          (sum, block) =>
            sum +
            block.parallelGroups.filter(
              group =>
                group.courseCount < 1 ||
                !Number.isInteger(group.courseCount) ||
                group.courses.length !== group.courseCount
            ).length,
          0
        );



const regularBlocksWithoutTeachers = blocks
  .filter(item => item.type === "regular")
  .filter(item => {
    if (item.subjectName === "Klassenlehrerstunde") {
      return getAutoPlanningClassTeacherCandidates(
        data,
        item.classId,
        item.periodsCount
      ).length === 0;
    }

    return getAutoPlanningQualifiedTeachers(
      data,
      item.subjectId,
      item.periodsCount
    ).length === 0;
  }).length;



const trackGroupsWithoutEnoughTeachers = blocks
  .filter(item => item.type === "track")
  .reduce(
    (sum, block) =>
      sum +
      block.parallelGroups.filter(group => {
        const candidates =
          getAutoPlanningQualifiedTeachers(
            data,
            group.subjectId,
            block.periodsCount
          );

        return candidates.length < group.courseCount;
      }).length,
    0
  );


const regularTeacherProblems = blocks
  .filter(item => item.type === "regular")
  .map(block => {
    const isClassTeacherLesson =
      block.subjectName === "Klassenlehrerstunde";

    if (isClassTeacherLesson) {
      const assignedCount = data.classTeachers.filter(
        item => item.class_id === block.classId
      ).length;

      const availableCount =
        getAutoPlanningClassTeacherCandidates(
          data,
          block.classId,
          block.periodsCount
        ).length;

      if (availableCount > 0) return null;

      return {
        text:
          block.className +
          " – Klassenlehrerstunde (" +
          block.periodsCount +
          " Std.)",
        reason:
          assignedCount === 0
            ? "Keine Klassenlehrkraft zugeordnet"
            : "Wochenstundenkapazität der Klassenlehrkräfte ausgeschöpft"
      };
    }

    const qualifiedIds = new Set(
      data.teacherSubjects
        .filter(item =>
          item.subject_id === block.subjectId
        )
        .map(item => item.teacher_id)
    );

    const qualifiedCount = data.teachers.filter(
      teacher => qualifiedIds.has(teacher.id)
    ).length;

    const availableCount =
      getAutoPlanningQualifiedTeachers(
        data,
        block.subjectId,
        block.periodsCount
      ).length;

    if (availableCount > 0) return null;

    return {
      text:
        block.className +
        " – " +
        block.subjectName +
        " (" +
        block.periodsCount +
        " Std.)",
      reason:
        qualifiedCount === 0
          ? "Keine Fachzuordnung"
          : "Wochenstundenkapazität ausgeschöpft"
    };
  })
  .filter(Boolean);


const trackTeacherProblems = blocks
  .filter(item => item.type === "track")
  .flatMap(block =>
    block.parallelGroups
      .filter(group =>
        getAutoPlanningQualifiedTeachers(
          data,
          group.subjectId,
          block.periodsCount
        ).length < group.courseCount
      )
      .map(group => ({
        text:
          block.offeringName +
          " – " +
          group.subjectName +
          " (benötigt: " +
          group.courseCount +
          ")",
        reason:
          data.teachers.some(teacher =>
            data.teacherSubjects.some(
              assignment =>
                assignment.teacher_id === teacher.id &&
                assignment.subject_id === group.subjectId
            )
          )
            ? "Zu wenige verfügbare Lehrkräfte"
            : "Keine Fachzuordnung"
      }))
  );


const placementResult =
  placeAutoPlanningRegularBlocks(data, blocks);

const trackPlacementResult =
  placeAutoPlanningTrackBlocks(
    data,
    blocks,
    placementResult
  );

// Räume für reguläre Unterrichtsblöcke zuweisen
const roomAssignmentResult =
  assignAutoPlanningRooms(
    data,
    trackPlacementResult
  );

// Räume für einzelne Schienenkurse zuweisen
const trackRoomAssignmentResult =
  assignAutoPlanningTrackRooms(
    data,
    trackPlacementResult
  );

       
       
// Raumzuweisungen unabhängig überprüfen
const roomValidationResult =
  validateAutoPlanningRooms(
    data,
    trackPlacementResult
  );

const trackRoomValidationResult =
  validateAutoPlanningTrackRooms(
    data,
    trackPlacementResult
  );
       

       
const validationResult =
  validateAutoPlanningPlacements(
    trackPlacementResult,
    data.teachers
  );

       
       
      result.innerHTML = "";

      const heading = document.createElement("h4");
      heading.textContent =
        "Planungsdaten erfolgreich geladen";

      const list = document.createElement("ul");

      const entries = [
        ["Unterrichtstage", data.schoolDays.length],
        ["Unterrichtszeiten", data.lessonTimes.length],
        ["Aktive Räume", data.rooms.length],
        ["Planungsregeln", data.planningRules.length],
        ["Zeitregeln", data.timeRules.length],
        ["Konflikte zwischen harten Zeitregeln", hardRuleConflicts.length],
        ["Klassen", data.classes.length],
        ["Fachbedarfe", data.demand.length],
        ["Fächer", data.subjects.length],
        ["Klassenlehrkraft-Zuordnungen", data.classTeachers.length],
        ["Lehrkräfte", data.teachers.length],
        ["Fachqualifikationen", data.teacherSubjects.length],
        ["Reguläre Unterrichtsblöcke", regularBlockCount],
        ["Gemeinsame Schienenblöcke", trackBlockCount],
        ["Einzelne Schienenkurse", totalTrackCourses],
        ["Reguläre Blöcke ohne geeignete Lehrkraft", regularBlocksWithoutTeachers],
        ["Schienenfachgruppen mit zu wenigen Lehrkräften", trackGroupsWithoutEnoughTeachers],
        ["Fehlerhafte Kursgruppen", invalidTrackGroups],
        ["Unterrichtsstunden in allen Blöcken", totalBlockPeriods],
        ["Fehlerhafte Blockgrößen", invalidBlocks],
        ["Reguläre Blöcke platziert", placementResult.placedRegularBlocks],
        ["Reguläre Blöcke nicht platziert", placementResult.unplacedRegularBlocks],
        ["Reguläre Planung vollständig", placementResult.isComplete ? "Ja" : "Nein"],
        ["Schienenblöcke insgesamt", trackPlacementResult.totalTrackBlocks],
        ["Schienenblöcke platziert", trackPlacementResult.placedTrackBlocks],
        ["Schienenblöcke nicht platziert", trackPlacementResult.unplacedTrackBlocks],
        ["Validierung bestanden", validationResult.valid ? "Ja" : "Nein"],
        ["Erkannte Platzierungskonflikte", validationResult.conflictCount],
        ["Raumzuweisungen erfolgreich", roomAssignmentResult.assignedCount],
        ["Raumzuweisungen fehlend", roomAssignmentResult.unassignedCount],
        ["Raumvalidierung bestanden", roomValidationResult.valid ? "Ja" : "Nein"],
        ["Raumkonflikte", roomValidationResult.conflictCount],
        ["Schienenraum-Zuweisungen erfolgreich", trackRoomAssignmentResult.assignedCount],
        ["Schienenraum-Zuweisungen fehlend", trackRoomAssignmentResult.unassignedCount],
        ["Schienenraum-Validierung bestanden", trackRoomValidationResult.valid ? "Ja" : "Nein"],
        ["Schienenraum-Konflikte", trackRoomValidationResult.conflictCount]
      ];

const problemHeading = document.createElement("h4");
problemHeading.textContent =
  "Lehrkräfteprobleme im Detail";

const problemList = document.createElement("ul");

[
  ...regularTeacherProblems,
  ...trackTeacherProblems
].forEach(problem => {
  const item = document.createElement("li");

  item.textContent =
    problem.text + " – " + problem.reason;

  problemList.appendChild(item);
});



const unplacedTrackHeading =
  document.createElement("h4");

unplacedTrackHeading.textContent =
  "Nicht eingeplante Schienenblöcke";

const unplacedTrackList =
  document.createElement("ul");

trackPlacementResult.unplacedTracks.forEach(
  ({ block, reason }) => {
    const item = document.createElement("li");

    const missingGroups =
      block.parallelGroups.filter(group => {
        const availableTeachers =
          getAutoPlanningQualifiedTeachers(
            data,
            group.subjectId,
            block.periodsCount
          ).length;

        return availableTeachers < group.courseCount;
      });

    if (missingGroups.length > 0) {
      const details = missingGroups.map(group => {
        const availableTeachers =
          getAutoPlanningQualifiedTeachers(
            data,
            group.subjectId,
            block.periodsCount
          ).length;

        return (
          group.subjectName +
          ": " +
          availableTeachers +
          " von " +
          group.courseCount +
          " benötigten Lehrkräften"
        );
      });

      item.textContent =
        block.offeringName +
        " – " +
        details.join("; ");
    } else {
      item.textContent =
        block.offeringName + " – " + reason;
    }

    unplacedTrackList.appendChild(item);
  }
);

       
       
      entries.forEach(([label, count]) => {
        const item = document.createElement("li");
        item.textContent = label + ": " + count;
        list.appendChild(item);
      });

      result.append(heading, list);

result.append(
  problemHeading,
  problemList
);

if (trackPlacementResult.unplacedTracks.length > 0) {
  result.append(
    unplacedTrackHeading,
    unplacedTrackList
  );
}
       
       
    } catch (error) {
      result.textContent =
        "Fehler beim Laden der Planungsdaten: " +
        error.message;
    } finally {
      button.disabled = false;
      button.textContent =
        "Planungsdaten laden und prüfen";
    }
  });
