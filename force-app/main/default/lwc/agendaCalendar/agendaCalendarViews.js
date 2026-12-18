// The week shares one vertical axis across all visible days and executives.
export function weekScrollMinute(events, range) {
    const opening = 7 * 60;
    let earliest = Infinity;
    if (!range) return opening;
    const first = Date.parse(`${range.start}T00:00:00Z`);
    for (let i = 0; i < 7; i++) {
        const date = new Date(first + i * 86400000).toISOString().slice(0, 10);
        if (date >= range.end) break;
        const from = `${date}T07:00:00`;
        for (const { start, end, allDay } of events) {
            if (allDay || !start || !end || start.slice(0, 10) > date || end <= from) continue;
            if (start <= from) return opening;
            const minute = Number(start.slice(11, 13)) * 60 + Number(start.slice(14, 16));
            if (Number.isFinite(minute)) earliest = Math.min(earliest, minute);
        }
    }
    return Number.isFinite(earliest) ? earliest : opening;
}

// FullCalendar uses UTC as a floating wall clock; actual persisted instants stay unchanged.
export function calendarWallTime(value, timeZone) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date(value));
    const part = type => parts.find(item => item.type === type).value;
    return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}:${part('second')}`;
}

export function projectCalendarEvents(events, view, timeZone, range) {
    return events.flatMap(event => {
        const props = event.extendedProps;
        if (!props.startsAt || !props.endsAt) return [{ ...event }];
        const start = calendarWallTime(props.startsAt, timeZone);
        const end = calendarWallTime(props.endsAt, timeZone);
        if (view === 'timeGridWeek') {
            // Visual-only banner for multi-day leave. Keep stored hours and the detail unchanged.
            if (props.activity === 'Vacaciones' && start.slice(0, 10) !== end.slice(0, 10)) {
                let exclusiveEnd = end.slice(0, 10);
                if (end.slice(11) !== '00:00:00') {
                    exclusiveEnd = new Date(Date.parse(`${exclusiveEnd}T00:00:00Z`) + 86400000)
                        .toISOString().slice(0, 10);
                }
                return [{ ...event, start: start.slice(0, 10), end: exclusiveEnd, allDay: true,
                    extendedProps: { ...props, leaveBanner: true } }];
            }
            return [{ ...event, start: props.allDay ? start.slice(0, 10) : start,
                end: props.allDay ? end.slice(0, 10) : end, allDay: props.allDay }];
        }
        // End is exclusive, including midnight. Each chip opens the same stored activity.
        const first = start.slice(0, 10);
        const final = new Date(`${end}Z`).getTime();
        let cursor = new Date(`${first}T00:00:00Z`).getTime();
        const clipStart = range ? Date.parse(`${range.start}T00:00:00Z`) : cursor;
        const clipEnd = range ? Date.parse(`${range.end}T00:00:00Z`) : cursor + 366 * 86400000;
        cursor = Math.max(cursor, clipStart);
        const segments = [];
        while (cursor < final && cursor < clipEnd) {
            const day = new Date(cursor).toISOString().slice(0, 10);
            segments.push({ ...event, id: `${event.id}:${day}`, start: day, allDay: true,
                extendedProps: { ...props, activityId: event.id } });
            cursor += 86400000;
        }
        return segments;
    });
}
