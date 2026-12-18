const DAY = 86400000;
const minute = value => Number(value.slice(11, 13)) * 60 + Number(value.slice(14, 16));
const clock = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;

export function buildSplitWeek(events, startDate, fallbackName, selectedDate) {
    const start = Date.parse(`${startDate}T00:00:00Z`);
    const dates = Array.from({ length: 7 }, (_, index) => new Date(start + index * DAY).toISOString().slice(0, 10));
    const names = [...new Set(events.map(event => event.extendedProps?.executiveName || 'Sin ejecutivo'))]
        .sort((a, b) => a.localeCompare(b, 'es'));
    if (!names.length && fallbackName) names.push(fallbackName);
    let bannerRows = 1;
    const people = names.map(name => {
        const owned = events.filter(event => (event.extendedProps?.executiveName || 'Sin ejecutivo') === name);
        const palette = owned[0] || {};
        const banners = [];
        const occupied = [];
        for (const event of owned.filter(item => item.allDay)) {
            const first = Math.max(0, dates.findIndex(date => date >= event.start.slice(0, 10)));
            const end = event.end?.slice(0, 10) || new Date(Date.parse(`${event.start.slice(0, 10)}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
            const last = dates.filter(date => date < end).length;
            if (last <= first || event.start.slice(0, 10) > dates[6]) continue;
            let row = 0;
            while (occupied[row]?.some(interval => first < interval.end && last > interval.start)) row++;
            (occupied[row] ||= []).push({ start: first, end: last });
            bannerRows = Math.max(bannerRows, row + 1);
            banners.push({ id: event.id, title: event.extendedProps?.activityTitle || event.title,
                description: `${name} · ${event.extendedProps?.activityTitle || event.title}`,
                style: `grid-column:${first + 1}/${last + 1};grid-row:${row + 1};` });
        }
        const days = dates.map(date => {
            const next = new Date(Date.parse(`${date}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
            const segments = owned.filter(event => !event.allDay && event.start < `${next}T00:00:00` && event.end > `${date}T00:00:00`)
                .map(event => {
                    const from = event.start.slice(0, 10) < date ? 0 : minute(event.start);
                    const to = event.end.slice(0, 10) > date ? 1440 : minute(event.end);
                    const title = event.extendedProps?.activityTitle || event.title;
                    return { id: event.id, title, from, to, time: `${clock(from)} – ${clock(to)}`,
                        description: `${name} · ${clock(from)} – ${clock(to)} · ${title}` };
                }).sort((a, b) => a.from - b.from || a.to - b.to);
            const groups = [];
            for (const segment of segments) {
                let group = groups[groups.length - 1];
                if (!group || segment.from >= group.to) {
                    group = { key: `${name}:${date}:${segment.id}`, from: segment.from, to: segment.to, items: [] };
                    groups.push(group);
                }
                group.to = Math.max(group.to, segment.to);
                group.items.push(segment);
            }
            return { date, selected: date === selectedDate, label: new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', weekday: 'short', day: 'numeric' }).format(new Date(`${date}T12:00:00Z`)),
                createLabel: `Nueva actividad el ${date}`, groups: groups.map(group => ({ ...group,
                    isMultiple: group.items.length > 1, id: group.items[0].id,
                    title: group.items.length > 1 ? `${group.items.length} actividades` : group.items[0].title,
                    time: `${clock(group.from)} – ${clock(group.to)}`,
                    description: group.items.map(item => item.description).join('\n'),
                    style: `top:${group.from / 1440 * 100}%;height:${(group.to - group.from) / 1440 * 100}%;`
                })) };
        });
        return { name, key: name, banners, days,
            style: `--person-bg:${palette.backgroundColor || '#f3effc'};--person-border:${palette.borderColor || '#cfc2ee'};--person-color:${palette.textColor || '#5136ae'};` };
    });
    return { people, bannerRows };
}
