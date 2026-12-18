/* eslint-disable @lwc/lwc/no-async-operation, no-await-in-loop -- Los temporizadores y pasos secuenciales simulan debounce, dictado e interacción real en Jest. */
import { createElement } from 'lwc';
import AgendaCalendar from 'c/agendaCalendar';
import { calendarWallTime, projectCalendarEvents, weekScrollMinute } from '../agendaCalendarViews';
import getOverdueActivities from '@salesforce/apex/ALMEX_AgendaDataController.getOverdueActivities';
jest.mock('@salesforce/i18n/timeZone', () => ({ default: 'America/Mexico_City' }), { virtual: true });
jest.mock('@salesforce/apex/ALMEX_AgendaDataController.getOverdueActivities', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/user/Id', () => ({ default: '005test' }), { virtual: true });
import getCurrentUser from '@salesforce/apex/ALMEX_AgendaDataController.getCurrentUser';
import {
    getAgendaActivities, searchActivityClients, getActivityClientBranches, createAgendaActivity,
    completeAgendaActivity, cancelAgendaActivity, rescheduleAgendaActivity, updateAgendaActivityDetails
} from 'c/agendaServices';

jest.mock('@salesforce/apex/ALMEX_AgendaDataController.getCurrentUser', () => ({
    default: jest.fn()
}), { virtual: true });
jest.mock('c/agendaServices', () => ({
    getAgendaActivities: jest.fn(),
    searchAssignedProspects: jest.fn(),
    searchActivityClients: jest.fn(),
    getActivityClientBranches: jest.fn(),
    createAgendaActivity: jest.fn(),
    completeAgendaActivity: jest.fn(),
    updateAgendaActivityDetails: jest.fn(),
    cancelAgendaActivity: jest.fn(),
    rescheduleAgendaActivity: jest.fn()
}));

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const field = (element, name) => element.shadowRoot.querySelector(`[name="${name}"]`) ||
    Array.from(element.shadowRoot.querySelectorAll('lightning-input')).find(input => input.name === name);

function record(id, status, followUp = false) {
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    return {
        Id: id,
        Name: `ACT-${id}`,
        Titulo__c: id,
        Ejecutivo__c: 'Ejecutivo Prueba',
        Tipo_de_actividad__c: 'Visita',
        Fecha__c: date,
        Estatus__c: status,
        Seguimiento__c: followUp,
        Notas__c: 'Notas originales',
        Prospecto__c: 'Prospecto de prueba'
    };
}

async function openMyActivities(records) {
    getCurrentUser.mockResolvedValue({ Id: '005test', Name: 'Ejecutivo Prueba' });
    getAgendaActivities.mockResolvedValue(records);
    const element = createElement('c-agenda-calendar', { is: AgendaCalendar });
    document.body.appendChild(element);
    await flush();
    element.shadowRoot.querySelector('[data-section="activities"]').click();
    await flush();
    return element;
}

async function openFollowUp(element) {
    element.shadowRoot.querySelector('.activity-subject-button').click();
    await flush();
    element.shadowRoot.querySelector('.activity-complete-button').click();
    await flush();
}

async function selectClient(element, name = 'Cliente de prueba', id = '001cliente') {
    const search = element.shadowRoot.querySelector('.client-picker input');
    search.value = name;
    search.dispatchEvent(new CustomEvent('input'));
    await new Promise(resolve => setTimeout(resolve, 310));
    await flush();
    element.shadowRoot.querySelector(`[data-client-id="${id}"]`).click();
    await flush();
}

async function selectBranch(element, id = 'sucursal-ajena') {
    const input = element.shadowRoot.querySelector('[data-element="activity-branch-search"]');
    input.dispatchEvent(new FocusEvent('focus'));
    await flush();
    element.shadowRoot.querySelector(`[data-branch-id="${id}"]`).click();
    await flush();
}

function fillNewActivity(element) {
    const allDay = element.shadowRoot.querySelector('[name="allDay"]');
    allDay.checked = true;
    allDay.dispatchEvent(new CustomEvent('change'));
    const title = element.shadowRoot.querySelector('.activity-form [name="title"]');
    title.value = 'Comida comercial';
    title.dispatchEvent(new CustomEvent('change'));
    const type = element.shadowRoot.querySelector('[data-element="activity-type"]');
    type.value = 'Visita';
    type.dispatchEvent(new CustomEvent('change'));
}

function clickWithRetargetedPath(target, element) {
    const click = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true });
    const internalPath = click.composedPath.bind(click);
    // Fuera del Shadow DOM, Salesforce puede ocultar los nodos internos del lookup.
    // Dentro del componente se conserva la ruta para sus propios listeners.
    Object.defineProperty(click, 'composedPath', {
        value: () => (click.currentTarget === document || click.currentTarget === window
            ? [element, document, window]
            : internalPath())
    });
    target.dispatchEvent(click);
    return click;
}

