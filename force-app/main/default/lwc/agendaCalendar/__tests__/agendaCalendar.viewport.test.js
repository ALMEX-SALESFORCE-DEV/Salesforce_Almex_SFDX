/* eslint-disable @lwc/lwc/no-async-operation -- Esperar Apex y el render de LWC. */
import { createElement } from 'lwc';
import AgendaCalendar from 'c/agendaCalendar';
import getCurrentUser from '@salesforce/apex/ALMEX_AgendaDataController.getCurrentUser';
import { getAgendaActivities } from 'c/agendaServices';

jest.mock('@salesforce/user/Id', () => ({ default: '005000000000001AAA' }), { virtual: true });
jest.mock('@salesforce/apex/ALMEX_AgendaDataController.getCurrentUser', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('c/agendaServices', () => ({ getAgendaActivities: jest.fn() }));

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const originalViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport');

async function openModal() {
    const element = createElement('c-agenda-calendar', { is: AgendaCalendar });
    document.body.appendChild(element);
    await flush();
    global.FullCalendar.Calendar.mock.calls[0][1].dateClick({ dateStr: '2099-12-15' });
    await flush();
    return element;
}

describe('Modal de actividad dentro de la ventana visible', () => {
    let viewport;

    beforeEach(() => {
        viewport = Object.assign(new EventTarget(), {
            width: 390, height: 844, offsetTop: 0, offsetLeft: 0
        });
        Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
        getCurrentUser.mockResolvedValue({ Id: '005000000000001AAA', Name: 'Ejecutivo actual' });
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
        jest.restoreAllMocks();
        jest.resetAllMocks();
        delete global.FullCalendar;
        if (originalViewport) {
            Object.defineProperty(window, 'visualViewport', originalViewport);
        } else {
            delete window.visualViewport;
        }
    });

    it('centra el modal en la pantalla sin mover el scroll del calendario', async () => {
        const scroll = jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
        const element = await openModal();
        const style = element.shadowRoot.querySelector('.activity-modal').style;
        expect(style.getPropertyValue('--agenda-modal-center-y')).toBe('422px');
        expect(style.getPropertyValue('--agenda-modal-center-x')).toBe('195px');
        expect(style.getPropertyValue('--agenda-modal-viewport-height')).toBe('844px');
        expect(style.getPropertyValue('--agenda-modal-viewport-width')).toBe('390px');
        expect(scroll).not.toHaveBeenCalled();
    });

    it('se ajusta al espacio visible cuando aparece el teclado o cambia la orientación', async () => {
        const element = await openModal();
        Object.assign(viewport, { height: 360, width: 320, offsetTop: 100, offsetLeft: 15 });
        viewport.dispatchEvent(new Event('resize'));
        const style = element.shadowRoot.querySelector('.activity-modal').style;
        expect(style.getPropertyValue('--agenda-modal-center-y')).toBe('280px');
        expect(style.getPropertyValue('--agenda-modal-center-x')).toBe('175px');
        expect(style.getPropertyValue('--agenda-modal-viewport-height')).toBe('360px');
        expect(style.getPropertyValue('--agenda-modal-viewport-width')).toBe('320px');
    });

    it('sigue el desplazamiento del área visible sin desplazar el contenido del formulario', async () => {
        const element = await openModal();
        const form = element.shadowRoot.querySelector('.activity-form');
        form.scrollTop = 250;
        viewport.offsetTop = 80;
        viewport.dispatchEvent(new Event('scroll'));
        const style = element.shadowRoot.querySelector('.activity-modal').style;
        expect(style.getPropertyValue('--agenda-modal-center-y')).toBe('502px');
        expect(form.scrollTop).toBe(250);
    });

    it('retira los listeners al cerrar y registra solo un par al volver a abrir', async () => {
        const add = jest.spyOn(viewport, 'addEventListener');
        const remove = jest.spyOn(viewport, 'removeEventListener');
        const element = await openModal();
        expect(add.mock.calls.map(([event]) => event)).toEqual(['resize', 'scroll']);
        element.shadowRoot.querySelector('.activity-modal-close').click();
        await flush();
        expect(remove.mock.calls.map(([event]) => event)).toEqual(['resize', 'scroll']);
        global.FullCalendar.Calendar.mock.calls[0][1].dateClick({ dateStr: '2099-12-16' });
        await flush();
        expect(add.mock.calls.map(([event]) => event)).toEqual(['resize', 'scroll', 'resize', 'scroll']);
    });

    it('retira los listeners de la ventana y del viewport al salir del componente', async () => {
        const removeWindow = jest.spyOn(window, 'removeEventListener');
        const removeViewport = jest.spyOn(viewport, 'removeEventListener');
        const element = await openModal();
        element.remove();
        expect(removeWindow).toHaveBeenCalledWith('resize', expect.any(Function));
        expect(removeViewport).toHaveBeenCalledWith('resize', expect.any(Function));
        expect(removeViewport).toHaveBeenCalledWith('scroll', expect.any(Function));
    });

    it('usa el tamaño de la ventana si el navegador no tiene VisualViewport', async () => {
        Object.defineProperty(window, 'visualViewport', { configurable: true, value: undefined });
        const element = await openModal();
        const style = element.shadowRoot.querySelector('.activity-modal').style;
        expect(style.getPropertyValue('--agenda-modal-center-y')).toBe(`${window.innerHeight / 2}px`);
        expect(style.getPropertyValue('--agenda-modal-center-x')).toBe(`${window.innerWidth / 2}px`);
        window.dispatchEvent(new Event('resize'));
        expect(style.getPropertyValue('--agenda-modal-viewport-height')).toBe(`${window.innerHeight}px`);
    });
});
