import { LightningElement, api } from 'lwc';
import userTimeZone from '@salesforce/i18n/timeZone';
import { getAgendaActivityDetail } from 'c/agendaServices';
import { resolveMexicanState } from 'c/agendaUtils';

export default class VisitLogActivityModal extends LightningElement {
    timeZone = userTimeZone;
    @api activityId;

    isLoading = true;
    errorMessage = '';
    activity = {};

    connectedCallback() {
        this.loadActivityDetail();
    }

    get hasExceptionJustification() {
        return Boolean(this.activity.exceptionJustification);
    }

    get hasRecordJustification() {
        return Boolean(this.activity.recordJustification);
    }

    get hasOriginalActivity() {
        return Boolean(this.activity.originalFolio);
    }

    get showFrequencyIndicator() {
        return ['Llamada', 'Visitas urgentes'].includes(
            this.activity.activityType
        );
    }

    async loadActivityDetail() {
        this.isLoading = true;
        this.errorMessage = '';

        try {
            const record = await getAgendaActivityDetail(this.activityId);

            this.activity = this.mapActivityDetail(record);
        } catch (error) {
            this.errorMessage = error?.message ||
                'No fue posible cargar el detalle de la actividad.';
        } finally {
            this.isLoading = false;
        }
    }

    mapActivityDetail(record) {
        const branchName = record?.Sucursal__r?.Name || record?.manualBranchName || '';
        const clientName = record?.Cliente__r?.Name || '';
        const isClientActivity = Boolean(record?.Cliente__c || record?.Sucursal__c);
        const prospectName = record?.Prospecto__c || '';

        return {
            title: record?.Titulo__c || '',
            activityType: record?.Tipo_de_actividad__c || 'Actividad',
            executiveName: record?.Ejecutivo__c || '',
            dateValue: record?.Fecha__c || '',
            hasSchedule: Boolean(record?.Inicio__c && record?.Fin__c),
            startsAt: record?.Inicio__c,
            endsAt: record?.Todo_el_dia__c && record?.Fin__c
                ? new Date(new Date(record.Fin__c).getTime() - 1).toISOString() : record?.Fin__c,
            allDay: record?.Todo_el_dia__c === true,
            relationshipLabel: isClientActivity ? 'Cliente' : 'Prospecto',
            relationshipName: isClientActivity ? clientName : prospectName,
            branchName,
            state: resolveMexicanState(record?.Estado__c),
            city: record?.Ciudad__c || '',
            followUp: record?.Seguimiento__c === true,
            exceptionJustification:
                record?.Justificacion_de_excepcion__c || '',
            notes: record?.Notas__c || '',
            folio: record?.Name || '',
            status: record?.Estatus__c || '',
            recordJustification: record?.Justificacion__c || '',
            originalFolio: record?.Actividad_Original__r?.Name || '',
            frequencyLabel: record?.Cuenta_para_frecuencia__c
                ? 'Sí'
                : 'No'
        };
    }

    handleClose() {
        this.dispatchEvent(new CustomEvent('close'));
    }

    handleRetry() {
        this.loadActivityDetail();
    }
}