describe('Mis actividades y resolución de seguimiento', () => {
    let recognition;

    beforeEach(() => {
        searchActivityClients.mockResolvedValue([{ Id: '001cliente', Name: 'Cliente de prueba' }]);
        getActivityClientBranches.mockResolvedValue([{
            Id: 'sucursal-ajena', Name: 'Sucursal de otro ejecutivo',
            Estado__c: 'JA', Ciudad__c: 'Guadalajara'
        }]);
        createAgendaActivity.mockResolvedValue('nueva');
        window.SpeechRecognition = jest.fn().mockImplementation(() => {
            recognition = {
                start: jest.fn(),
                stop: jest.fn(),
                abort: jest.fn()
            };
            return recognition;
        });
        global.FullCalendar = { Calendar: jest.fn().mockImplementation(() => ({
            render: jest.fn(), destroy: jest.fn(), getDate: () => new Date(),
            removeAllEvents: jest.fn(), addEventSource: jest.fn(), updateSize: jest.fn()
        })) };
    });

    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        delete window.SpeechRecognition;
        delete global.FullCalendar;
        jest.clearAllMocks();
    });

    it('permite Otro sin cliente, prospecto, sucursal ni ubicación y conserva los campos generales', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        fillNewActivity(element);
        element.shadowRoot.querySelector('[data-type="other"]').click();
        await flush();
        expect(element.shadowRoot.querySelector('[data-type="other"]').getAttribute('aria-pressed')).toBe('true');
        expect(element.shadowRoot.querySelector('[data-element="activity-type"]').value).toBe('Otro');
        for (const selector of ['.client-picker', '.prospect-picker', '.branch-picker', '[name="state"]', '[name="city"]']) {
            expect(element.shadowRoot.querySelector(`.activity-form ${selector}`)).toBeNull();
        }
        expect(element.shadowRoot.querySelector('[name="title"]')).not.toBeNull();
        expect(element.shadowRoot.querySelector('[name="startDate"]')).not.toBeNull();
        element.shadowRoot.querySelector('.activity-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flush();
        expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({
            isOtherActivity: true, activityType: 'Otro', clientId: null, branchId: null,
            prospectId: null, manualProspectName: null, state: '', city: '', countsTowardFrequency: false
        }));
    });

    it.each(['Vacaciones', 'Día no laborable'])('al elegir %s activa Otro y elimina el cliente previamente seleccionado', async (activityType) => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        await selectBranch(element);
        fillNewActivity(element);
        const select = element.shadowRoot.querySelector('[data-element="activity-type"]');
        select.value = activityType;
        select.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(select.value).toBe(activityType);
        expect(element.shadowRoot.querySelector('.branch-picker')).toBeNull();
        element.shadowRoot.querySelector('.activity-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flush();
        expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({
            activityType, isOtherActivity: true, clientId: null, branchId: null, state: '', city: ''
        }));
    });

    it('al regresar de vacaciones a Cliente vuelve a exigir seleccionar una cuenta', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        const select = element.shadowRoot.querySelector('[data-element="activity-type"]');
        select.value = 'Vacaciones';
        select.dispatchEvent(new CustomEvent('change'));
        await flush();
        element.shadowRoot.querySelector('[data-type="client"]').click();
        await flush();
        expect(select.value).toBe('');
        expect(element.shadowRoot.querySelector('.client-picker')).not.toBeNull();
        fillNewActivity(element);
        element.shadowRoot.querySelector('.activity-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flush();
        expect(createAgendaActivity).not.toHaveBeenCalled();
    });

    it('al abrir el detalle de vacaciones no lo presenta como prospecto ni muestra ubicación vacía', async () => {
        const vacation = { ...record('vacacion', 'Programada'), Tipo_de_actividad__c: 'Vacaciones', Prospecto__c: null };
        const element = await openMyActivities([vacation]);
        element.shadowRoot.querySelector('[data-filter="Todas"]').click();
        await flush();
        element.shadowRoot.querySelector('.activity-subject-button').click();
        await flush();
        expect(element.shadowRoot.querySelector('[data-element="activity-type"]').value).toBe('Vacaciones');
        expect(element.shadowRoot.querySelector('input[id^="activity-prospect-view"]')).toBeNull();
        expect(element.shadowRoot.querySelector('.activity-form [name="state"]')).toBeNull();
        expect(element.shadowRoot.querySelector('.activity-form [name="city"]')).toBeNull();
    });

    it('incluye y cuenta únicamente programadas y conserva la original en Todas como historial', async () => {
        const element = await openMyActivities([
            record('programada', 'Programada'), record('reagendada', 'Reagendada'),
            record('completada', 'Completada'), record('cancelada', 'Cancelada')
        ]);
        const filter = element.shadowRoot.querySelector('[data-filter="Programada"]');
        expect(filter.querySelector('span').textContent).toBe('Programadas');
        expect(filter.querySelector('strong').textContent).toBe('1');
        expect(element.shadowRoot.querySelectorAll('.activities-table tbody tr')).toHaveLength(1);
        expect(element.shadowRoot.querySelector('.activity-subject-button[data-id="reagendada"]')).toBeNull();
        element.shadowRoot.querySelector('[data-filter="Todas"]').click();
        await flush();
        expect(element.shadowRoot.querySelector('.activity-subject-button[data-id="reagendada"]')).not.toBeNull();
    });

    it('completa la nueva actividad programada desde su detalle', async () => {
        const element = await openMyActivities([record('nueva', 'Programada')]);
        element.shadowRoot.querySelector('.activity-subject-button').click();
        await flush();
        element.shadowRoot.querySelector('.activity-complete-button').click();
        await flush();
        expect(completeAgendaActivity).toHaveBeenCalledWith('nueva', null);
    });

    it('cancela la nueva actividad programada con su justificación', async () => {
        const element = await openMyActivities([record('nueva', 'Programada')]);
        element.shadowRoot.querySelector('.activity-subject-button').click();
        await flush();
        element.shadowRoot.querySelector('.activity-cancel-header-button').click();
        await flush();
        const justification = element.shadowRoot.querySelector('[data-element="activity-action-justification"]');
        justification.value = 'El cliente canceló la actividad.';
        justification.dispatchEvent(new CustomEvent('input'));
        await flush();
        element.shadowRoot.querySelector('.activity-action-form').dispatchEvent(new CustomEvent('submit'));
        await flush();
        expect(cancelAgendaActivity).toHaveBeenCalledWith('nueva', 'El cliente canceló la actividad.');
    });

    it('reagenda nuevamente la actividad programada vigente', async () => {
        const element = await openMyActivities([record('nueva', 'Programada')]);
        element.shadowRoot.querySelector('.activity-subject-button').click();
        await flush();
        element.shadowRoot.querySelector('.activity-reschedule-button').click();
        await flush();
        const newDate = element.shadowRoot.querySelector('[name="newDate"]');
        newDate.value = '2099-12-01';
        newDate.dispatchEvent(new CustomEvent('change'));
        const justification = element.shadowRoot.querySelector('[data-element="activity-action-justification"]');
        justification.value = 'El cliente solicitó una nueva fecha.';
        justification.dispatchEvent(new CustomEvent('input'));
        await flush();
        element.shadowRoot.querySelector('.activity-action-form').dispatchEvent(new CustomEvent('submit'));
        await flush();
        expect(rescheduleAgendaActivity).toHaveBeenCalledWith(
            'nueva', '2099-12-01', 'El cliente solicitó una nueva fecha.'
        );
    });

    it.each(['Completada', 'Cancelada', 'Reagendada'])('mantiene las acciones ocultas en %s', async status => {
        const element = await openMyActivities([record('cerrada', status)]);
        element.shadowRoot.querySelector('[data-filter="Todas"]').click();
        await flush();
        element.shadowRoot.querySelector('.activity-subject-button').click();
        await flush();
        expect(element.shadowRoot.querySelector('.activity-complete-button')).toBeNull();
        expect(element.shadowRoot.querySelector('.activity-reschedule-button')).toBeNull();
        expect(element.shadowRoot.querySelector('.activity-cancel-header-button')).toBeNull();
        expect(element.shadowRoot.querySelector('[data-element="activity-notes"]').readOnly).toBe(true);
    });

    it('no duplica el seguimiento pendiente con la original reagendada', async () => {
        const element = await openMyActivities([
            record('original', 'Reagendada', true), record('nueva', 'Programada', true)
        ]);
        const followUp = element.shadowRoot.querySelector('[data-filter="Seguimiento"]');
        expect(followUp.querySelector('strong').textContent).toBe('1');
        followUp.click();
        await flush();
        expect(element.shadowRoot.querySelectorAll('.activities-table tbody tr')).toHaveLength(1);
        expect(element.shadowRoot.querySelector('.activity-subject-button').dataset.id).toBe('nueva');
    });

    it('dicta el resumen y bloquea completar mientras el reconocimiento esté activo', async () => {
        const element = await openMyActivities([record('seguimiento', 'Programada', true)]);
        await openFollowUp(element);
        const dictation = element.shadowRoot.querySelector('.follow-up-completion-form .notes-speech-button');
        expect(dictation.textContent).toContain('Dictar notas');
        dictation.click();
        recognition.onstart();
        const result = [{ transcript: 'Se entregó la cotización.' }];
        result.isFinal = true;
        recognition.onresult({ results: [result] });
        await flush();
        const summary = element.shadowRoot.querySelector('[data-element="follow-up-resolution"]');
        expect(summary.value).toBe('Se entregó la cotización.');
        expect(summary.readOnly).toBe(true);
        expect(element.shadowRoot.querySelector('.follow-up-completion-form [type="submit"]').disabled).toBe(true);
        recognition.onend();
        await flush();
        element.shadowRoot.querySelector('.follow-up-completion-form').dispatchEvent(new CustomEvent('submit'));
        await flush();
        expect(completeAgendaActivity).toHaveBeenCalledWith('seguimiento', 'Se entregó la cotización.');
    });

    it('permite dictar y registrar notas y resolución del seguimiento', async () => {
        const element = await openMyActivities([record('seguimiento', 'Programada', true)]);
        element.shadowRoot.querySelector('.activity-subject-button').click();
        await flush();
        expect(element.shadowRoot.querySelector('.notes-speech-button')).not.toBeNull();
        expect(element.shadowRoot.querySelector('[data-element="activity-notes"]').value).toBe('Notas originales');

        element.shadowRoot.querySelector('.activity-complete-button').click();
        await flush();
        const summary = element.shadowRoot.querySelector('[data-element="follow-up-resolution"]');
        summary.value = 'ya se entrego cotizacion y resuelto';
        summary.dispatchEvent(new CustomEvent('input'));
        await flush();
        expect(element.shadowRoot.querySelector('.follow-up-completion-form .notes-speech-button')).not.toBeNull();
        expect(summary.value).toBe('ya se entrego cotizacion y resuelto');
        element.shadowRoot.querySelector('.follow-up-completion-form').dispatchEvent(new CustomEvent('submit'));
        await flush();
        expect(completeAgendaActivity).toHaveBeenCalledWith('seguimiento', 'ya se entrego cotizacion y resuelto');
    });

    it('conserva las notas formateadas al dictar y actualizar el detalle', async () => {
        const html = '<p><strong>Acuerdo comercial</strong></p>';
        const element = await openMyActivities([{ ...record('rich', 'Programada'), Notas__c: html }]);
        element.shadowRoot.querySelector('.activity-subject-button').click();
        await flush();
        element.shadowRoot.querySelector('.notes-speech-button').click();
        recognition.onstart();
        const result = [{ transcript: 'Enviar la cotización mañana.' }];
        result.isFinal = true;
        recognition.onresult({ results: [result] });
        recognition.onend();
        await flush();
        element.shadowRoot.querySelector('.activity-save-button').click();
        await flush();
        expect(updateAgendaActivityDetails).toHaveBeenCalledWith('rich', false,
            html + '<p>Enviar la cotización mañana.</p>', '');
    });

    it('mantiene el dictado en nueva actividad y en las justificaciones', async () => {
        const element = await openMyActivities([record('programada', 'Programada')]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        expect(element.shadowRoot.querySelector('.notes-speech-button')).not.toBeNull();
        await selectClient(element);
        await selectBranch(element);
        const activityType = element.shadowRoot.querySelector('[data-element="activity-type"]');
        activityType.value = 'Llamada';
        activityType.dispatchEvent(new CustomEvent('change'));
        await flush();
        element.shadowRoot.querySelector('[name="callReplacement"][value="yes"]').dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(element.shadowRoot.querySelector('[data-element="activity-exception-justification"]')).not.toBeNull();
        expect(element.shadowRoot.querySelector('.notes-speech-button')).not.toBeNull();
        element.shadowRoot.querySelector('.activity-cancel-button').click();
        await flush();
        element.shadowRoot.querySelector('.activity-subject-button').click();
        await flush();
        element.shadowRoot.querySelector('.activity-cancel-header-button').click();
        await flush();
        expect(element.shadowRoot.querySelector('[data-element="activity-action-justification"]')).not.toBeNull();
        expect(element.shadowRoot.querySelector('.notes-speech-button')).not.toBeNull();
    });

    it('busca clientes en Apex y carga solo sus sucursales disponibles', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        expect(element.shadowRoot.querySelector('[data-element="activity-branch-search"]').disabled).toBe(true);
        expect(getActivityClientBranches).not.toHaveBeenCalled();
        await selectClient(element);
        expect(searchActivityClients).toHaveBeenCalledWith('Cliente de prueba');
        expect(getActivityClientBranches).toHaveBeenCalledWith('001cliente');
        const input = element.shadowRoot.querySelector('[data-element="activity-branch-search"]');
        expect(input.disabled).toBe(false);
        expect(input.value).toBe('');
        expect(element.shadowRoot.querySelector('.branch-picker select')).toBeNull();
        input.dispatchEvent(new FocusEvent('focus'));
        await flush();
        const result = element.shadowRoot.querySelector('[data-branch-id="sucursal-ajena"]');
        expect(result.querySelector('lightning-icon').iconName).toBe('utility:company');
        expect(result.querySelector('small').textContent).toBe('Guadalajara · Jalisco');
        await selectBranch(element);
        expect(element.shadowRoot.querySelector('.activity-form [name="state"]').value).toBe('Jalisco');
    });

    it('guarda Cliente sin sucursal y no cuenta para la frecuencia de una sucursal', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        fillNewActivity(element);
        await flush();
        element.shadowRoot.querySelector('.activity-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flush();
        expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({
            clientId: '001cliente', branchId: '', countsTowardFrequency: false
        }));
    });

    it('guarda Cliente y Sucursal cuando se elige una sucursal', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        await selectBranch(element);
        fillNewActivity(element);
        await flush();
        element.shadowRoot.querySelector('.activity-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flush();
        expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({
            clientId: '001cliente', branchId: 'sucursal-ajena', countsTowardFrequency: true
        }));
    });

    it('muestra el cliente guardado en el detalle aunque no tenga sucursal', async () => {
        const element = await openMyActivities([{
            ...record('comida', 'Programada'), Prospecto__c: null,
            Cliente__c: '001cliente', Cliente__r: { Name: 'Cliente guardado' }
        }]);
        expect(element.shadowRoot.querySelector('.activity-subject-button').textContent).toContain('Cliente guardado');
        element.shadowRoot.querySelector('.activity-subject-button').click();
        await flush();
        expect(element.shadowRoot.querySelector('input[id^="activity-client-view"]').value).toBe('Cliente guardado');
        expect(element.shadowRoot.querySelector('input[id^="activity-prospect-view"]')).toBeNull();
    });

    it('muestra la sucursal manual en Mis actividades y en su detalle', async () => {
        const element = await openMyActivities([{
            ...record('manual', 'Programada'), Prospecto__c: null,
            Cliente__c: '001cliente', Cliente__r: { Name: 'Cliente guardado' },
            manualBranchName: 'Oficina regional'
        }]);
        expect(element.shadowRoot.querySelector('.activity-subject-button').textContent).toContain('Oficina regional');
        element.shadowRoot.querySelector('.activity-subject-button').click();
        await flush();
        const values = Array.from(element.shadowRoot.querySelectorAll('input')).map(input => input.value);
        expect(values).toContain('Oficina regional');
    });

    it('descarta sucursales en vuelo al cambiar el cliente o cerrar el formulario', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        let resolveBranches;
        getActivityClientBranches.mockReturnValueOnce(new Promise(resolve => { resolveBranches = resolve; }));
        await selectClient(element);
        const search = element.shadowRoot.querySelector('.client-picker input');
        search.value = 'Otro';
        search.dispatchEvent(new CustomEvent('input'));
        resolveBranches([{ Id: 'vieja', Name: 'No debe aparecer' }]);
        await flush();
        expect(element.shadowRoot.querySelector('[data-element="activity-branch-search"]').disabled).toBe(true);
        expect(element.shadowRoot.querySelector('[data-branch-id="vieja"]')).toBeNull();
        element.shadowRoot.querySelector('.activity-cancel-button').click();
        await flush();
        expect(element.shadowRoot.querySelector('.activity-form')).toBeNull();
    });

    it('no acepta texto libre como cliente sin seleccionar una Cuenta', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        fillNewActivity(element);
        const search = element.shadowRoot.querySelector('.client-picker input');
        search.value = 'Nombre no seleccionado';
        search.dispatchEvent(new CustomEvent('input'));
        element.shadowRoot.querySelector('.activity-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flush();
        expect(createAgendaActivity).not.toHaveBeenCalled();
    });

    it('permite pasar con Tab del buscador a una sugerencia sin cerrar la lista', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        const input = element.shadowRoot.querySelector('.client-picker input');
        input.value = 'Cliente';
        input.dispatchEvent(new CustomEvent('input'));
        await new Promise(resolve => setTimeout(resolve, 310));
        await flush();
        const option = element.shadowRoot.querySelector('[data-client-id="001cliente"]');
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: option }));
        await flush();
        expect(element.shadowRoot.querySelector('[data-client-id="001cliente"]')).not.toBeNull();
        option.click();
        await flush();
        expect(getActivityClientBranches).toHaveBeenCalledWith('001cliente');
    });

    it('filtra sucursales por nombre, ciudad o estado, sin distinguir acentos', async () => {
        getActivityClientBranches.mockResolvedValue([
            { Id: 'mexicali', Name: 'BEBIDAS MUNDIALES MEXICALI-ALMEX', Ciudad__c: 'MEXICALI', Estado__c: 'BC' },
            { Id: 'corporativo', Name: 'CORPORATIVO-ALMEX', Ciudad__c: 'MONTERREY', Estado__c: 'Nuevo León' }
        ]);
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        const input = element.shadowRoot.querySelector('[data-element="activity-branch-search"]');
        for (const [term, expected] of [['mexicali', 'mexicali'], ['baja california', 'mexicali'], ['nuevo leon', 'corporativo']]) {
            input.value = term;
            input.dispatchEvent(new CustomEvent('input'));
            await flush();
            const options = element.shadowRoot.querySelectorAll('.branch-result');
            expect(options).toHaveLength(1);
            expect(options[0].dataset.branchId).toBe(expected);
        }
    });

    it('permite guardar una sucursal escrita aunque no haya coincidencias', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        const input = element.shadowRoot.querySelector('[data-element="activity-branch-search"]');
        input.value = 'Sucursal que no existe';
        input.dispatchEvent(new CustomEvent('input'));
        await flush();
        expect(element.shadowRoot.querySelectorAll('.branch-result')).toHaveLength(0);
        expect(element.shadowRoot.querySelector('.branch-results .account-empty').textContent).toContain('Puedes guardar el nombre escrito');
        fillNewActivity(element);
        await flush();
        element.shadowRoot.querySelector('.activity-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flush();
        expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({
            branchId: '', manualBranchName: 'Sucursal que no existe', countsTowardFrequency: false
        }));
    });

    it('quita una sucursal con la X y permite guardar solo al cliente', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        await selectBranch(element);
        expect(element.shadowRoot.querySelector('.branch-selected-location').textContent).toBe('Guadalajara · Jalisco');
        element.shadowRoot.querySelector('[data-element="clear-branch"]').click();
        await flush();
        expect(element.shadowRoot.querySelector('[data-element="activity-branch-search"]').value).toBe('');
        expect(element.shadowRoot.querySelector('.branch-selected-location')).toBeNull();
        fillNewActivity(element);
        await flush();
        element.shadowRoot.querySelector('.activity-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flush();
        expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({
            clientId: '001cliente', branchId: '', countsTowardFrequency: false
        }));
    });

    it('borrar el texto elimina la relación y la ubicación de la sucursal anterior', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        await selectBranch(element);
        const input = element.shadowRoot.querySelector('[data-element="activity-branch-search"]');
        input.value = '';
        input.dispatchEvent(new CustomEvent('input'));
        await flush();
        expect(element.shadowRoot.querySelector('.branch-selected-location')).toBeNull();
        expect(element.shadowRoot.querySelector('.activity-form [name="city"]').value).toBe('');
        expect(element.shadowRoot.querySelector('.activity-form [name="state"]').tagName).toBe('SELECT');
        fillNewActivity(element);
        await flush();
        element.shadowRoot.querySelector('.activity-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flush();
        expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({ branchId: '' }));
    });

    it('permite guardar el nombre manual al editar una sucursal seleccionada', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        await selectBranch(element);
        const input = element.shadowRoot.querySelector('[data-element="activity-branch-search"]');
        input.value = 'Sucursal de otro';
        input.dispatchEvent(new CustomEvent('input'));
        fillNewActivity(element);
        await flush();
        element.shadowRoot.querySelector('.activity-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flush();
        expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({
            clientId: '001cliente', branchId: '', manualBranchName: 'Sucursal de otro',
            countsTowardFrequency: false
        }));
    });

    it('selecciona con flechas y Enter y cierra las sugerencias con Escape', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        const input = element.shadowRoot.querySelector('[data-element="activity-branch-search"]');
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
        await flush();
        expect(element.shadowRoot.querySelector('.branch-result.is-active')).not.toBeNull();
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
        await flush();
        expect(input.value).toBe('Sucursal de otro ejecutivo');
        expect(element.shadowRoot.querySelector('.branch-results')).toBeNull();
        input.dispatchEvent(new FocusEvent('focus'));
        await flush();
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
        await flush();
        expect(element.shadowRoot.querySelector('.branch-results')).toBeNull();
        expect(input.value).toBe('Sucursal de otro ejecutivo');
    });

    it('mantiene las sugerencias al pasar con Tab del input de sucursal a un resultado', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        const input = element.shadowRoot.querySelector('[data-element="activity-branch-search"]');
        input.dispatchEvent(new FocusEvent('focus'));
        await flush();
        const option = element.shadowRoot.querySelector('[data-branch-id="sucursal-ajena"]');
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: option }));
        await flush();
        expect(element.shadowRoot.querySelector('.branch-results')).not.toBeNull();
        option.click();
        await flush();
        expect(input.value).toBe('Sucursal de otro ejecutivo');
    });

    it('mantiene abierta la lista al enfocar y hacer clic con la ruta retargeteada de Salesforce', async () => {
        getActivityClientBranches.mockResolvedValue([
            { Id: 'sucursal-a', Name: 'Sucursal A', Ciudad__c: 'Guadalajara', Estado__c: 'Jalisco' },
            { Id: 'sucursal-b', Name: 'Sucursal B', Ciudad__c: 'Monterrey', Estado__c: 'Nuevo León' }
        ]);
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        const input = element.shadowRoot.querySelector('[data-element="activity-branch-search"]');
        input.dispatchEvent(new FocusEvent('focus'));
        await flush();
        expect(element.shadowRoot.querySelectorAll('.branch-result')).toHaveLength(2);
        clickWithRetargetedPath(input, element);
        await flush();
        expect(element.shadowRoot.querySelectorAll('.branch-result')).toHaveLength(2);
        input.value = 'monterrey';
        input.dispatchEvent(new CustomEvent('input'));
        await flush();
        expect(element.shadowRoot.querySelectorAll('.branch-result')).toHaveLength(1);
        expect(element.shadowRoot.querySelector('.branch-result').dataset.branchId).toBe('sucursal-b');
        input.value = '';
        input.dispatchEvent(new CustomEvent('input'));
        await flush();
        expect(element.shadowRoot.querySelectorAll('.branch-result')).toHaveLength(2);
        clickWithRetargetedPath(input, element);
        await flush();
        expect(element.shadowRoot.querySelectorAll('.branch-result')).toHaveLength(2);
    });

    it('reabre la lista al hacer clic de nuevo aunque el input ya tenga el foco', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        const input = element.shadowRoot.querySelector('[data-element="activity-branch-search"]');
        input.dispatchEvent(new FocusEvent('focus'));
        await flush();
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
        await flush();
        expect(element.shadowRoot.querySelector('.branch-results')).toBeNull();
        clickWithRetargetedPath(input, element);
        await flush();
        expect(element.shadowRoot.querySelector('.branch-results')).not.toBeNull();
        document.body.click();
        await flush();
        expect(element.shadowRoot.querySelector('.branch-results')).toBeNull();
    });

    it('la flecha alterna una sola vez y limpiar la selección vuelve a mostrar todas las sucursales', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        const toggle = element.shadowRoot.querySelector('[aria-label="Mostrar sucursales del cliente"]');
        clickWithRetargetedPath(toggle, element);
        await flush();
        expect(element.shadowRoot.querySelector('.branch-results')).not.toBeNull();
        clickWithRetargetedPath(toggle, element);
        await flush();
        expect(element.shadowRoot.querySelector('.branch-results')).toBeNull();
        await selectBranch(element);
        clickWithRetargetedPath(element.shadowRoot.querySelector('[data-element="clear-branch"]'), element);
        await flush();
        expect(element.shadowRoot.querySelector('[data-element="activity-branch-search"]').value).toBe('');
        expect(element.shadowRoot.querySelectorAll('.branch-result')).toHaveLength(1);
    });

    it('los clics internos tampoco cierran las sugerencias del cliente', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        const input = element.shadowRoot.querySelector('.client-picker input');
        input.value = 'Cliente';
        input.dispatchEvent(new CustomEvent('input'));
        await new Promise(resolve => setTimeout(resolve, 310));
        await flush();
        clickWithRetargetedPath(input, element);
        await flush();
        expect(element.shadowRoot.querySelector('[data-client-id="001cliente"]')).not.toBeNull();
        document.body.click();
        await flush();
        expect(element.shadowRoot.querySelector('[data-client-id="001cliente"]')).toBeNull();
    });

    it('cierra el listado al pulsar la etiqueta o el espacio del campo sin reenviar el clic al input', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        const input = element.shadowRoot.querySelector('[data-element="activity-branch-search"]');
        for (const selector of [
            '.branch-picker label', '.branch-picker .optional-field-label',
            '.branch-picker', '.branch-picker .prospect-helper'
        ]) {
            clickWithRetargetedPath(input, element);
            await flush();
            expect(element.shadowRoot.querySelector('.branch-results')).not.toBeNull();
            const click = clickWithRetargetedPath(element.shadowRoot.querySelector(selector), element);
            await flush();
            expect(click.defaultPrevented).toBe(true);
            expect(element.shadowRoot.querySelector('.branch-results')).toBeNull();
            await flush();
            expect(element.shadowRoot.querySelector('.branch-results')).toBeNull();
        }
        clickWithRetargetedPath(input, element);
        await flush();
        expect(element.shadowRoot.querySelector('.branch-results')).not.toBeNull();
        expect(input.value).toBe('');
    });

    it('cerrar desde el encabezado no borra la sucursal seleccionada ni su ubicación', async () => {
        const element = await openMyActivities([]);
        element.shadowRoot.querySelector('.new-activity-button').click();
        await flush();
        await selectClient(element);
        await selectBranch(element);
        const input = element.shadowRoot.querySelector('[data-element="activity-branch-search"]');
        clickWithRetargetedPath(input, element);
        await flush();
        clickWithRetargetedPath(element.shadowRoot.querySelector('.branch-picker label'), element);
        await flush();
        expect(element.shadowRoot.querySelector('.branch-results')).toBeNull();
        expect(input.value).toBe('Sucursal de otro ejecutivo');
        expect(element.shadowRoot.querySelector('.branch-selected-location').textContent).toBe('Guadalajara · Jalisco');
        fillNewActivity(element);
        await flush();
        element.shadowRoot.querySelector('.activity-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flush();
        expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({ branchId: 'sucursal-ajena' }));
    });
});

