import { createElement } from 'lwc';
import VisitLogActivityModal from 'c/visitLogActivityModal';
import { getAgendaActivityDetail } from 'c/agendaServices';

jest.mock('c/agendaServices', () => ({ getAgendaActivityDetail: jest.fn() }));

describe('Detalle: cliente guardado en la actividad', () => {
    afterEach(() => {
        document.body.replaceChildren();
        jest.clearAllMocks();
    });

    it('muestra la Cuenta seleccionada aunque la actividad no tenga sucursal', async () => {
        getAgendaActivityDetail.mockResolvedValue({
            Id: 'actividad', Cliente__c: '001cliente', Cliente__r: { Name: 'Cliente sin sucursal' },
            Titulo__c: 'Comida de trabajo', Estatus__c: 'Programada'
        });
        const element = createElement('c-visit-log-activity-modal', { is: VisitLogActivityModal });
        element.activityId = 'actividad';
        document.body.appendChild(element);
        await Promise.resolve();
        await Promise.resolve();
        const values = Array.from(element.shadowRoot.querySelectorAll('input')).map(input => input.value);
        expect(values).toContain('Cliente sin sucursal');
    });

    it('incluye inicio y fin en el detalle y presenta el fin inclusivo para todo el día', async () => {
        getAgendaActivityDetail.mockResolvedValue({
            Id: 'vacaciones', Titulo__c: 'Vacaciones', Tipo_de_actividad__c: 'Vacaciones',
            Inicio__c: '2026-12-11T06:00:00.000Z', Fin__c: '2026-12-16T06:00:00.000Z',
            Todo_el_dia__c: true
        });
        const element = createElement('c-visit-log-activity-modal', { is: VisitLogActivityModal });
        element.activityId = 'vacaciones';
        document.body.appendChild(element);
        await Promise.resolve();
        await Promise.resolve();
        const dates = element.shadowRoot.querySelectorAll('lightning-formatted-date-time');
        expect(dates).toHaveLength(2);
        expect(dates[0].value).toBe('2026-12-11T06:00:00.000Z');
        expect(dates[1].value).toBe('2026-12-16T05:59:59.999Z');
        expect(element.shadowRoot.textContent).toContain('Todo el día');
    });
});
