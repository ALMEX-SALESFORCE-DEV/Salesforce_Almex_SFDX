import { createElement } from 'lwc';
import AgendaSplitWeek from 'c/agendaSplitWeek';
import { buildSplitWeek } from '../splitWeekLayout';
const flush = () => Promise.resolve();
const record = (id, name, start = '2026-12-14T09:00:00', end = '2026-12-14T10:00:00') => ({
    id, start, end, allDay: false, backgroundColor: '#eee', borderColor: '#abc', textColor: '#123',
    extendedProps: { executiveName: name, activityTitle: `Visita ${id}` }
});
afterEach(() => document.body.replaceChildren());

it('desliza solo el eje vertical hasta las 16:00 y respeta el desplazamiento manual posterior', async () => {
    const element = createElement('c-agenda-split-week', { is: AgendaSplitWeek });
    element.startDate = '2026-12-14';
    element.events = [record('a', 'Karla', '2026-12-16T16:00:00', '2026-12-16T17:00:00')];
    document.body.appendChild(element);
    await flush();
    const pane = element.shadowRoot.querySelector('.split-scroll');
    expect(pane.scrollTop).toBe(7 * 56);
    pane.scrollTo = jest.fn();
    element.scrollToMinute(960, 'smooth');
    expect(pane.scrollTo).toHaveBeenCalledWith({ top: 16 * 56, behavior: 'smooth' });
    pane.scrollTop = 500;
    element.selectedDate = '2026-12-16';
    await flush();
    expect(pane.scrollTop).toBe(500);
    expect(pane.scrollTo).toHaveBeenCalledTimes(1);
});

it('separa usuarios que coinciden en la misma hora, conservando siete días y colores por persona', () => {
    const result = buildSplitWeek([record('a', 'Ana'), record('b', 'Beto')], '2026-12-14');
    expect(result.people).toHaveLength(2);
    for (const person of result.people) {
        expect(person.days).toHaveLength(7);
        expect(person.days[0].groups).toHaveLength(1);
        expect(person.days[0].groups[0].isMultiple).toBe(false);
        expect(person.days[0].groups[0].items[0].description).toContain(person.name);
        expect(person.style).toContain('--person-bg:#eee');
    }
    expect(buildSplitWeek([], '2026-12-14', 'Ana').people[0].days).toHaveLength(7);
});

it('recorta actividades de varios días, respeta medianoche exclusiva y coloca vacaciones arriba', () => {
    const timed = record('a', 'Ana', '2026-12-13T23:00:00', '2026-12-15T00:00:00');
    const leave = { ...record('leave', 'Ana'), start: '2026-12-13', end: '2026-12-17', allDay: true };
    const original = JSON.stringify([timed, leave]);
    const person = buildSplitWeek([timed, leave], '2026-12-14').people[0];
    expect(person.days[0].groups[0]).toMatchObject({ from: 0, to: 1440 });
    expect(person.days[1].groups).toHaveLength(0);
    expect(person.banners[0].style).toContain('grid-column:1/4');
    expect(JSON.stringify([timed, leave])).toBe(original);
});

it('mantiene todas las coincidencias del mismo ejecutivo en un listado y abre el registro original', async () => {
    const element = createElement('c-agenda-split-week', { is: AgendaSplitWeek });
    element.startDate = '2026-12-14';
    element.events = Array.from({ length: 8 }, (_, i) => record(`id-${i}`, 'Ana'));
    document.body.appendChild(element);
    await flush();
    expect(element.shadowRoot.querySelectorAll('.shared-axis')).toHaveLength(1);
    expect(element.shadowRoot.querySelectorAll('.person-calendar')).toHaveLength(1);
    expect(element.shadowRoot.querySelectorAll('.split-event')).toHaveLength(1);
    element.shadowRoot.querySelector('.is-group').click();
    await flush();
    expect(element.shadowRoot.querySelectorAll('.split-dialog-items button')).toHaveLength(8);
    const select = jest.fn(); element.addEventListener('activityselect', select);
    element.shadowRoot.querySelector('.split-dialog-items [data-id="id-3"]').click();
    await flush();
    expect(select.mock.calls[0][0].detail.id).toBe('id-3');
    expect(element.shadowRoot.querySelector('.split-dialog')).toBeNull();
    const create = jest.fn(); element.addEventListener('datepick', create);
    element.shadowRoot.querySelector('.week-days button').click();
    expect(create.mock.calls[0][0].detail.date).toBe('2026-12-14');
});