describe('Vistas del calendario', () => {
    const zone = 'America/Mexico_City';
    const range = { start: '2026-12-07', end: '2026-12-14' };
    it('enfoca la hora más temprana de la semana filtrada y conserva las 7 sin citas o con una en curso', () => {
        const karla = { start: '2026-12-09T16:00:00', end: '2026-12-09T17:00:00' };
        const other = { start: '2026-12-11T10:15:00', end: '2026-12-11T11:00:00' };
        const banners = [{ allDay: true, start: range.start, end: range.end },
            { start: '2026-12-14T08:00:00', end: '2026-12-14T09:00:00' }];
        expect(weekScrollMinute(banners, range)).toBe(420);
        expect(weekScrollMinute([...banners, karla], range)).toBe(960);
        expect(weekScrollMinute([karla, other], range)).toBe(615);
        expect(weekScrollMinute([{ ...karla, end: '2026-12-10T08:00:00' }], range)).toBe(420);
    });
    const activity = { id: 'A1', start: '2026-12-07', title: 'Visita', extendedProps: {
        startsAt: '2026-12-07T16:00:00Z', endsAt: '2026-12-09T18:00:00Z', allDay: false
    } };


    it('mantiene el 23 al primer clic aunque FullCalendar devuelva el inicio de semana y permite avanzar', async () => {
        getCurrentUser.mockResolvedValue({ Id: '005test', Name: 'Ejecutivo Prueba' });
        getAgendaActivities.mockResolvedValue([]);
        const calendar = { render: jest.fn(), destroy: jest.fn(), updateSize: jest.fn(),
            removeAllEvents: jest.fn(), addEventSource: jest.fn(), changeView: jest.fn() };
        global.FullCalendar = { Calendar: jest.fn(() => calendar) };
        const element = createElement('c-agenda-calendar', { is: AgendaCalendar });
        document.body.appendChild(element);
        await flush();
        const root = element.shadowRoot;
        const { datesSet } = global.FullCalendar.Calendar.mock.calls[0][1];
        const setRange = (type, startStr, endStr) => {
            calendar.getDate = () => new Date(startStr);
            datesSet({ startStr, endStr, view: { type, currentStart: new Date(startStr), title: startStr } });
        };
        setRange('dayGridMonth', '2026-12-01', '2027-01-01');
        await flush();
        root.querySelector('.mini-grid [data-date="2026-12-23"]').click();
        setRange('timeGridWeek', '2026-12-20', '2026-12-27');
        await flush();
        expect(root.querySelector('.mini-grid .selected').dataset.date).toBe('2026-12-23');
        root.querySelector('[role="switch"]').click();
        await flush();
        expect(root.querySelector('c-agenda-split-week').selectedDate).toBe('2026-12-23');
        setRange('timeGridWeek', '2026-12-27', '2027-01-03');
        await flush();
        expect(root.querySelector('.mini-grid .selected').dataset.date).toBe('2026-12-27');
    });

    it('conserva Mes y Semana, navega desde el minicalendario y restablece los ejecutivos', async () => {
        getCurrentUser.mockResolvedValue({ Id: '005test', Name: 'Ana Torres' });
        getAgendaActivities.mockResolvedValue(['Ana Torres', 'Luis Medina'].map((name, i) => ({
            Id: 'A' + i, Ejecutivo__c: name, Fecha__c: '2026-12-08', Estado__c: i ? 'Colima' : 'Jalisco',
            ...(i ? { Prospecto__c: 'Prospecto B' } : {
                Cliente__c: 'C1', Cliente__r: { Name: 'Cliente A' }, Sucursal__r: { Name: 'Planta Norte' }
            }),
            Titulo__c: 'Visita', Tipo_de_actividad__c: 'Visita', Estatus__c: 'Programada'
        })));
        const calendar = { render: jest.fn(), destroy: jest.fn(), updateSize: jest.fn(),
            removeAllEvents: jest.fn(), addEventSource: jest.fn(), gotoDate: jest.fn(), changeView: jest.fn() };
        global.FullCalendar = { Calendar: jest.fn(() => calendar) };
        const element = createElement('c-agenda-calendar', { is: AgendaCalendar });
        document.body.appendChild(element);
        await flush();
        const root = element.shadowRoot;
        expect([...root.querySelectorAll('[data-view]')].map(b => b.textContent)).toEqual(['Mes', 'Semana']);
        expect(root.querySelectorAll('.calendar-filter-field select')).toHaveLength(5);
        expect(root.querySelector('.clear-calendar-filters, .person-option input')).toBeNull();
        const options = global.FullCalendar.Calendar.mock.calls[0][1];
        options.datesSet({ startStr: '2026-11-29', endStr: '2027-01-10',
            view: { type: 'dayGridMonth', currentStart: new Date('2026-12-01T00:00:00Z'), title: 'Diciembre' } });
        await flush();
        root.querySelector('[data-step="1"]').click();
        await flush();
        root.querySelector('[data-date="2027-01-05"]').click();
        expect(calendar.changeView).toHaveBeenCalledWith('timeGridWeek', '2027-01-05');
        await flush();
        expect(root.querySelector('.mini-grid .selected').dataset.date).toBe('2027-01-05');
        expect(root.querySelector('.agenda-fullcalendar').hidden).toBe(false);
        root.querySelector('[data-date="2027-01-06"]').click();
        expect(calendar.gotoDate).toHaveBeenCalledWith('2027-01-06');
        const choose = async (name, value) => {
            const select = root.querySelector(`.calendar-filter-field select[name="${name}"]`);
            select.value = value;
            expect(select.value).toBe(value);
            select.dispatchEvent(new CustomEvent('change'));
            await flush();
        };
        const count = () => calendar.addEventSource.mock.calls.at(-1)[0].length;
        await choose('executive', 'Ana Torres');
        expect(count()).toBe(1);
        await choose('executive', 'Luis Medina');
        expect(count()).toBe(2);
        expect(root.querySelectorAll('.filter-tag')).toHaveLength(2);
        await choose('branch', 'Planta Norte');
        expect(count()).toBe(1);
        await choose('branch', 'Prospecto B');
        expect(count()).toBe(2);
        await choose('client', 'Cliente A');
        await choose('state', 'Colima');
        expect(count()).toBe(0);
        await choose('state', 'Jalisco');
        expect(count()).toBe(1);
        root.querySelector('.filter-tag[data-name="client"]').click();
        await flush();
        expect(count()).toBe(2);
        root.querySelector('.filter-tag[data-value="Ana Torres"]').click();
        await flush();
        expect(count()).toBe(1);
    });

    afterEach(() => { document.body.replaceChildren(); jest.clearAllMocks(); delete global.FullCalendar; });

    it('repite la etiqueta mensual en cada día sin duplicar el registro y respeta el final exclusivo', () => {
        const result = projectCalendarEvents([activity], 'dayGridMonth', zone, range);
        expect(result.map(item => item.start)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
        expect(result.every(item => item.extendedProps.activityId === 'A1')).toBe(true);
        const allDay = { ...activity, extendedProps: { ...activity.extendedProps,
            allDay: true, endsAt: '2026-12-09T06:00:00Z' } };
        expect(projectCalendarEvents([allDay], 'dayGridMonth', zone, range)).toHaveLength(2);
        expect(projectCalendarEvents([activity], 'dayGridMonth', zone,
            { start: '2026-12-09', end: '2026-12-10' })).toHaveLength(1);
    });

    it('la semana usa el horario de Salesforce y conserva una cita continua; las antiguas quedan sin horario', () => {
        const legacy = { id: 'old', start: '2026-12-08', allDay: true, extendedProps: {} };
        const result = projectCalendarEvents([activity, legacy], 'timeGridWeek', zone, range);
        expect(result[0]).toMatchObject({ start: '2026-12-07T10:00:00', end: '2026-12-09T12:00:00', allDay: false });
        expect(result[1]).toEqual(legacy);
        expect(calendarWallTime('2026-12-08T02:00:00Z', zone)).toBe('2026-12-07T20:00:00');
    });

    it('muestra vacaciones como franja superior sin cambiar horas, identidad ni el último día inclusivo', () => {
        const leave = { ...activity, id: 'vacation', extendedProps: { ...activity.extendedProps,
            activity: 'Vacaciones', startsAt: '2026-12-22T06:00:00Z', endsAt: '2026-12-26T05:45:00Z' } };
        const snapshot = JSON.stringify(leave);
        const [banner] = projectCalendarEvents([leave], 'timeGridWeek', zone);
        expect(banner).toMatchObject({ id: 'vacation', start: '2026-12-22', end: '2026-12-26', allDay: true });
        expect(banner.extendedProps.startsAt).toBe(leave.extendedProps.startsAt);
        expect(banner.extendedProps.endsAt).toBe(leave.extendedProps.endsAt);
        expect(JSON.stringify(leave)).toBe(snapshot);
        const midnight = { ...leave, extendedProps: { ...leave.extendedProps, endsAt: '2026-12-26T06:00:00Z' } };
        expect(projectCalendarEvents([midnight], 'timeGridWeek', zone)[0].end).toBe('2026-12-26');
    });

    it('selecciona una media hora en vista conjunta y solo abre el formulario al hacer doble clic', async () => {
        getCurrentUser.mockResolvedValue({ Id: '005test', Name: 'Ejecutivo Prueba' });
        getAgendaActivities.mockResolvedValue([]);
        const calendar = { render: jest.fn(), destroy: jest.fn(), updateSize: jest.fn(),
            removeAllEvents: jest.fn(), addEventSource: jest.fn(), changeView: jest.fn() };
        global.FullCalendar = { Calendar: jest.fn(() => calendar) };
        const element = createElement('c-agenda-calendar', { is: AgendaCalendar });
        document.body.appendChild(element);
        await flush();
        const root = element.shadowRoot;
        root.querySelector('[data-view="timeGridWeek"]').click();
        const { dayCellDidMount, dateClick } = global.FullCalendar.Calendar.mock.calls[0][1];
        const view = { type: 'timeGridWeek' };
        const el = document.createElement('div');
        el.className = 'fc-timegrid-col';
        el.dataset.date = '2099-12-31';
        const frame = document.createElement('div');
        frame.className = 'fc-timegrid-col-frame';
        el.appendChild(frame);
        root.querySelector('.agenda-fullcalendar').appendChild(el);
        dayCellDidMount({ view, el });
        dateClick({ view, allDay: false, dateStr: '2099-12-31T12:00:00Z' });
        const noon = frame.querySelector('[data-minute="720"]');
        noon.click();
        await flush();
        expect(root.querySelector('.activity-form')).toBeNull();
        expect(noon.classList.contains('is-selected')).toBe(true);
        noon.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await flush();
        expect(field(element, 'startTime').value).toBe('12:00');
        expect(field(element, 'endTime').value).toBe('12:30');
        root.querySelector('.activity-modal-close').click();
        await flush();
        const last = frame.querySelector('[data-minute="1410"]');
        last.click();
        expect(noon.classList.contains('is-selected')).toBe(false);
        last.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await flush();
        expect(field(element, 'startDate').value).toBe('2099-12-31');
        expect(field(element, 'startTime').value).toBe('23:30');
        expect(field(element, 'endDate').value).toBe('2100-01-01');
        expect(field(element, 'endTime').value).toBe('00:00');
    });

    it('alterna vistas, consulta toda la semana que cruza mes y abre el mismo detalle desde una etiqueta diaria', async () => {
        getCurrentUser.mockResolvedValue({ Id: '005test', Name: 'Ejecutivo Prueba' });
        getAgendaActivities.mockResolvedValue([{ Id: 'A1', Name: 'ACT-1', Titulo__c: 'Visita de varios días',
            Fecha__c: '2026-11-30', Inicio__c: '2026-11-30T16:00:00Z', Fin__c: '2026-12-02T18:00:00Z',
            Ejecutivo__c: 'Ejecutivo Prueba', Tipo_de_actividad__c: 'Visita', Estatus__c: 'Programada' }]);
        const calendar = { render: jest.fn(), destroy: jest.fn(), updateSize: jest.fn(),
            removeAllEvents: jest.fn(), addEventSource: jest.fn(), changeView: jest.fn() };
        global.FullCalendar = { Calendar: jest.fn(() => calendar) };
        const element = createElement('c-agenda-calendar', { is: AgendaCalendar });
        document.body.appendChild(element);
        await flush();
        const options = global.FullCalendar.Calendar.mock.calls[0][1];
        expect(options.views.timeGridWeek.slotEventOverlap).toBe(false);
        expect(options.views.timeGridWeek.eventMaxStack).toBe(2);
        expect(options.moreLinkContent({ num: 3 })).toBe('+3 más');
        const card = options.eventContent({ view: { type: 'timeGridWeek' }, timeText: '10:00 - 11:00',
            event: { title: 'Visita', allDay: false, extendedProps: { activityTitle: 'Visita a Jumex', executiveName: 'Jorge Lira' } } }).domNodes[0];
        expect(card.querySelector('.agenda-week-title').textContent).toBe('Visita a Jumex');
        expect(card.querySelector('.agenda-week-executive').textContent).toBe('Jorge Lira');
        element.shadowRoot.querySelector('[data-view="timeGridWeek"]').click();
        expect(calendar.changeView).toHaveBeenCalledWith('timeGridWeek');
        options.datesSet({ startStr: '2026-11-30T00:00:00Z', endStr: '2026-12-07T00:00:00Z',
            view: { type: 'timeGridWeek', currentStart: new Date('2026-11-30T00:00:00Z'), title: 'Semana' } });
        await flush();
        expect(getAgendaActivities).toHaveBeenLastCalledWith('2026-11-01', { start: '2026-11-30', end: '2026-12-07' });
        expect(element.shadowRoot.querySelector('[data-view="timeGridWeek"]').getAttribute('aria-pressed')).toBe('true');
        const toggle = element.shadowRoot.querySelector('[role="switch"]');
        expect(toggle.getAttribute('aria-checked')).toBe('false');
        expect(element.shadowRoot.querySelector('.agenda-fullcalendar').hidden).toBe(false);
        expect(element.shadowRoot.querySelector('c-agenda-split-week')).toBeNull();
        toggle.click();
        await flush();
        const split = element.shadowRoot.querySelector('c-agenda-split-week');
        expect(split.startDate).toBe('2026-11-30');
        expect(element.shadowRoot.querySelector('.agenda-fullcalendar').hidden).toBe(true);
        split.dispatchEvent(new CustomEvent('activityselect', { detail: { id: 'A1' } }));
        await flush();
        expect(element.shadowRoot.querySelector('[name="title"]').value).toBe('Visita de varios días');
        element.shadowRoot.querySelector('.activity-modal-close').click();
        await flush();
        const requestsBeforeToggle = getAgendaActivities.mock.calls.length;
        expect(toggle.getAttribute('aria-checked')).toBe('true');
        toggle.click();
        await flush();
        expect(element.shadowRoot.querySelector('c-agenda-split-week')).toBeNull();
        expect(element.shadowRoot.querySelector('.agenda-fullcalendar').hidden).toBe(false);
        expect(toggle.getAttribute('aria-checked')).toBe('false');
        expect(calendar.changeView).toHaveBeenCalledTimes(1);
        expect(getAgendaActivities).toHaveBeenCalledTimes(requestsBeforeToggle);
        toggle.click();
        await flush();
        expect(element.shadowRoot.querySelector('c-agenda-split-week').startDate).toBe('2026-11-30');
        expect(element.shadowRoot.querySelector('.agenda-fullcalendar').hidden).toBe(true);
        element.shadowRoot.querySelector('[data-view="dayGridMonth"]').click();
        await flush();
        expect(element.shadowRoot.querySelector('[role="switch"]')).toBeNull();
        const rendered = calendar.addEventSource.mock.calls.at(-1)[0];
        expect(rendered).toHaveLength(3);
        options.eventClick({ event: rendered[1], jsEvent: { preventDefault: jest.fn() } });
        await flush();
        expect(element.shadowRoot.querySelector('[name="title"]').value).toBe('Visita de varios días');
    });

    it.each(['dayGridMonth', 'timeGridWeek'])('abre el detalle desde +X más en %s aunque Salesforce retargetee el mousedown y retira los listeners al desmontar', async viewType => {
        const today = new Date();
        const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        getCurrentUser.mockResolvedValue({ Id: '005test', Name: 'Ejecutivo Prueba' });
        getAgendaActivities.mockResolvedValue(Array.from({ length: 4 }, (_, i) => ({
            Id: `activity-${i}`, Name: `ACT-${i}`, Titulo__c: `Visita ${i}`,
            Ejecutivo__c: 'Ejecutivo Prueba', Tipo_de_actividad__c: 'Visita',
            Fecha__c: date, Estatus__c: 'Programada', Prospecto__c: 'Prospecto prueba',
            Notas__c: `Notas ${i}`
        })));
        global.FullCalendar = { Calendar: jest.fn().mockImplementation(() => ({
            render: jest.fn(), destroy: jest.fn(), updateSize: jest.fn(),
            removeAllEvents: jest.fn(), addEventSource: jest.fn()
        })) };
        let documentMouseDown;
        try {
            const element = createElement('c-agenda-calendar', { is: AgendaCalendar });
            document.body.appendChild(element);
            await flush();
            const options = global.FullCalendar.Calendar.mock.calls[0][1];
            expect(options.moreLinkContent({ num: 1 })).toBe('+1 más');
            const popover = document.createElement('div');
            popover.className = 'fc-popover fc-more-popover';
            const close = document.createElement('span');
            close.className = 'fc-popover-close';
            const closePopover = jest.fn(() => popover.remove());
            close.addEventListener('click', closePopover);
            const eventElement = document.createElement('a');
            eventElement.className = 'fc-event';
            const label = document.createElement('span');
            label.textContent = 'Visita 3';
            eventElement.appendChild(label);
            popover.append(close, eventElement);
            element.shadowRoot.querySelector('.agenda-fullcalendar').appendChild(popover);
            const information = {
                el: eventElement, view: { type: viewType },
                event: { id: 'activity-3', title: 'Visita 3', extendedProps: {} }
            };
            // A second mount must not attach duplicate listeners.
            options.eventDidMount(information);
            options.eventDidMount(information);
            documentMouseDown = jest.fn(event => {
                if (!popover.contains(event.composedPath()[0])) popover.remove();
            });
            document.addEventListener('mousedown', documentMouseDown);
            const mouseDown = new MouseEvent('mousedown', { bubbles: true, composed: true });
            const internalPath = mouseDown.composedPath.bind(mouseDown);
            Object.defineProperty(mouseDown, 'composedPath', {
                value: () => (mouseDown.currentTarget === document
                    ? [element, document, window]
                    : internalPath())
            });
            label.dispatchEvent(mouseDown);
            expect(documentMouseDown).not.toHaveBeenCalled();
            expect(popover.isConnected).toBe(true);
            label.click();
            await flush();
            expect(closePopover).toHaveBeenCalledTimes(1);
            expect(element.shadowRoot.querySelector('.activity-modal h2').textContent).toContain('Detalle de actividad');
            expect(element.shadowRoot.querySelector('[name="title"]').value).toBe('Visita 3');
            expect(element.shadowRoot.textContent).toContain('ACT-3');
            element.shadowRoot.querySelector('.activity-modal-close').click();
            await flush();
            options.eventWillUnmount(information);
            label.click();
            await flush();
            expect(element.shadowRoot.querySelector('.activity-modal')).toBeNull();
        } finally {
            document.removeEventListener('mousedown', documentMouseDown);
            document.body.replaceChildren();
            jest.resetAllMocks();
            delete global.FullCalendar;
        }
    });
});

const flushTimers = () => jest.advanceTimersByTimeAsync(0);
async function openDetail(date, followUp = false, activity = 'Visita', status = 'Programada') {
    getAgendaActivities.mockResolvedValue([{
        Id: 'activity-test', Name: 'ACT-test', Titulo__c: 'Cita comercial',
        Ejecutivo__c: 'Ejecutivo Prueba', Tipo_de_actividad__c: activity,
        Fecha__c: date, Estatus__c: status, Seguimiento__c: followUp,
        Prospecto__c: 'Prospecto prueba'
    }]);
    const element = createElement('c-agenda-calendar', { is: AgendaCalendar });
    document.body.appendChild(element);
    await flushTimers();
    element.shadowRoot.querySelector('[data-section="activities"]').click();
    await flushTimers();
    if (activity === 'Vacaciones') {
        expect(element.shadowRoot.querySelector('.activity-subject-button')).toBeNull();
        element.shadowRoot.querySelector('[data-filter="Todas"]').click();
        await flushTimers();
    }
    element.shadowRoot.querySelector('.activity-subject-button').click();
    await flushTimers();
    return element;
}

describe('SaFo-67: completar a partir de la fecha programada', () => {
    beforeEach(() => {
        // UTC is already December 9, but the Salesforce user's day is still December 8.
        jest.useFakeTimers().setSystemTime(new Date('2026-12-09T00:30:00Z'));
        getCurrentUser.mockResolvedValue({ Id: '005test', Name: 'Ejecutivo Prueba' });
        completeAgendaActivity.mockResolvedValue();
        global.FullCalendar = { Calendar: jest.fn().mockImplementation(() => ({
            render: jest.fn(), destroy: jest.fn(), getDate: () => new Date(),
            removeAllEvents: jest.fn(), addEventSource: jest.fn(), updateSize: jest.fn()
        })) };
    });
    afterEach(() => {
        while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
        delete global.FullCalendar;
        jest.clearAllMocks();
        jest.useRealTimers();
    });

    it('muestra Completar opaco y deshabilitado para mañana, con tooltip y las otras acciones habilitadas', async () => {
        for (const followUp of [false, true]) {
            const element = await openDetail('2026-12-09', followUp);
            const button = element.shadowRoot.querySelector('.activity-complete-button');
            expect(button).not.toBeNull();
            expect(button.disabled).toBe(true);
            expect(button.parentElement.title).toBe('No puedes completar la actividad hasta la fecha programada.');
            expect(button.parentElement.tabIndex).toBe(0);
            expect(element.shadowRoot.querySelector('.activity-reschedule-button').disabled).toBe(false);
            expect(element.shadowRoot.querySelector('.activity-cancel-header-button').disabled).toBe(false);
            button.dispatchEvent(new MouseEvent('click'));
            await flushTimers();
            expect(completeAgendaActivity).not.toHaveBeenCalled();
            expect(element.shadowRoot.querySelector('.follow-up-completion-form')).toBeNull();
            document.body.removeChild(element);
        }
    });

    it('permite completar hoy usando el día de Salesforce y no la fecha UTC', async () => {
        const element = await openDetail('2026-12-08');
        const button = element.shadowRoot.querySelector('.activity-complete-button');
        expect(button.disabled).toBe(false);
        button.click();
        await flushTimers();
        expect(completeAgendaActivity).toHaveBeenCalledWith('activity-test', null);
    });

    it('presenta vacaciones sin estatus y sin completar, conservando reagendar y cancelar', async () => {
        const element = await openDetail('2026-12-07', false, 'Vacaciones');
        const pill = element.shadowRoot.querySelector('.activity-status-pill');
        expect(pill.textContent).toBe('Sin estatus');
        expect(pill.classList.contains('is-programmed')).toBe(false);
        expect(element.shadowRoot.querySelector('.activity-follow-up-pill')).toBeNull();
        expect(element.shadowRoot.querySelector('.activity-status-badge.is-neutral').textContent.trim()).toBe('Sin estatus');
        const button = element.shadowRoot.querySelector('.activity-complete-button');
        expect(button.disabled).toBe(true);
        expect(button.parentElement.title).toContain('Las vacaciones no requieren completarse');
        expect(element.shadowRoot.querySelector('.activity-reschedule-button').disabled).toBe(false);
        expect(element.shadowRoot.querySelector('.activity-cancel-header-button').disabled).toBe(false);
        button.dispatchEvent(new MouseEvent('click'));
        await flushTimers();
        expect(completeAgendaActivity).not.toHaveBeenCalled();
    });

    it('conserva el estado real de unas vacaciones canceladas o reagendadas', async () => {
        for (const status of ['Cancelada', 'Reagendada']) {
            const element = await openDetail('2026-12-07', false, 'Vacaciones', status);
            expect(element.shadowRoot.querySelector('.activity-status-pill').textContent).toBe(status);
            expect(element.shadowRoot.querySelector('.activity-status-badge').textContent.trim()).toBe(status);
            expect(element.shadowRoot.querySelector('.activity-complete-button')).toBeNull();
            document.body.removeChild(element);
        }
    });

    it('permite completar una cita vencida conservando el resumen de seguimiento', async () => {
        const element = await openDetail('2026-12-07', true);
        element.shadowRoot.querySelector('.activity-complete-button').click();
        await flushTimers();
        const input = element.shadowRoot.querySelector('[data-element="follow-up-resolution"]');
        input.value = 'Acuerdos concluidos.';
        input.dispatchEvent(new CustomEvent('input'));
        await flushTimers();
        expect(element.shadowRoot.querySelector('.follow-up-completion-form button[type="submit"]').disabled).toBe(false);
        element.shadowRoot.querySelector('.follow-up-completion-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await flushTimers();
        expect(completeAgendaActivity).toHaveBeenCalledWith('activity-test', 'Acuerdos concluidos.');
    });
});

const change = (element, name, value) => {
    const input = field(element, name);
    if (input.type === 'checkbox') input.checked = value;
    else input.value = value;
    input.dispatchEvent(new CustomEvent('change'));
};
async function mount() {
    const element = createElement('c-agenda-calendar', { is: AgendaCalendar });
    document.body.appendChild(element);
    await flushTimers();
    return element;
}
async function newOtherActivity() {
    const element = await mount();
    element.shadowRoot.querySelector('[data-section="activities"]').click();
    await flushTimers();
    element.shadowRoot.querySelector('.new-activity-button').click();
    await flushTimers();
    element.shadowRoot.querySelector('[data-type="other"]').click();
    await flushTimers();
    change(element, 'title', 'Actividad con horario');
    return element;
}
const submit = element => element.shadowRoot.querySelector('.activity-form')
    .dispatchEvent(new CustomEvent('submit', { cancelable: true }));

describe('SaFo-67: horarios y aviso personal de vencidas', () => {
    beforeEach(() => {
        jest.useFakeTimers().setSystemTime(new Date('2026-12-11T18:00:00Z'));
        getCurrentUser.mockResolvedValue({ Id: '005test', Name: 'Ejecutivo Prueba' });
        getAgendaActivities.mockResolvedValue([]);
        getOverdueActivities.mockResolvedValue({ total: 0, records: [] });
        createAgendaActivity.mockResolvedValue('created');
        global.FullCalendar = { Calendar: jest.fn().mockImplementation(() => ({
            render: jest.fn(), destroy: jest.fn(), getDate: () => new Date(),
            removeAllEvents: jest.fn(), addEventSource: jest.fn(), updateSize: jest.fn()
        })) };
    });
    afterEach(() => {
        while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
        delete global.FullCalendar;
        jest.resetAllMocks();
        jest.useRealTimers();
    });
    it('pagina vencidas de otros meses y abre su detalle con el horario de Salesforce', async () => {
        const overdueRecord = { Id: 'past', Name: 'ACT-past', Titulo__c: 'Visita vencida',
            Tipo_de_actividad__c: 'Visita', Estatus__c: 'Programada', Fecha__c: '2026-11-10',
            Ejecutivo__c: 'Ejecutivo Prueba', Inicio__c: '2026-11-10T15:15:00Z', Fin__c: '2026-11-10T16:45:00Z' };
        getOverdueActivities.mockResolvedValueOnce({ total: 2, records: [overdueRecord] })
            .mockResolvedValueOnce({ total: 2, records: [{ ...overdueRecord, Id: 'past2' }] });
        const element = await mount();
        const notice = element.shadowRoot.querySelector('.overdue-notice');
        expect(notice.textContent.trim()).toBe('Tienes 2 actividades sin completar');
        notice.click();
        await flushTimers();
        element.shadowRoot.querySelector('.overdue-more').click();
        await flushTimers();
        expect(getOverdueActivities).toHaveBeenLastCalledWith({ afterDate: '2026-11-10', afterId: 'past' });
        expect(element.shadowRoot.querySelectorAll('.overdue-item')).toHaveLength(2);
        expect(element.shadowRoot.querySelector('.overdue-more')).toBeNull();
        notice.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flushTimers();
        expect(element.shadowRoot.querySelector('.overdue-popover')).toBeNull();
        notice.click();
        await flushTimers();
        element.shadowRoot.querySelector('.overdue-item').click();
        await flushTimers();
        expect(element.shadowRoot.querySelector('.activity-modal h2').textContent.trim()).toBe('Detalle de actividad');
        expect(field(element, 'startTime').value).toBe('09:15');
        expect(field(element, 'endTime').value).toBe('10:45');
        expect(field(element, 'startTime').readOnly).toBe(true);
        expect(element.shadowRoot.querySelector('.overdue-popover')).toBeNull();
    });
    it('rechaza horario incompleto o invertido y guarda inicio y fin válidos', async () => {
        const element = await newOtherActivity();
        const rows = element.shadowRoot.querySelectorAll('.activity-schedule-row');
        expect(rows).toHaveLength(2);
        expect(rows[0].querySelector('input').name).toBe('startDate');
        expect(rows[0].querySelector('lightning-input').name).toBe('startTime');
        expect(rows[1].querySelector('input').name).toBe('endDate');
        expect(rows[1].querySelector('lightning-input').name).toBe('endTime');
        expect(element.shadowRoot.querySelector('.activity-schedule').textContent).not.toContain('Zona horaria');
        submit(element);
        await flushTimers();
        expect(createAgendaActivity).not.toHaveBeenCalled();
        change(element, 'startTime', '12:00');
        change(element, 'endTime', '11:00');
        await flushTimers();
        submit(element);
        await flushTimers();
        expect(createAgendaActivity).not.toHaveBeenCalled();
        change(element, 'startTime', '12:00:00.000');
        change(element, 'endTime', '13:30:00.000');
        await flushTimers();
        const start = field(element, 'startTime');
        expect(start.tagName).toBe('LIGHTNING-INPUT');
        expect(start.timeStyle).toBe('short');
        start.reportValidity = jest.fn(() => false);
        submit(element);
        await flushTimers();
        expect(createAgendaActivity).not.toHaveBeenCalled();
        start.reportValidity.mockReturnValue(true);
        submit(element);
        await flushTimers();
        expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({
            date: '2026-12-11', endDate: '2026-12-11', startTime: '12:00', endTime: '13:30', allDay: false
        }));
    });
    it('permite un evento de varios días sin horas al seleccionar Todo el día', async () => {
        const element = await newOtherActivity();
        change(element, 'allDay', true);
        change(element, 'endDate', '2026-12-15');
        await flushTimers();
        expect(element.shadowRoot.querySelector('[name="startTime"]')).toBeNull();
        submit(element);
        await flushTimers();
        expect(createAgendaActivity).toHaveBeenCalledWith(expect.objectContaining({
            date: '2026-12-11', endDate: '2026-12-15', allDay: true, isOtherActivity: true
        }));
    });
});
