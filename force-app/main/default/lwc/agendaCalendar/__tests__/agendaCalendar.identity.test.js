/* eslint-disable @lwc/lwc/no-async-operation -- Esperar la resolución de Apex y el render de LWC. */
import { createElement } from 'lwc';
import AgendaCalendar from 'c/agendaCalendar';
import getCurrentUser from '@salesforce/apex/ALMEX_AgendaDataController.getCurrentUser';
import { getAgendaActivities } from 'c/agendaServices';

jest.mock('@salesforce/user/Id', () => ({ default: '005000000000001AAA' }), { virtual: true });
jest.mock('@salesforce/apex/ALMEX_AgendaDataController.getCurrentUser', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('c/agendaServices', () => ({ getAgendaActivities: jest.fn() }));

const sessionUser = { Id: '005000000000001AAA', Name: 'Ejecutivo de la sesión' };
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

async function mount() {
    const element = createElement('c-agenda-calendar', { is: AgendaCalendar });
    document.body.appendChild(element);
    await flush();
    return element;
}

function clickDate() {
    const options = global.FullCalendar.Calendar.mock.calls[0][1];
    options.dateClick({ dateStr: '2099-12-15' });
}

describe('Identidad al registrar una actividad desde el calendario', () => {
    beforeEach(() => {
        getCurrentUser.mockResolvedValue(sessionUser);
        getAgendaActivities.mockResolvedValue([]);
        global.FullCalendar = {
            Calendar: jest.fn().mockImplementation(() => ({
                render: jest.fn(), destroy: jest.fn(), updateSize: jest.fn(),
                removeAllEvents: jest.fn(), addEventSource: jest.fn()
            }))
        };
    });

    afterEach(() => {
        document.body.replaceChildren();
        jest.resetAllMocks();
        delete global.FullCalendar;
    });

    it.each([
        [390, '005000000000002AAA', 'Blanca Corona'],
        [1440, '005000000000003AAA', 'Erick Alan Rodriguez Contreras']
    ])('rechaza una identidad ajena a la sesión a %i px', async (width, id, name) => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
        getCurrentUser.mockResolvedValue({ Id: id, Name: name });
        const element = await mount();
        clickDate();
        await flush();
        expect(element.shadowRoot.textContent).not.toContain(name);
        expect(element.shadowRoot.querySelector('.activity-modal')).toBeNull();
    });

    it('espera la identidad antes de abrir Nueva actividad', async () => {
        let resolveUser;
        getCurrentUser.mockReturnValue(new Promise(resolve => { resolveUser = resolve; }));
        const element = await mount();
        clickDate();
        await flush();
        expect(element.shadowRoot.querySelector('.activity-modal')).toBeNull();
        resolveUser(sessionUser);
        await flush();
        const executive = element.shadowRoot.querySelector('.activity-modal [name="executive"]');
        expect(executive.value).toBe(sessionUser.Id);
        expect(executive.textContent).toContain(sessionUser.Name);
        expect(getCurrentUser).toHaveBeenCalledTimes(1);
    });

    it('muestra al usuario validado al pulsar una fecha', async () => {
        const element = await mount();
        clickDate();
        await flush();
        const executive = element.shadowRoot.querySelector('.activity-modal [name="executive"]');
        expect(executive.value).toBe(sessionUser.Id);
        expect(executive.textContent).toContain(sessionUser.Name);
    });

    it('revalida la sesión al reabrir y no reutiliza la identidad anterior del componente', async () => {
        const element = await mount();
        clickDate();
        await flush();
        element.shadowRoot.querySelector('.activity-modal-close').click();
        await flush();
        getCurrentUser.mockResolvedValue({ Id: '005000000000002AAA', Name: 'Blanca Corona' });
        clickDate();
        await flush();
        expect(element.shadowRoot.querySelector('.activity-modal')).toBeNull();
        expect(getCurrentUser).toHaveBeenCalledTimes(3);
    });
});
