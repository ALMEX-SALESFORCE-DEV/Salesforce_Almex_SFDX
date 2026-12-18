import { LightningElement } from 'lwc';
import getCurrentUser from '@salesforce/apex/ALMEX_AgendaDataController.getCurrentUser';
import getOverdueActivities from '@salesforce/apex/ALMEX_AgendaDataController.getOverdueActivities';
import sessionUserId from '@salesforce/user/Id';
import userTimeZone from '@salesforce/i18n/timeZone';
import { loadScript, loadStyle } from 'lightning/platformResourceLoader';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import {
    createAgendaActivity,
    completeAgendaActivity,
    updateAgendaActivityDetails,
    cancelAgendaActivity,
    rescheduleAgendaActivity,
    getAgendaActivities,
    searchActivityClients,
    getActivityClientBranches,
    searchAssignedProspects
} from 'c/agendaServices';
import {
    buildExecutivePalette,
    normalizeAgendaSearchText,
    resolveMexicanState
} from 'c/agendaUtils';
import { appendAgendaDictation, hasAgendaText } from 'c/agendaUtils';
import agendaCalendarStyles from '@salesforce/resourceUrl/agendaCalendarStyles';
import fullCalendarResource from '@salesforce/resourceUrl/fullCalendar';
import { loadAgendaLocationCatalog } from './agendaLocations';
import { calendarWallTime, projectCalendarEvents, weekScrollMinute } from './agendaCalendarViews';

const NOTES_MAX_LENGTH = 32768;
const ACTION_JUSTIFICATION_MAX_LENGTH = 32768;
const EXCEPTION_JUSTIFICATION_MAX_LENGTH = 32768;
const NOTES_SPEECH_LANGUAGE = 'es-MX';

export default class AgendaCalendar extends LightningElement {
    calendarView = 'dayGridMonth';
    weekPresentation = 'combined';
    calendarNeedsSizeUpdate = false;
    get isSplitWeekSelected() { return this.weekPresentation === 'split'; }
    get showSplitWeek() { return this.isWeekView && this.isSplitWeekSelected; }
    get weekSwitchClass() { return `week-presentation-switch${this.isSplitWeekSelected ? ' is-on' : ''}`; }
    handleWeekPresentationToggle() {
        this.weekPresentation = this.isSplitWeekSelected ? 'combined' : 'split';
        this.calendarNeedsSizeUpdate = true;
        this.focusWeek(this.calendarDisplayEvents);
    }
    calendarRange;
    miniFocus = calendarWallTime(new Date(), userTimeZone).slice(0, 10);
    miniPage = this.miniFocus;

    get miniFirstDay() {
        return this.isWeekView && this.calendarRange?.start
            ? new Date(this.calendarRange.start).getUTCDay() : 0;
    }
    get miniLabels() {
        const labels = ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá'];
        return labels.slice(this.miniFirstDay).concat(labels.slice(0, this.miniFirstDay));
    }
    get miniTitle() {
        return new Date(this.miniPage).toLocaleDateString('es-MX', {
            month: 'long', year: 'numeric', timeZone: 'UTC'
        });
    }
    get miniDays() {
        const start = new Date(this.miniPage.slice(0, 7) + '-01T00:00:00Z');
        const offset = (start.getUTCDay() + 7 - this.miniFirstDay) % 7;
        const today = calendarWallTime(new Date(), userTimeZone).slice(0, 10);
        return Array.from({ length: 42 }, (_, i) => {
            const day = new Date(start);
            day.setUTCDate(1 + i - offset);
            const date = day.toISOString().slice(0, 10);
            const selected = date === this.miniFocus;
            const style = selected ? 'selected' : date === today ? 'today' :
                day.getUTCMonth() !== start.getUTCMonth() ? 'outside' : '';
            return { date, selected, style, number: day.getUTCDate() };
        });
    }
    browseMini(event) {
        const page = new Date(this.miniPage);
        page.setUTCMonth(page.getUTCMonth() + Number(event.currentTarget.dataset.step), 1);
        this.miniPage = page.toISOString().slice(0, 10);
    }
    selectMiniDay(event) {
        const date = event.currentTarget.dataset.date;
        if (!this.calendar) return;
        if (this.isWeekView) {
            this.goToCalendarDay(date);
        } else {
            this.miniFocus = date;
            this.miniPage = date;
            this.calendarView = 'timeGridWeek';
            this.calendar.changeView(this.calendarView, date);
            this.applyCalendarFilters();
        }
        this.calendarNeedsSizeUpdate = true;
    }
    handleToday() {
        this.goToCalendarDay(calendarWallTime(new Date(), userTimeZone).slice(0, 10));
    }
    goToCalendarDay(date) {
        this.miniPage = date;
        this.miniFocus = date;
        this.calendar?.gotoDate(date);
    }
    highlightWeekDay() {
        if (!this.isWeekView || this.showSplitWeek) return;
        this.template.querySelectorAll('.agenda-fullcalendar .fc-col-header-cell[data-date]').forEach(cell => {
            cell.classList.toggle('agenda-selected-date', cell.dataset.date === this.miniFocus);
        });
    }
    calendarRequest = 0;
    get isMonthView() { return this.calendarView === 'dayGridMonth'; }
    get isWeekView() { return this.calendarView === 'timeGridWeek'; }
    get monthViewClass() { return `calendar-view-button${this.isMonthView ? ' is-active' : ''}`; }
    get weekViewClass() { return `calendar-view-button${this.isWeekView ? ' is-active' : ''}`; }
    get splitWeekStart() { return this.calendarRange?.start; }
    get splitWeekFallbackName() {
        return this.calendarFilters.executive.length ? this.calendarFilters.executive.join(', ') : this.currentUserName;
    }
    handleSplitActivitySelect(event) { this.openLoadedActivityDetail(event.detail.id); }
    handleSplitDatePick(event) { this.openActivityModal(event.detail.date); }
    get calendarDisplayEvents() {
        return projectCalendarEvents(this.calendarEvents, this.calendarView, userTimeZone, this.calendarRange);
    }
    handleCalendarViewChange(event) {
        const view = event.currentTarget.dataset.view;
        if (!['dayGridMonth', 'timeGridWeek'].includes(view) || view === this.calendarView) return;
        this.calendarView = view;
        this.calendar?.changeView(view);
        this.applyCalendarFilters();
    }
    overdueEvents = [];
    overdueTotal = 0;
    isOverdueListOpen = false;
    isLoadingOverdue = false;

    get hasOverdueActivities() { return this.overdueTotal > 0; }
    get overdueNoticeLabel() {
        return `Tienes ${this.overdueTotal} ${this.overdueTotal === 1 ? 'actividad sin completar' : 'actividades sin completar'}`;
    }
    get hasMoreOverdueActivities() { return this.overdueEvents.length < this.overdueTotal; }
    get overdueRows() {
        return this.overdueEvents.map(event => ({
            id: event.id, title: event.extendedProps.activityTitle,
            description: `${this.formatActivityDate(event.start)} · ${event.extendedProps.activity}`
        }));
    }
    toggleOverdueList(event) {
        event.stopPropagation();
        this.isOverdueListOpen = !this.isOverdueListOpen;
    }
    closeOverdueList() { this.isOverdueListOpen = false; }
    handleOverduePanelClick(event) { event.stopPropagation(); }
    handleOverdueKeydown(event) {
        if (event.key === 'Escape') {
            this.closeOverdueList();
            this.template.querySelector('.overdue-notice')?.focus();
        }
    }
    handleOverdueClick(event) {
        const activity = this.overdueEvents.find(item => item.id === event.currentTarget.dataset.id);
        if (activity) { this.closeOverdueList(); this.populateActivityDetail(activity); }
    }
    async loadOverdueActivities(append = false) {
        if (this.isLoadingOverdue) return;
        this.isLoadingOverdue = true;
        const last = append ? this.overdueEvents[this.overdueEvents.length - 1] : null;
        try {
            const response = await getOverdueActivities({ afterDate: last?.start || null, afterId: last?.id || null });
            if (!response) return;
            const events = (response.records || []).map(record => this.mapActivityToEvent(record));
            this.overdueEvents = append ? [...this.overdueEvents, ...events] : events;
            this.overdueTotal = response.total || 0;
            if (!this.overdueTotal) this.closeOverdueList();
        } catch {
            this.showToast('Actividades pendientes', 'No fue posible actualizar tus actividades vencidas.', 'error');
        } finally { this.isLoadingOverdue = false; }
    }
    handleMoreOverdue() { this.loadOverdueActivities(true); }

    get showTimedActivityFields() { return !this.activityForm.allDay; }
    get showActivityScheduleFields() { return !this.isViewingActivity || Boolean(this.activityForm.endDate); }
    get activityScheduleZone() { return `Zona horaria: ${userTimeZone}`; }
    schedulePart(value, part, exclusiveEnd = false) {
        if (!value) return '';
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: userTimeZone, year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        }).formatToParts(new Date(value));
        const get = type => parts.find(item => item.type === type).value;
        if (part === 'time') return `${get('hour')}:${get('minute')}`;
        const date = `${get('year')}-${get('month')}-${get('day')}`;
        if (!exclusiveEnd) return date;
        const previousDay = new Date(`${date}T12:00:00Z`);
        previousDay.setUTCDate(previousDay.getUTCDate() - 1);
        return previousDay.toISOString().slice(0, 10);
    }
    // =========================================================
    // INTERFACES CONFIGURABLES
    // Cambia cualquiera de estos valores a false para ocultar
    // la propuesta correspondiente sin borrar HTML, JS o CSS.
    // =========================================================
    enableFollowUpCompletionInterface = true;
    enableCallReplacementInterface = true;
    enableNotesSpeechRecognition = true;

    calendar;
    calendarResizeObserver;
    calendarResizeFrame;
    popoverActivityHandlers = new WeakMap();
    activityModalViewportListeners;
    libraryLoaded = false;
    currentMonthDate = '';

    selectedBranchId = '';
    assignedBranches = [];
    branchSearch = '';
    isBranchDropdownOpen = false;
    activeBranchIndex = -1;
    isLoadingBranches = false;
    branchLoadRequest = 0;
    branchLoadError = '';

    selectedClientId = '';
    clientSearch = '';
    clientResults = [];
    isClientDropdownOpen = false;
    isSearchingClients = false;
    clientSearchError = '';
    clientSearchTimer;
    clientSearchRequest = 0;

    selectedProspectId = '';
    prospectSearch = '';
    prospectResults = [];
    isProspectDropdownOpen = false;
    isSearchingProspects = false;
    prospectSearchError = '';
    prospectSearchTimer;
    prospectSearchRequest = 0;
    locationCatalog = [];
    isLocationCatalogLoading = false;
    locationCatalogError = '';
    locationCatalogLoadPromise;
    prospectStateSearch = '';
    prospectCitySearch = '';
    openLocationField = '';
    activeLocationIndex = -1;

    calendarTitle = '';
    totalActivities = 0;

    activeCalendarSection = 'calendar';
    myActivityEvents = [];
    myActivityStatusFilter = 'Programada';
    myActivityPeriodFilter = 'month';
    isLoadingMyActivities = false;
    myActivitiesRequest = 0;

    isActivityModalOpen = false;
    isSavingActivity = false;
    activityTargetType = 'client';

    notesSpeechRecognition;
    notesSpeechRecognitionSupported = false;
    isDictatingNotes = false;
    isStoppingNotesDictation = false;
    notesDictationStatus = '';
    notesBeforeDictation = '';
    notesDictationHadError = false;
    notesDictationHasText = false;
    speechDictationTarget = 'notes';

    currentUserId = sessionUserId;
    currentUserName = '';
    currentUserRequest;
    currentUserExecutiveAliases = [];
    isViewingActivity = false;
    selectedActivityId = '';
    activityAction = '';
    isProcessingActivityAction = false;
    isUpdatingActivityDetails = false;

    activityActionForm = {
        newDate: '',
        justification: ''
    };
    followUpCompletionSummary = '';

    executives = [];
    calendarExecutives = [];
    executivePalettes = {};
    calendarEvents = [];
    allCalendarEvents = [];
    calendarFilters = { executive: [], client: [], branch: [], state: [], followUp: '' };
    calendarPalette;
    activityForm = this.getEmptyActivityForm();

    boundDocumentClickHandler =
        event => this.handleDocumentClick(event);

    constructor() {
        super();

        this.calendarPalette = buildExecutivePalette('Sin ejecutivo');
    }

    connectedCallback() {
        this.detectNotesSpeechRecognitionSupport();

        document.addEventListener(
            'click',
            this.boundDocumentClickHandler
        );

        this.loadCurrentUser();
        this.loadCurrentMonthActivities();
    }

    getEmptyActivityForm() {
        return {
            title: '',
            activity: '',
            executive: this.currentUserId || '',
            startDate: '',
            startTime: '',
            endDate: '',
            endTime: '',
            allDay: false,
            state: '',
            city: '',
            client: '',
            clientId: '',
            prospect: '',
            prospectId: '',
            prospectCompany: '',
            branchId: '',
            branchName: '',
            callReplacement: '',
            callExceptionReason: '',
            exceptionJustification: '',
            countsTowardFrequency: false,
            followUp: false,
            notes: '',
            folio: '',
            status: 'Programada',
            justification: '',
            originalId: '',
            originalFolio: ''
        };
    }

    get minimumActivityDate() {
        const today = new Date();
        const year = today.getFullYear();
        const month = String(today.getMonth() + 1).padStart(2, '0');
        const day = String(today.getDate()).padStart(2, '0');

        return `${year}-${month}-${day}`;
    }

    getExecutivePalette(executiveName) {
        if (!this.executivePalettes[executiveName]) {
            this.executivePalettes[executiveName] =
                buildExecutivePalette(executiveName);
        }

        return this.executivePalettes[executiveName];
    }

    buildCurrentUserExecutiveAliases(currentUser) {
        // Compatibilidad con registros históricos guardados como
        // primer nombre + primer apellido.
        const firstGivenName = String(currentUser?.FirstName || '')
            .trim()
            .split(/\s+/)[0];
        const firstLastName = String(currentUser?.LastName || '')
            .trim()
            .split(/\s+/)[0];
        const abbreviatedName = firstGivenName && firstLastName
            ? `${firstGivenName} ${firstLastName}`
            : '';

        return [
            ...new Set(
                [currentUser?.Name, abbreviatedName]
                    .map(name => normalizeAgendaSearchText(name))
                    .filter(Boolean)
            )
        ];
    }

    isCurrentUserExecutive(executiveName) {
        const normalizedExecutiveName =
            normalizeAgendaSearchText(executiveName);

        return this.currentUserExecutiveAliases.includes(
            normalizedExecutiveName
        );
    }

    loadCurrentUser() {
        if (this.currentUserRequest) {
            return this.currentUserRequest;
        }
        this.currentUserRequest = this.fetchCurrentUser();
        return this.currentUserRequest;
    }

    async fetchCurrentUser() {
        try {
            const currentUser = await getCurrentUser();

            // Nunca tomar la identidad de una respuesta de otra sesión,
            // incluso si el contenedor móvil conserva datos anteriores.
            if (!sessionUserId || !currentUser?.Name ||
                String(currentUser?.Id || '').slice(0, 15) !== String(sessionUserId).slice(0, 15)) {
                throw new Error('La identidad recibida no coincide con tu sesión. Actualiza Agendas e inténtalo de nuevo.');
            }

            this.currentUserId = currentUser.Id;
            this.currentUserName = currentUser.Name;
            this.currentUserExecutiveAliases =
                this.buildCurrentUserExecutiveAliases(currentUser);
            this.calendarPalette = this.getExecutivePalette(currentUser.Name);

            this.executives = [
                {
                    id: currentUser.Id,
                    name: currentUser.Name,
                    dotStyle: `background-color: ${this.calendarPalette.dotColor};`
                }
            ];

            if (!this.isViewingActivity) {
                this.activityForm = {
                    ...this.activityForm,
                    executive: currentUser.Id
                };
            }
            return true;
        } catch (error) {
            this.currentUserName = '';
            this.currentUserExecutiveAliases = [];
            this.executives = [];
            console.error('Error obteniendo usuario:', error);

            this.showToast(
                'Error',
                error?.message || 'No fue posible obtener el usuario actual.',
                'error'
            );
            return false;
        } finally {
            this.currentUserRequest = undefined;
        }
    }

    async loadCurrentMonthActivities(referenceDate = new Date()) {
        const request = ++this.calendarRequest;
        this.loadOverdueActivities();
        const year = this.calendarRange ? referenceDate.getUTCFullYear() : referenceDate.getFullYear();
        const month = String((this.calendarRange ? referenceDate.getUTCMonth() : referenceDate.getMonth()) + 1).padStart(2, '0');
        const monthDate = `${year}-${month}-01`;

        this.currentMonthDate = monthDate;
        this.dispatchEvent(new CustomEvent('monthchange', {
            detail: { monthDate }
        }));

        try {
            const records = await getAgendaActivities(monthDate, this.calendarRange);
            if (request !== this.calendarRequest) return;

            this.allCalendarEvents = records.map(record =>
                this.mapActivityToEvent(record)
            );

            // Conserva los filtros que ya estaban seleccionados.
            this.applyCalendarFilters();

        } catch (error) {
            if (request !== this.calendarRequest) return;
            console.error('Error cargando actividades:', error);

            this.showToast(
                'Error',
                'No fue posible cargar las actividades.',
                'error'
            );
        }
    }

    async loadMyActivities() {
        const requestId = ++this.myActivitiesRequest;
        this.isLoadingMyActivities = true;

        try {
            if (!this.currentUserName) {
                await this.loadCurrentUser();
            }

            const today = new Date();
            const year = today.getFullYear();
            const month = String(today.getMonth() + 1).padStart(2, '0');
            const records = await getAgendaActivities(`${year}-${month}-01`);

            if (requestId !== this.myActivitiesRequest) {
                return;
            }

            this.myActivityEvents = records
                .map(record => this.mapActivityToEvent(record))
                .filter(event =>
                    this.isCurrentUserExecutive(
                        event.extendedProps.executiveName
                    )
                );
        } catch (error) {
            if (requestId !== this.myActivitiesRequest) {
                return;
            }

            console.error('Error cargando mis actividades:', error);
            this.myActivityEvents = [];
            this.showToast(
                'Error',
                'No fue posible consultar tus actividades.',
                'error'
            );
        } finally {
            if (requestId === this.myActivitiesRequest) {
                this.isLoadingMyActivities = false;
            }
        }
    }

    async handleCalendarSectionSelect(event) {
        const section = event.currentTarget.dataset.section;

        if (!['calendar', 'activities'].includes(section)) {
            return;
        }

        this.activeCalendarSection = section;

        if (section === 'activities') {
            await this.loadMyActivities();
            return;
        }

        // eslint-disable-next-line @lwc/lwc/no-async-operation -- FullCalendar necesita el contenedor visible antes de medirlo.
        requestAnimationFrame(() => {
            this.calendar?.updateSize();
        });
    }

    get isCalendarSectionSelected() {
        return this.activeCalendarSection === 'calendar';
    }

    get isMyActivitiesSectionSelected() {
        return this.activeCalendarSection === 'activities';
    }

    get isCalendarSectionHidden() {
        return !this.isCalendarSectionSelected;
    }

    get isMyActivitiesSectionHidden() {
        return !this.isMyActivitiesSectionSelected;
    }

    get calendarSectionButtonClass() {
        return this.isCalendarSectionSelected
            ? 'calendar-section-button is-active'
            : 'calendar-section-button';
    }

    get myActivitiesSectionButtonClass() {
        return this.isMyActivitiesSectionSelected
            ? 'calendar-section-button is-active'
            : 'calendar-section-button';
    }

    get multiFilters() {
        const available = this.allCalendarEvents
            .map(event => event.extendedProps)
            .filter(details => !['Cancelada', 'Reagendada'].includes(details.status));
        return [
            ['executive', 'Ejecutivo', item => item.executiveName],
            ['client', 'Cliente', item => item.client],
            ['branch', 'Sucursal / Prospecto', item => item.branchName || item.prospect],
            ['state', 'Estado', item => item.state]
        ].map(([name, label, read]) => {
            const selected = this.calendarFilters[name];
            return {
                name, label, id: 'calendar-filter-' + name,
                placeholder: selected.length ? 'Agregar…' : 'Todos',
                options: this.createFilterOptions(available.map(read).filter(value => !selected.includes(value))),
                tags: selected.map(value => ({ value, remove: `Quitar ${label}: ${value}` }))
            };
        });
    }

    get activityExecutiveOptions() {
        if (!this.isViewingActivity) {
            return this.executives;
        }

        const executiveName = String(
            this.activityForm.executive || ''
        ).trim();

        return executiveName
            ? [{ id: executiveName, name: executiveName }]
            : [{ id: '', name: 'Sin ejecutivo' }];
    }


    get hasSelectedBranch() {
        return Boolean(this.selectedBranchId);
    }

    get hasSelectedProspect() {
        return Boolean(this.selectedProspectId);
    }

    createFilterOptions(values) {
        return [...new Set(values.filter(Boolean))]
            .sort((first, second) =>
                first.localeCompare(second, 'es-MX')
            )
            .map(value => ({
                label: value,
                value
            }));
    }

    handleCalendarFilterChange(event) {
        const { name, value } = event.target;
        if (name === 'followUp') {
            this.calendarFilters = { ...this.calendarFilters, followUp: value };
        } else {
            event.target.value = '';
            const selected = this.calendarFilters[name];
            if (!value || selected.includes(value)) return;
            this.calendarFilters = { ...this.calendarFilters, [name]: [...selected, value] };
        }
        this.applyCalendarFilters();
    }

    removeCalendarTag(event) {
        const { name, value } = event.currentTarget.dataset;
        this.calendarFilters = {
            ...this.calendarFilters,
            [name]: this.calendarFilters[name].filter(item => item !== value)
        };
        this.applyCalendarFilters();
        this.template.querySelector(`.calendar-filter-field select[name="${name}"]`)?.focus();
    }

    applyCalendarFilters() {
        const { executive, client, branch, state, followUp } = this.calendarFilters;
        const matches = (values, value) => !values.length || values.includes(value);
        this.calendarEvents = this.allCalendarEvents.filter(({ extendedProps: details }) =>
            !['Cancelada', 'Reagendada'].includes(details.status) &&
            matches(executive, details.executiveName) &&
            matches(client, details.client) &&
            matches(branch, details.branchName || details.prospect) &&
            matches(state, details.state) &&
            (followUp === '' || String(details.followUp) === followUp)
        );
        this.updateCalendarExecutives(this.calendarEvents);
        this.totalActivities = this.calendarEvents.length;

        if (this.calendar) {
            this.calendar.removeAllEvents();
            const events = this.calendarDisplayEvents;
            this.calendar.addEventSource(events);
            this.focusWeek(events);
        }
    }

    focusWeek(events) {
        if (this.weekScrollFrame != null) cancelAnimationFrame(this.weekScrollFrame);
        if (!this.isWeekView || !this.calendarRange) return;
        const minute = weekScrollMinute(events, this.calendarRange);
        // eslint-disable-next-line @lwc/lwc/no-async-operation -- Esperar a que se monte y mida la vista activa.
        this.weekScrollFrame = requestAnimationFrame(() => {
            this.weekScrollFrame = undefined;
            const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'instant' : 'smooth';
            if (this.showSplitWeek) {
                this.template.querySelector('c-agenda-split-week')?.scrollToMinute(minute, behavior);
                return;
            }
            const slots = this.template.querySelector('.agenda-fullcalendar .fc-timegrid-slots');
            const scroller = slots?.closest('.fc-scroller');
            if (scroller && slots.offsetHeight) {
                scroller.scrollTo({ top: slots.offsetHeight * minute / 1440, behavior });
            }
        });
    }

    updateCalendarExecutives(matching) {
        const executiveNames = [
            ...new Set(
                matching
                    .map(event => event.extendedProps.executiveName)
                    .filter(Boolean)
            )
        ];

        this.calendarExecutives = executiveNames.map(name => {
            const palette = this.getExecutivePalette(name);

            return {
                id: name,
                name,
                initials: name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase(),
                dotStyle: `--person-bg:${palette.backgroundColor};--person-text:${palette.textColor};--person-accent:${palette.dotColor}`
            };
        });
    }

    mapActivityToEvent(record) {
        const activityType = record.Tipo_de_actividad__c || 'Actividad';
        const executiveName = record.Ejecutivo__c || '';
        const status = record.Estatus__c || 'Programada';
        const palette = this.getExecutivePalette(executiveName);
        const isClientActivity = Boolean(record.Cliente__c || record.Sucursal__c);
        const client = record.Cliente__r?.Name || '';
        const prospect = record.Prospecto__c || '';
        const activityContent = this.normalizeStoredActivityContent(
            activityType,
            record.Notas__c,
            record.Justificacion_de_excepcion__c
        );

        const statusPrefix =
            status === 'Programada'
                ? ''
                : `[${status}] `;

        return {
            id: record.Id,
            title: `${statusPrefix}${activityType} - ${record.Titulo__c}`,
            start: record.Fecha__c,
            allDay: true,
            display: 'block',
            backgroundColor: palette.backgroundColor,
            borderColor: palette.borderColor,
            textColor: palette.textColor,
            extendedProps: {
                folio: record.Name || '',
                executiveName,
                activityTitle: record.Titulo__c || '',
                activity: activityType,
                startsAt: record.Inicio__c || '',
                endsAt: record.Fin__c || '',
                allDay: record.Todo_el_dia__c === true,
                state: resolveMexicanState(record.Estado__c),
                city: record.Ciudad__c || '',
                client,
                clientId: record.Cliente__c || '',
                prospect,
                partyName: isClientActivity
                    ? client || record.Sucursal__r?.Name || ''
                    : prospect,
                partyType: isClientActivity
                    ? 'Cliente'
                    : prospect
                        ? 'Prospecto'
                        : '',
                branchId: record.Sucursal__c || '',
                branchName: record.Sucursal__r?.Name || record.manualBranchName || '',
                followUp: Boolean(record.Seguimiento__c),
                notes: activityContent.notes,
                exceptionJustification:
                    activityContent.exceptionJustification,
                countsTowardFrequency:
                    Boolean(record.Sucursal__c) && (activityType === 'Visita' ||
                    (
                        activityType === 'Llamada' &&
                        record.Cuenta_para_frecuencia__c === true
                    )),
                status,
                justification: record.Justificacion__c || '',
                originalId: record.Actividad_Original__c || '',
                originalFolio:
                    record.Actividad_Original__r?.Name || '',
                dotColor: palette.dotColor
            }
        };
    }

    async renderedCallback() {
        this.highlightWeekDay();
        if (this.calendarNeedsSizeUpdate) {
            this.calendarNeedsSizeUpdate = false;
            this.calendar?.updateSize();
        }
        this.syncActivityModalViewport();
        // Los textarea nativos usan la propiedad .value, también durante el dictado.
        this.syncNotesInputValue();
        const activitySelect = this.template.querySelector('[data-element="activity-type"]');
        if (activitySelect && activitySelect.value !== this.activityForm.activity) {
            activitySelect.value = this.activityForm.activity || '';
        }
        if (this.showBranchResults && this.activeBranchIndex >= 0) {
            this.template.querySelector('.branch-result.is-active')?.scrollIntoView?.({ block: 'nearest' });
        }

        if (this.isViewingActivity) {
            [
                ['activity-type', this.activityForm.activity],
                [
                    'exception-justification-preview',
                    this.activityForm.exceptionJustification
                ]
            ].forEach(([elementName, savedValue]) => {
                const field = this.template.querySelector(
                    `[data-element="${elementName}"]`
                );
                const normalizedValue = savedValue || '';

                if (field && field.value !== normalizedValue) {
                    field.value = normalizedValue;
                }
            });
        }

        if (this.libraryLoaded) {
            return;
        }

        this.libraryLoaded = true;

        try {
            await loadScript(this,`${fullCalendarResource}/index.global.js`);

            await loadScript(this,`${fullCalendarResource}/es.global.min.js`);

            await loadStyle(this, agendaCalendarStyles);

            this.initializeCalendar();
        } catch (error) {
            this.libraryLoaded = false;

            console.error('Error cargando FullCalendar:',error?.message || error, error);
        }
    }

    initializeCalendar() {
        const container =
            this.template.querySelector(
                '.agenda-fullcalendar'
            );

        const FullCalendarLibrary =
            globalThis.FullCalendar;

        if (!container) {
            console.error(
                'No se encontró .agenda-fullcalendar.'
            );

            return;
        }

        if (!FullCalendarLibrary) {
            console.error(
                'FullCalendar no está disponible.'
            );

            return;
        }

        this.calendar =
            new FullCalendarLibrary.Calendar(
                container,
                {
                    locale: 'es',
                    timeZone: 'UTC',
                    initialDate: calendarWallTime(new Date(), userTimeZone).slice(0, 10),
                    now: () => calendarWallTime(new Date(), userTimeZone),
                    nowIndicator: true,
                    allDayText: 'Todo el día / Sin horario',
                    slotDuration: '00:30:00',
                    scrollTime: '07:00:00',
                    slotLabelFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
                    eventTimeFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
                    // Share horizontal space instead of covering simultaneous activities.
                    views: { timeGridWeek: { firstDay: 1, slotEventOverlap: false, eventMaxStack: 2 } },

                    initialView:
                        this.calendarView,

                    headerToolbar:
                        false,

                    firstDay:
                        0,

                    fixedWeekCount:
                        true,

                    showNonCurrentDates:
                        true,

                    height:
                        '100%',

                    expandRows:
                        true,

                    eventDisplay:
                        'block',

                    displayEventTime:
                        true,

                    dayMaxEvents:
                        3,

                    events:
                        this.calendarDisplayEvents,

                    moreLinkContent:
                        information => {
                            return `+${information.num} más`;
                        },

                    dayCellDidMount: info => this.mountWeekSlots(info),
                    dateClick:
                        information => {
                            // En la cuadrícula horaria, el doble clic abre el formulario.
                            if (information.view?.type === 'timeGridWeek' && !information.allDay) return;
                            this.openActivityModal(
                                information.dateStr.slice(0, 10)
                            );
                        },

                    eventClick:
                        information => {
                            this.handleCalendarActivityClick(information);
                        },

                    datesSet:
                        information => {
                            if (information.startStr && information.endStr) {
                                this.calendarRange = {
                                    start: information.startStr.slice(0, 10),
                                    end: information.endStr.slice(0, 10)
                                };
                                this.loadCurrentMonthActivities(information.view.currentStart);
                            }
                            const focus = this.calendar?.getDate?.() || information.view.currentStart;
                            // Al cambiar de vista, FullCalendar puede devolver el inicio de la semana.
                            const keepSelectedDay = information.view.type === 'timeGridWeek' &&
                                this.miniFocus >= this.calendarRange?.start &&
                                this.miniFocus < this.calendarRange?.end;
                            if (!keepSelectedDay && focus instanceof Date && Number.isFinite(focus.getTime())) {
                                this.miniFocus = focus.toISOString().slice(0, 10);
                            }
                            this.miniPage = this.miniFocus;
                            this.calendarTitle =
                                this.getViewTitle(
                                    information.view
                                );

                            // eslint-disable-next-line @lwc/lwc/no-async-operation -- Medir después del render del nuevo mes.
                            requestAnimationFrame(
                                () => {
                                    this.calendar
                                        ?.updateSize();
                                    this.highlightWeekDay();
                                }
                            );
                        },

                    eventContent:
                        information => {
                            return this
                                .createEventContent(
                                    information
                                );
                        },

                    eventDidMount:
                        information => {
                            this.styleCalendarEvent(
                                information
                            );
                            this.bindPopoverActivity(information);
                        },

                    eventWillUnmount:
                        information => this.unbindPopoverActivity(information.el)
                }
            );

        this.calendar.render();

        // Salesforce puede ocultar la pestaña o cambiar el ancho del contenedor
        // sin emitir un resize de window. Recalcular al recuperar dimensiones.
        if (typeof ResizeObserver === 'function') {
            let previousWidth = 0;
            let previousHeight = 0;
            this.calendarResizeObserver = new ResizeObserver(entries => {
                if (!entries.length) {
                    return;
                }
                const { width, height } = entries[0].contentRect;
                if (width === previousWidth && height === previousHeight) {
                    return;
                }
                previousWidth = width;
                previousHeight = height;
                if (this.calendarResizeFrame != null) {
                    cancelAnimationFrame(this.calendarResizeFrame);
                    this.calendarResizeFrame = undefined;
                }
                if (width > 0 && height > 0) {
                    // eslint-disable-next-line @lwc/lwc/no-async-operation -- Agrupar cambios del ResizeObserver en un solo cuadro.
                    this.calendarResizeFrame = requestAnimationFrame(() => {
                        this.calendarResizeFrame = undefined;
                        this.calendar?.updateSize();
                    });
                }
            });
            this.calendarResizeObserver.observe(container);
        }

        // eslint-disable-next-line @lwc/lwc/no-async-operation -- Ajustar FullCalendar una vez montado.
        requestAnimationFrame(() => {
            this.calendar?.updateSize();
        });
    }

    handleCalendarActivityClick(information) {
        information.jsEvent?.preventDefault();
        if (this.openLoadedActivityDetail(information.event.extendedProps?.activityId || information.event.id)) {
            information.el?.closest('.fc-popover')
                ?.querySelector('.fc-popover-close')?.click();
        }
    }

    bindPopoverActivity(information) {
        const element = information.el;
        if (!element.closest('.fc-popover')) return;
        this.unbindPopoverActivity(element);
        const mousedown = event => {
            event.stopPropagation();
        };
        const click = event => {
            event.stopPropagation();
            this.handleCalendarActivityClick({ ...information, jsEvent: event });
        };
        element.addEventListener('mousedown', mousedown);
        element.addEventListener('click', click);
        this.popoverActivityHandlers.set(element, { mousedown, click });
    }

    unbindPopoverActivity(element) {
        const handlers = this.popoverActivityHandlers.get(element);
        if (!handlers) return;
        element.removeEventListener('mousedown', handlers.mousedown);
        element.removeEventListener('click', handlers.click);
        this.popoverActivityHandlers.delete(element);
    }

    createEventContent(information) {
        if (information.view?.type === 'timeGridWeek') {
            const event = information.event;
            const props = event.extendedProps || {};
            const card = document.createElement('div');
            card.className = 'agenda-week-card';
            if (information.timeText && !event.allDay) {
                const time = document.createElement('span');
                time.className = 'agenda-week-time';
                time.textContent = information.timeText;
                card.appendChild(time);
            }
            const title = document.createElement('strong');
            title.className = 'agenda-week-title';
            title.textContent = props.activityTitle || event.title;
            card.appendChild(title);
            if (props.executiveName) {
                const executive = document.createElement('span');
                executive.className = 'agenda-week-executive';
                executive.textContent = props.executiveName;
                card.appendChild(executive);
            }
            return { domNodes: [card] };
        }
        const calendarEvent =
            information.event;

        const textColor =
            calendarEvent.textColor ||
            this.calendarPalette.textColor;

        const dotColor =
            calendarEvent
                .extendedProps
                .dotColor ||
            this.calendarPalette.dotColor;

        const content =
            document.createElement('div');

        content.className =
            'agenda-event-content';

        content.style.display =
            'flex';

        content.style.alignItems =
            'center';

        content.style.gap =
            '5px';

        content.style.width =
            '100%';

        content.style.minWidth =
            '0';

        content.style.overflow =
            'hidden';

        const dot =
            document.createElement('span');

        dot.className =
            'agenda-event-dot';

        dot.style.width =
            '7px';

        dot.style.height =
            '7px';

        dot.style.display =
            'inline-block';

        dot.style.flex =
            '0 0 7px';

        dot.style.borderRadius =
            '50%';

        dot.style.backgroundColor =
            dotColor;

        const label =
            document.createElement('span');

        label.className =
            'agenda-event-label';

        label.style.minWidth =
            '0';

        label.style.overflow =
            'hidden';

        label.style.color =
            textColor;

        label.style.fontSize =
            '11px';

        label.style.fontWeight =
            '600';

        label.style.lineHeight =
            '16px';

        label.style.textOverflow =
            'ellipsis';

        label.style.whiteSpace =
            'nowrap';

        label.textContent = `${information.timeText ? `${information.timeText} · ` : ''}${calendarEvent.title}`;
        if (information.view?.type === 'timeGridWeek' && !calendarEvent.allDay) {
            label.style.whiteSpace = 'normal';
            content.style.alignItems = 'flex-start';
        }

        content.appendChild(dot);
        content.appendChild(label);

        return {
            domNodes: [content]
        };
    }

    styleCalendarEvent(information) {
        const calendarEvent =
            information.event;

        const element =
            information.el;

        const backgroundColor =
            calendarEvent.backgroundColor ||
            this.calendarPalette.backgroundColor;

        const borderColor =
            calendarEvent.borderColor ||
            this.calendarPalette.borderColor;

        const textColor =
            calendarEvent.textColor ||
            this.calendarPalette.textColor;

        element.style.setProperty(
            'display',
            'block',
            'important'
        );

        element.style.setProperty(
            'padding',
            '2px 6px',
            'important'
        );

        element.style.setProperty(
            'border-left',
            `3px solid ${calendarEvent.extendedProps.dotColor || borderColor}`,
            'important'
        );

        element.style.setProperty(
            'border-radius',
            '6px',
            'important'
        );

        element.style.setProperty(
            'background-color',
            backgroundColor,
            'important'
        );

        element.style.setProperty(
            'background-image',
            'none',
            'important'
        );

        element.style.setProperty(
            'color',
            textColor,
            'important'
        );

        element.style.setProperty(
            'overflow',
            'hidden',
            'important'
        );

        element.style.setProperty(
            'box-sizing',
            'border-box',
            'important'
        );

        element.style.setProperty(
            'text-decoration',
            'none',
            'important'
        );

        element.style.setProperty(
            'cursor',
            'pointer',
            'important'
        );

        if (
            information.view.type
                .startsWith('dayGrid')
        ) {
            element.style.setProperty(
                'margin',
                '2px 5px',
                'important'
            );
        }

        const executiveName =
            calendarEvent
                .extendedProps
                .executiveName;

        element.title =
            executiveName
                ? `${executiveName} - ${calendarEvent.title}`
                : calendarEvent.title;
    }

    getViewTitle(view) {
        if (
            view.type ===
            'dayGridMonth'
        ) {
            const formatter =
                new Intl.DateTimeFormat(
                    'es-MX',
                    {
                        month: 'long',
                        year: 'numeric',
                        timeZone: 'UTC'
                    }
                );

            const title =
                formatter
                    .format(view.currentStart)
                    .replace(' de ', ' ');

            return (
                title.charAt(0)
                    .toUpperCase() +
                title.slice(1)
            );
        }

        return view.title;
    }

    mountWeekSlots({ view, el }) {
        if (view.type !== 'timeGridWeek' || !el.classList.contains('fc-timegrid-col')) return;
        const frame = el.querySelector('.fc-timegrid-col-frame');
        if (!frame || frame.querySelector('.agenda-week-slots')) return;
        // FullCalendar mantiene los eventos y los enlaces +X por encima de esta capa.
        const grid = document.createElement('div');
        grid.className = 'agenda-week-slots';
        const date = el.dataset.date;
        for (let minute = 0; minute < 1440; minute += 30) {
            const slot = document.createElement('span');
            slot.dataset.minute = String(minute);
            slot.title = 'Clic para seleccionar · Doble clic para crear una actividad';
            grid.appendChild(slot);
        }
        grid.addEventListener('click', ({ target }) => {
            if (target.dataset.minute === undefined) return;
            this.template.querySelector('.agenda-week-slots .is-selected')?.classList.remove('is-selected');
            target.classList.add('is-selected');
        });
        grid.addEventListener('dblclick', event => {
            const minute = Number(event.target.dataset.minute);
            if (!Number.isFinite(minute)) return;
            event.preventDefault();
            // La fecha de la columna ya corresponde al horario local de Salesforce.
            const midnight = Date.parse(`${date}T00:00:00Z`);
            const start = new Date(midnight + minute * 60000).toISOString();
            const end = new Date(midnight + (minute + 30) * 60000).toISOString();
            this.openActivityModal(date, start.slice(11, 16), end.slice(0, 10), end.slice(11, 16));
        });
        frame.appendChild(grid);
    }

    async openActivityModal(selectedDate, startTime = '', endDate = selectedDate, endTime = '') {
        if (selectedDate < this.minimumActivityDate) {
            this.showToast(
                'Fecha no disponible',
                'No puedes registrar actividades en una fecha que ya pasó.',
                'warning'
            );

            return;
        }

        // El contenedor móvil puede conservar el componente al cambiar de cuenta.
        // Revalidar en cada apertura, aunque ya exista un nombre cargado.
        const identityReady = await this.loadCurrentUser();
        if (!identityReady) return;

        this.activityForm = {
            ...this.getEmptyActivityForm(),
            executive: this.currentUserId,
            startDate: selectedDate,
            startTime,
            endDate,
            endTime
        };

        this.activityTargetType = 'client';
        this.resetClientSelection();
        this.resetBranchSelection();
        this.resetProspectSelection();

        this.resetProspectLocation();

        this.selectedActivityId = '';
        this.activityAction = '';
        this.isViewingActivity = false;
        this.isActivityModalOpen = true;
    }

    syncActivityModalViewport() {
        if (!this.template.querySelector('.activity-modal')) {
            this.stopActivityModalViewportTracking();
            return;
        }

        if (!this.activityModalViewportListeners) {
            const viewport = window.visualViewport;
            const handler = () => this.updateActivityModalViewport();
            window.addEventListener('resize', handler);
            viewport?.addEventListener('resize', handler);
            viewport?.addEventListener('scroll', handler);
            this.activityModalViewportListeners = { viewport, handler };
        }

        this.updateActivityModalViewport();
    }

    updateActivityModalViewport() {
        const modal = this.template.querySelector('.activity-modal');
        if (!modal) {
            return;
        }

        // El teclado y el zoom pueden reducir/desplazar la ventana visible sin
        // cambiar el viewport de layout. No movemos el scroll del calendario.
        const viewport = window.visualViewport;
        const height = viewport?.height || window.innerHeight;
        const width = viewport?.width || window.innerWidth;
        const top = viewport?.offsetTop || 0;
        const left = viewport?.offsetLeft || 0;
        modal.style.setProperty('--agenda-modal-viewport-height', `${height}px`);
        modal.style.setProperty('--agenda-modal-viewport-width', `${width}px`);
        modal.style.setProperty('--agenda-modal-center-y', `${top + height / 2}px`);
        modal.style.setProperty('--agenda-modal-center-x', `${left + width / 2}px`);
    }

    stopActivityModalViewportTracking() {
        const listeners = this.activityModalViewportListeners;
        if (listeners) {
            window.removeEventListener('resize', listeners.handler);
            listeners.viewport?.removeEventListener('resize', listeners.handler);
            listeners.viewport?.removeEventListener('scroll', listeners.handler);
            this.activityModalViewportListeners = undefined;
        }
    }

    closeActivityModal() {
        this.stopActivityModalViewportTracking();
        this.disposeNotesSpeechRecognition();

        this.isActivityModalOpen = false;
        this.isViewingActivity = false;
        this.selectedActivityId = '';
        this.resetClientSelection();
        this.resetBranchSelection();
        this.resetProspectSelection();
        this.activityAction = '';
        this.isUpdatingActivityDetails = false;

        this.activityActionForm = {
            newDate: '',
            justification: ''
        };
        this.followUpCompletionSummary = '';

        this.activityForm = this.getEmptyActivityForm();
    }

    detectNotesSpeechRecognitionSupport() {
        try {
            this.notesSpeechRecognitionSupported = Boolean(
                window.SpeechRecognition ||
                window.webkitSpeechRecognition
            );
        } catch {
            this.notesSpeechRecognitionSupported = false;
        }

        this.notesDictationStatus = this.notesSpeechRecognitionSupported
            ? ''
            : 'El dictado por voz no est\u00e1 disponible en este navegador.';
    }

    get showNotesSpeechControl() {
        return (
            this.enableNotesSpeechRecognition &&
            !this.isActivityDetailReadOnly
        );
    }

    get showExceptionJustificationSpeechControl() {
        return (
            this.enableNotesSpeechRecognition &&
            this.isCallVisitReplacement
        );
    }

get isFollowUpResolutionInputReadOnly() {
        return (
            this.isDictatingTarget('followUpResolution') ||
            this.isStoppingTarget('followUpResolution') ||
            this.isProcessingActivityAction
        );
    }

    get isNotesSpeechButtonDisabled() {
        return (
            !this.notesSpeechRecognitionSupported ||
            this.isActivityDetailReadOnly ||
            this.isSavingActivity ||
            this.isUpdatingActivityDetails ||
            this.isStoppingNotesDictation
        );
    }

    get isNotesInputReadOnly() {
        return (
            this.isActivityDetailReadOnly ||
            this.isDictatingNotes ||
            this.isStoppingNotesDictation
        );
    }

    get isExceptionJustificationSpeechButtonDisabled() {
        return (
            !this.notesSpeechRecognitionSupported ||
            this.isSavingActivity ||
            this.isStoppingNotesDictation
        );
    }

    get isExceptionJustificationInputReadOnly() {
        return (
            this.isDictatingTarget('exceptionJustification') ||
            this.isStoppingTarget('exceptionJustification')
        );
    }

    get isActivityActionSpeechButtonDisabled() {
        return (
            !this.notesSpeechRecognitionSupported ||
            this.isProcessingActivityAction ||
            this.isStoppingNotesDictation
        );
    }

    get isActivityActionJustificationInputReadOnly() {
        return (
            this.isDictatingTarget('actionJustification') ||
            this.isStoppingTarget('actionJustification')
        );
    }

    get isActivityActionButtonDisabled() {
        return (
            this.isProcessingActivityAction ||
            this.isDictatingNotes ||
            this.isStoppingNotesDictation
        );
    }

    get notesSpeechButtonClass() {
        return this.isDictatingNotes
            ? 'notes-speech-button is-listening'
            : 'notes-speech-button';
    }

    get notesSpeechButtonLabel() {
        if (this.isStoppingNotesDictation) {
            return 'Finalizando...';
        }

        return this.isDictatingNotes
            ? 'Detener dictado'
            : 'Dictar notas';
    }

    get justificationSpeechButtonLabel() {
        if (this.isStoppingNotesDictation) {
            return 'Finalizando...';
        }

        return this.isDictatingNotes
            ? 'Detener dictado'
            : 'Dictar justificación';
    }

    get notesSpeechIconName() {
        return 'utility:stop';
    }

    get showSpeechMicrophoneIcon() {
        return !this.isDictatingNotes && !this.isStoppingNotesDictation;
    }

    get notesSpeechButtonTitle() {
        if (!this.notesSpeechRecognitionSupported) {
            return 'El navegador no admite dictado por voz';
        }

        return this.isDictatingNotes
            ? 'Detener el dictado de notas'
            : 'Escribir las notas utilizando el micr\u00f3fono';
    }

    get showNotesDictationStatus() {
        return this.shouldShowDictationStatusFor('notes');
    }

    get showExceptionJustificationDictationStatus() {
        return this.shouldShowDictationStatusFor('exceptionJustification');
    }

    get showActivityActionJustificationDictationStatus() {
        return this.shouldShowDictationStatusFor('actionJustification');
    }

    get showFollowUpResolutionDictationStatus() {
        return this.shouldShowDictationStatusFor('followUpResolution');
    }

    get notesDictationStatusClass() {
        return this.isDictatingNotes
            ? 'notes-dictation-status is-listening'
            : 'notes-dictation-status';
    }

    handleToggleNotesDictation() {
        this.handleToggleSpeechDictation('notes');
    }

    handleToggleExceptionJustificationDictation() {
        this.handleToggleSpeechDictation('exceptionJustification');
    }

    handleToggleActivityActionJustificationDictation() {
        this.handleToggleSpeechDictation('actionJustification');
    }

    handleToggleFollowUpResolutionDictation() {
        this.handleToggleSpeechDictation('followUpResolution');
    }

    handleToggleSpeechDictation(target) {
        if (this.isStoppingNotesDictation) {
            return;
        }

        if (this.isDictatingNotes) {
            this.stopNotesDictation();
            return;
        }

        if (!this.notesSpeechRecognitionSupported) {
            this.showToast(
                'Dictado no disponible',
                'Este navegador no es compatible con el reconocimiento de voz.',
                'warning'
            );
            return;
        }

        const targetConfig = this.getSpeechTargetConfig(target);

        if (
            !targetConfig ||
            this.isSpeechTargetDisabled(target) ||
            !this.isActivityModalOpen ||
            !this.template.querySelector(targetConfig.selector)
        ) {
            return;
        }

        // Cada intento tiene sus propios resultados y callbacks.
        this.disposeNotesSpeechRecognition();
        this.speechDictationTarget = target;
        this.notesSpeechRecognition = this.createNotesSpeechRecognition();

        if (!this.notesSpeechRecognition) {
            return;
        }

        this.notesBeforeDictation = String(
            this.getSpeechTargetConfig(target)?.value || ''
        ).trimEnd();
        this.notesDictationHadError = false;
        this.notesDictationHasText = false;
        this.isStoppingNotesDictation = false;
        this.notesDictationStatus =
            'Solicitando acceso al micr\u00f3fono...';
        this.isDictatingNotes = true;

        try {
            this.notesSpeechRecognition.start();
        } catch (error) {
            this.handleNotesSpeechError({ error: 'start-failed', message: error?.message });
        }
    }

    createNotesSpeechRecognition() {
        let SpeechRecognitionConstructor;

        try {
            SpeechRecognitionConstructor =
                window.SpeechRecognition ||
                window.webkitSpeechRecognition;
        } catch {
            SpeechRecognitionConstructor = null;
        }

        if (!SpeechRecognitionConstructor) {
            this.notesSpeechRecognitionSupported = false;
            this.notesDictationStatus =
                'El dictado por voz no est\u00e1 disponible en este navegador.';
            return null;
        }

        let recognition;

        try {
            recognition = new SpeechRecognitionConstructor();
        } catch {
            this.notesSpeechRecognitionSupported = false;
            this.notesDictationStatus =
                'Salesforce o el navegador bloquearon el reconocimiento de voz.';
            return null;
        }

        recognition.lang = NOTES_SPEECH_LANGUAGE;
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        const sessionTarget = this.speechDictationTarget;
        const isCurrentSession = () => (
            this.notesSpeechRecognition === recognition &&
            this.speechDictationTarget === sessionTarget &&
            this.isActivityModalOpen
        );

        recognition.onstart = () => {
            if (!isCurrentSession() || this.isStoppingNotesDictation) {
                return;
            }
            this.isDictatingNotes = true;
            this.notesDictationStatus =
                'Reconocimiento iniciado. Esperando audio del micrófono...';
        };

        recognition.onaudiostart = () => {
            if (isCurrentSession() && !this.isStoppingNotesDictation) {
                this.notesDictationStatus = 'Micrófono activo. Habla para dictar el texto.';
            }
        };

        recognition.onspeechstart = () => {
            if (isCurrentSession() && !this.isStoppingNotesDictation) {
                this.notesDictationStatus = 'Voz detectada. Esperando la transcripción...';
            }
        };

        recognition.onresult = event => {
            if (!isCurrentSession()) {
                return;
            }
            try {
                this.handleNotesSpeechResult(event);
            } catch (error) {
                this.handleNotesSpeechError({ error: 'result-unavailable', message: error?.message });
            }
        };

        recognition.onerror = event => {
            if (isCurrentSession()) {
                this.handleNotesSpeechError(event);
            }
        };

        recognition.onend = () => {
            if (!isCurrentSession()) {
                return;
            }
            this.isDictatingNotes = false;
            this.isStoppingNotesDictation = false;
            this.syncNotesInputValue();

            if (!this.notesDictationHadError) {
                this.notesDictationStatus = this.notesDictationHasText
                    ? 'Dictado finalizado. Puedes editar el texto antes de guardar.'
                    : 'El navegador terminó sin devolver texto. No se añadió información. Vuelve a intentar el dictado.';
            }
        };

        return recognition;
    }

    handleNotesSpeechResult(event) {
        // Son colecciones nativas, no arrays. item() también permite leerlas
        // cuando los objetos del navegador están envueltos por Lightning.
        const results = event.results;
        if (!results) {
            throw new Error('El evento de reconocimiento no expuso sus resultados.');
        }
        const transcripts = [];
        for (let index = 0; index < results.length; index += 1) {
            const result = typeof results.item === 'function'
                ? results.item(index)
                : results[index];
            const alternative = typeof result?.item === 'function'
                ? result.item(0)
                : result?.[0];
            if (alternative?.transcript) {
                transcripts.push(alternative.transcript);
            }
        }
        // La lista contiene toda la sesión, incluidos los parciales corregidos.
        // Reemplazar el sufijo dictado evita repetir las mismas frases.
        const transcribedText = transcripts.join(' ').replace(/\s+/g, ' ').trim();

        if (!transcribedText) {
            return;
        }

        const targetConfig = this.getSpeechTargetConfig();
        if (!targetConfig) {
            return;
        }
        const updatedText = appendAgendaDictation(this.notesBeforeDictation, transcribedText, targetConfig.maxLength);

        this.setSpeechTargetValue(this.speechDictationTarget, updatedText);
        this.notesDictationHasText = true;
        this.syncNotesInputValue();
        if (!this.isStoppingNotesDictation) {
            this.notesDictationStatus = 'Transcribiendo... Pulsa Detener dictado para editar o guardar.';
        }
    }

    syncNotesInputValue() {
        ['notes', 'exceptionJustification', 'actionJustification', 'followUpResolution']
            .map(target => this.getSpeechTargetConfig(target))
            .forEach(config => {
                const field = this.template.querySelector(config.selector);
                const value = String(config.value || '');
                if (field && field.value !== value) {
                    field.value = value;
                }
            });
    }

    validateTextEditors() {
        return Array.from(this.template.querySelectorAll('c-agenda-text-editor'))
            .map(editor => editor.reportValidity()).every(Boolean);
    }

    getSpeechTargetConfig(target = this.speechDictationTarget) {
        const configs = {
            notes: {
                selector: '[data-element="activity-notes"]',
                value: this.activityForm.notes,
                maxLength: NOTES_MAX_LENGTH
            },
            exceptionJustification: {
                selector: '[data-element="activity-exception-justification"]',
                value: this.activityForm.exceptionJustification,
                maxLength: EXCEPTION_JUSTIFICATION_MAX_LENGTH
            },
            actionJustification: {
                selector: '[data-element="activity-action-justification"]',
                value: this.activityActionForm.justification,
                maxLength: ACTION_JUSTIFICATION_MAX_LENGTH
            },
            followUpResolution: {
                selector: '[data-element="follow-up-resolution"]',
                value: this.followUpCompletionSummary,
                maxLength: ACTION_JUSTIFICATION_MAX_LENGTH
            }
        };

        return configs[target] || null;
    }

    setSpeechTargetValue(target, value) {
        if (target === 'followUpResolution') {
            this.followUpCompletionSummary = value;
            return;
        }

        if (target === 'actionJustification') {
            this.activityActionForm = {
                ...this.activityActionForm,
                justification: value
            };
            return;
        }

        const fieldName = target === 'exceptionJustification'
            ? 'exceptionJustification'
            : 'notes';
        this.activityForm = {
            ...this.activityForm,
            [fieldName]: value
        };
    }

isDictatingTarget(target) {
        return this.isDictatingNotes && this.speechDictationTarget === target;
    }

    isStoppingTarget(target) {
        return this.isStoppingNotesDictation && this.speechDictationTarget === target;
    }

    isSpeechTargetDisabled(target) {
        if (['actionJustification', 'followUpResolution'].includes(target)) {
            return this.isActivityActionSpeechButtonDisabled;
        }
        if (target === 'exceptionJustification') {
            return this.isExceptionJustificationSpeechButtonDisabled;
        }
        return this.isNotesSpeechButtonDisabled;
    }

    shouldShowDictationStatusFor(target) {
        return (
            this.enableNotesSpeechRecognition &&
            Boolean(this.notesDictationStatus) &&
            (
                !this.notesSpeechRecognitionSupported ||
                this.speechDictationTarget === target
            )
        );
    }

    handleNotesSpeechError(event) {
        const errorCode = event?.error || '';

        const errorMessages = {
            'aborted': 'El navegador interrumpió el dictado. Puedes iniciarlo otra vez.',
            'start-failed': 'No fue posible iniciar el reconocimiento de voz. Intenta nuevamente.',
            'result-unavailable': 'No se pudo leer la transcripción del navegador. El dictado se detuvo.',
            'not-allowed':
                'Permite el acceso al micr\u00f3fono desde el navegador para usar el dictado.',
            'service-not-allowed':
                'El navegador bloque\u00f3 el servicio de reconocimiento de voz.',
            'audio-capture':
                'No se encontr\u00f3 un micr\u00f3fono disponible.',
            'no-speech':
                'No se detect\u00f3 voz. Intenta hablar m\u00e1s cerca del micr\u00f3fono.',
            'network':
                'No fue posible conectar con el servicio de reconocimiento de voz.',
            'language-not-supported':
                'El navegador no admite el reconocimiento en espa\u00f1ol de M\u00e9xico.'
        };

        const message = errorMessages[errorCode] ||
            'Ocurri\u00f3 un problema durante el dictado. Intenta nuevamente.';

        // Solo diagnóstico técnico; nunca registrar las notas ni el audio.
        console.warn('[Dictado de voz]', errorCode, event?.message || '');
        const failedTarget = this.speechDictationTarget;
        this.disposeNotesSpeechRecognition();
        this.speechDictationTarget = failedTarget;
        this.notesDictationHadError = true;
        this.isDictatingNotes = false;
        this.isStoppingNotesDictation = false;
        this.notesDictationStatus = message;

        this.showToast(
            'Dictado interrumpido',
            message,
            'warning'
        );
    }

    stopNotesDictation() {
        if (
            !this.notesSpeechRecognition ||
            this.isStoppingNotesDictation
        ) {
            return;
        }

        this.isStoppingNotesDictation = true;
        this.notesDictationStatus = 'Finalizando dictado...';

        try {
            this.notesSpeechRecognition.stop();
        } catch {
            this.isDictatingNotes = false;
            this.isStoppingNotesDictation = false;
            this.notesDictationStatus =
                'Dictado finalizado. Puedes editar el texto antes de guardar.';
        }
    }

    disposeNotesSpeechRecognition() {
        if (this.notesSpeechRecognition) {
            this.notesSpeechRecognition.onstart = null;
            this.notesSpeechRecognition.onaudiostart = null;
            this.notesSpeechRecognition.onspeechstart = null;
            this.notesSpeechRecognition.onresult = null;
            this.notesSpeechRecognition.onerror = null;
            this.notesSpeechRecognition.onend = null;

            try {
                this.notesSpeechRecognition.abort();
            } catch {
                // El reconocimiento ya estaba detenido.
            }
        }

        this.notesSpeechRecognition = null;
        this.isDictatingNotes = false;
        this.isStoppingNotesDictation = false;
        this.notesBeforeDictation = '';
        this.notesDictationHadError = false;
        this.notesDictationHasText = false;
        this.speechDictationTarget = 'notes';
        this.notesDictationStatus = this.notesSpeechRecognitionSupported
            ? ''
            : 'El dictado por voz no est\u00e1 disponible en este navegador.';
    }

    handleActivityInputChange(event) {
        const fieldName =
            event.target.name;

        let fieldValue =
            event.target.type ===
            'checkbox'
                ? event.target.checked
                : event.detail?.value ??
                    event.target.value;

        // Salesforce time inputs emit ISO times (HH:mm:ss.SSS); the form uses HH:mm.
        if (['startTime', 'endTime'].includes(fieldName)) {
            fieldValue = String(fieldValue || '').slice(0, 5);
        }

        if (
            ['notes', 'exceptionJustification'].includes(fieldName) &&
            this.speechDictationTarget === fieldName &&
            (this.isDictatingNotes || this.isStoppingNotesDictation)
        ) {
            this.disposeNotesSpeechRecognition();
        }

        if (
            ['activity', 'callReplacement'].includes(fieldName) &&
            (this.isDictatingNotes || this.isStoppingNotesDictation)
        ) {
            this.disposeNotesSpeechRecognition();
        }

        const updatedForm = {
            ...this.activityForm,
            [fieldName]: fieldValue
        };

        if (fieldName === 'activity') {
            updatedForm.exceptionJustification = '';

            if (fieldValue !== 'Llamada') {
                updatedForm.callReplacement = '';
                updatedForm.callExceptionReason = '';
            }
        }

        if (fieldName === 'startDate' && (!updatedForm.endDate || updatedForm.endDate < fieldValue)) {
            updatedForm.endDate = fieldValue;
        }

        if (fieldName === 'callReplacement' && fieldValue !== 'yes') {
            updatedForm.callExceptionReason = '';
            updatedForm.exceptionJustification = '';
        }

        this.activityForm = updatedForm;
        if (fieldName === 'activity' && ['Vacaciones', 'Día no laborable'].includes(fieldValue)) {
            this.selectActivityTarget('other');
        }
    }

    async handleSaveActivity(event) {
        event.preventDefault();
        if (!this.validateTextEditors()) return;
        const timeInputsValid = Array.from(this.template.querySelectorAll('.activity-time-input'))
            .map(input => input.reportValidity()).every(valid => valid !== false);
        if (!timeInputsValid) return;

        if (this.isActivitySaveDisabled) {
            return;
        }

        this.syncNotesInputValue();
        const submittedForm = new FormData(event.currentTarget);

        const title = String(
            submittedForm.get('title') || ''
        ).trim();

        const activity = String(
            submittedForm.get('activity') || ''
        );

        const startDate = String(
            submittedForm.get('startDate') ||
            this.activityForm.startDate ||
            ''
        );

        const state = this.isProspectTarget ? this.activityForm.state : String(
            submittedForm.get('state') || ''
        );

        const city = this.isProspectTarget ? this.activityForm.city : String(
            submittedForm.get('city') || ''
        ).trim();

        const notes = String(this.activityForm.notes || '').trim();

        const followUp = submittedForm.has('followUp');
        const allDay = this.activityForm.allDay === true;
        const endDate = this.activityForm.endDate || startDate;
        const startTime = this.activityForm.startTime;
        const endTime = this.activityForm.endTime;
        if (endDate < startDate || (!allDay && (!startTime || !endTime ||
            (endDate === startDate && endTime <= startTime)))) {
            this.showToast('Horario no válido', 'Indica inicio y fin válidos; el fin debe ser posterior al inicio.', 'warning');
            return;
        }

        if (!title || !activity || !startDate) {
            this.showToast(
                'Falta información',
                'Completa título, actividad y fecha.',
                'warning'
            );

            return;
        }

        if (
            this.enableCallReplacementInterface &&
            this.isClientTarget &&
            this.hasSelectedBranch &&
            activity === 'Llamada' &&
            !this.activityForm.callReplacement
        ) {
            this.showToast(
                'Falta información',
                'Indica si la llamada sustituye una visita presencial.',
                'warning'
            );

            return;
        }

        if (
            this.isCallVisitReplacement &&
            !this.activityForm.callExceptionReason
        ) {
            this.showToast(
                'Falta información',
                'Selecciona el motivo de la excepción.',
                'warning'
            );

            return;
        }

        if (
            this.requiresExceptionJustification &&
            !hasAgendaText(this.activityForm.exceptionJustification)
        ) {
            this.showToast(
                'Falta información',
                'Escribe la justificación de la excepción.',
                'warning'
            );

            return;
        }

        if (startDate < this.minimumActivityDate) {
            this.showToast(
                'Fecha no disponible',
                'No puedes registrar actividades en una fecha que ya pasó.',
                'warning'
            );

            return;
        }

        if (this.isClientTarget && !this.selectedClientId) {
            this.showToast(
                'Selecciona un cliente',
                'Busca y selecciona un cliente de la lista. La sucursal es opcional.',
                'warning'
            );

            return;
        }

        if (
            this.isProspectTarget &&
            !this.hasSelectedProspect &&
            !this.prospectSearch.trim()
        ) {
            this.showToast(
                'Indica un prospecto',
                'Escribe el nombre del prospecto o elige una sugerencia.',
                'warning'
            );

            return;
        }

        const exceptionJustification =
            this.buildExceptionJustification();

        if (this.isProspectTarget && !this.validateProspectLocation()) return;

        this.isSavingActivity = true;

        try {
            await createAgendaActivity({
                title,
                isOtherActivity: this.isOtherTarget,
                activityType: activity,
                date: startDate,
                startTime, endDate, endTime, allDay,
                state,
                city,
                prospectId: this.isProspectTarget
                    ? this.selectedProspectId
                    : null,
                manualProspectName:
                    this.isProspectTarget && !this.hasSelectedProspect
                        ? this.prospectSearch.trim()
                        : null,
                branchId: this.isClientTarget
                    ? this.selectedBranchId
                    : null,
                clientId: this.isClientTarget ? this.selectedClientId : null,
                manualBranchName: this.isClientTarget && !this.hasSelectedBranch
                    ? this.branchSearch.trim() || null
                    : null,
                followUp,
                notes,
                countsTowardFrequency:
                    this.shouldCountActivityForFrequency,
                exceptionJustification
            });

            await this.loadCurrentMonthActivities(
                this.calendar?.getDate() || new Date()
            );

            if (this.isMyActivitiesSectionSelected) {
                await this.loadMyActivities();
            }

            this.showToast(
                'Actividad guardada',
                'La actividad se registró correctamente.',
                'success'
            );

            this.closeActivityModal();
        } catch (error) {
            console.error(
                'Error guardando actividad:',
                error
            );

            this.showToast(
                'Error al guardar',
                error?.message ||
                'No fue posible guardar la actividad.',
                'error'
            );
        } finally {
            this.isSavingActivity = false;
        }
    }

    showToast(
        title,
        message,
        variant
    ) {
        this.dispatchEvent(
            new ShowToastEvent({
                title,
                message,
                variant
            })
        );
    }

    handlePrevious() {
        if (!this.calendar) {
            return;
        }

        this.calendar.prev();
        if (!this.calendarRange) this.loadCurrentMonthActivities(
            this.calendar.getDate()
        );
    }

    handleNext() {
        if (!this.calendar) {
            return;
        }

        this.calendar.next();
        if (!this.calendarRange) this.loadCurrentMonthActivities(
            this.calendar.getDate()
        );
    }

    get activityStatusNavigation() {
        const events = this.myActivitiesForSelectedPeriod;
        const navigation = [
            {
                value: 'Programada',
                label: 'Programadas',
                iconName: 'utility:event'
            },
            {
                value: 'Seguimiento',
                label: 'Seguimiento',
                iconName: 'utility:refresh'
            },
            {
                value: 'Completada',
                label: 'Completadas',
                iconName: 'utility:success'
            },
            {
                value: 'Todas',
                label: 'Todas',
                iconName: 'utility:list'
            }
        ];

        return navigation.map(item => {
            const isActive = this.myActivityStatusFilter === item.value;

            return {
                ...item,
                isActive,
                count: this.countActivitiesByStatus(events, item.value),
                className: isActive
                    ? 'activities-navigation-button is-active'
                    : 'activities-navigation-button'
            };
        });
    }

    get activityPeriodNavigation() {
        const navigation = [
            { value: 'today', label: 'Hoy', iconName: 'utility:date_input' },
            { value: 'week', label: 'Esta semana', iconName: 'utility:event' },
            { value: 'month', label: 'Este mes', iconName: 'utility:monthlyview' }
        ];

        return navigation.map(item => {
            const isActive = this.myActivityPeriodFilter === item.value;

            return {
                ...item,
                isActive,
                className: isActive
                    ? 'activities-navigation-button is-active'
                    : 'activities-navigation-button'
            };
        });
    }

    get myActivitiesForSelectedPeriod() {
        return this.myActivityEvents.filter(event =>
            this.isActivityInSelectedPeriod(event.start)
        );
    }

    get filteredMyActivityEvents() {
        const events = this.myActivitiesForSelectedPeriod.filter(event =>
            this.matchesMyActivityStatusFilter(event)
        );
        const direction = this.myActivityStatusFilter === 'Completada'
            ? -1
            : 1;

        return [...events].sort((first, second) =>
            direction * first.start.localeCompare(second.start)
        );
    }

    get myActivityRows() {
        return this.filteredMyActivityEvents.map(event => {
            const details = event.extendedProps;
            const context = details.branchName
                ? [details.branchName, details.client]
                    .filter(Boolean)
                    .join(' - ')
                : details.client
                    ? details.client
                    : details.prospect
                    ? `Prospecto - ${details.prospect}`
                    : 'Sin relación comercial';
            const location = [details.state, details.city]
                .filter(Boolean)
                .join(' · ');

            return {
                id: event.id,
                title: details.activityTitle || 'Actividad sin título',
                context,
                dateLabel: this.formatActivityDate(event.start),
                location: location || 'Sin ubicación',
                status: this.getActivityDisplayStatus(details),
                statusClass: this.getActivityStatusClass(this.getActivityDisplayStatus(details)),
                showFollowUp: details.activity !== 'Vacaciones',
                followUpLabel: details.followUp
                    ? 'Requiere seguimiento'
                    : 'Sin seguimiento',
                followUpClass: details.followUp
                    ? 'activity-follow-up-pill is-required'
                    : 'activity-follow-up-pill',
                iconName: this.getActivityTypeIcon(details.activity),
                iconClass: this.getActivityTypeIconClass(details.activity)
            };
        });
    }

    get hasMyActivityRows() {
        return this.myActivityRows.length > 0;
    }

    get myActivitiesListTitle() {
        const statusLabels = {
            Programada: 'Actividades programadas',
            Seguimiento: 'Actividades con seguimiento',
            Completada: 'Actividades completadas',
            Todas: 'Todas mis actividades'
        };
        const periodLabels = {
            today: 'Hoy',
            week: 'Esta semana',
            month: 'Este mes'
        };

        return `${statusLabels[this.myActivityStatusFilter]} · ` +
            periodLabels[this.myActivityPeriodFilter];
    }

    get myActivitiesResultSummary() {
        const total = this.myActivityRows.length;
        return `${total} ${total === 1 ? 'actividad encontrada' : 'actividades encontradas'}`;
    }

    handleMyActivityStatusFilter(event) {
        this.myActivityStatusFilter = event.currentTarget.dataset.filter;
    }

    handleMyActivityPeriodFilter(event) {
        this.myActivityPeriodFilter = event.currentTarget.dataset.filter;
    }

    countActivitiesByStatus(events, status) {
        return events.filter(event =>
            this.matchesMyActivityStatusFilter(event, status)
        ).length;
    }

    matchesMyActivityStatusFilter(event, status = this.myActivityStatusFilter) {
        if (status === 'Todas') {
            return true;
        }

        if (this.getActivityDisplayStatus(event.extendedProps) === 'Sin estatus') {
            return false;
        }

        if (status === 'Seguimiento') {
            return event.extendedProps.followUp === true &&
                event.extendedProps.status !== 'Reagendada';
        }

        return event.extendedProps.status === status;
    }

    isActivityInSelectedPeriod(dateValue) {
        if (this.myActivityPeriodFilter === 'month') {
            return true;
        }

        const activityDate = this.parseLocalActivityDate(dateValue);
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (this.myActivityPeriodFilter === 'today') {
            return activityDate.getTime() === today.getTime();
        }

        const startOfWeek = new Date(today);
        const mondayOffset = (today.getDay() + 6) % 7;
        startOfWeek.setDate(today.getDate() - mondayOffset);

        const endOfWeek = new Date(startOfWeek);
        endOfWeek.setDate(startOfWeek.getDate() + 7);

        return activityDate >= startOfWeek && activityDate < endOfWeek;
    }

    parseLocalActivityDate(dateValue) {
        const [year, month, day] = String(dateValue || '')
            .split('-')
            .map(Number);
        return new Date(year, month - 1, day);
    }

    getActivityTypeIcon(activityType) {
        const normalizedType = normalizeAgendaSearchText(activityType);

        if (normalizedType.includes('llamada')) {
            return 'utility:call';
        }

        if (normalizedType.includes('visita')) {
            return 'utility:checkin';
        }

        if (normalizedType.includes('reunion')) {
            return 'utility:groups';
        }

        return 'utility:event';
    }

    getActivityTypeIconClass(activityType) {
        const normalizedType = normalizeAgendaSearchText(activityType);

        if (normalizedType.includes('llamada')) {
            return 'activity-type-icon is-call';
        }

        if (normalizedType.includes('visitas urgentes')) {
            return 'activity-type-icon is-extraordinary';
        }

        if (normalizedType.includes('visita')) {
            return 'activity-type-icon is-visit';
        }

        if (normalizedType.includes('reunion')) {
            return 'activity-type-icon is-meeting';
        }

        return 'activity-type-icon';
    }

    getActivityDisplayStatus(details) {
        return details.activity === 'Vacaciones' && details.status === 'Programada'
            ? 'Sin estatus'
            : details.status || 'Sin estatus';
    }

    get activityDisplayStatus() {
        return this.getActivityDisplayStatus(this.activityForm);
    }

    get activityStatusBadgeClass() {
        return this.activityDisplayStatus === 'Sin estatus'
            ? 'activity-status-badge is-neutral'
            : 'activity-status-badge';
    }

    getActivityStatusClass(status) {
        const statusClasses = {
            Programada: 'activity-status-pill is-programmed',
            Completada: 'activity-status-pill is-completed',
            Cancelada: 'activity-status-pill is-cancelled',
            Reagendada: 'activity-status-pill is-rescheduled'
        };

        return statusClasses[status] || 'activity-status-pill';
    }

    get activityModalTitle() {
        if (this.isFollowUpCompletionFlow) {
            return 'Cerrar actividad con seguimiento';
        }

        if (this.activityAction === 'reschedule') {
            return 'Reagendar actividad';
        }

        if (this.activityAction === 'cancel') {
            return 'Cancelar actividad';
        }

        return this.isViewingActivity
            ? 'Detalle de actividad'
            : 'Nueva actividad';
    }

    get isClientTarget() {
        return this.activityTargetType === 'client';
    }

    get isProspectTarget() {
        return this.activityTargetType === 'prospect';
    }

    get isOtherTarget() {
        return this.activityTargetType === 'other';
    }

    get showActivityLocation() {
        return !this.isOtherTarget;
    }

    // =========================================================
    // INICIO: INTERFAZ OPCIONAL DE LLAMADA EN SUSTITUCIÓN
    // Se oculta cambiando enableCallReplacementInterface a false.
    // Persiste con los campos de frecuencia y justificación de excepción.
    // =========================================================
    get showCallReplacementInterface() {
        return (
            this.enableCallReplacementInterface &&
            !this.isViewingActivity &&
            this.isClientTarget &&
            this.hasSelectedBranch &&
            this.activityForm.activity === 'Llamada'
        );
    }

    get isCallVisitReplacement() {
        return (
            this.showCallReplacementInterface &&
            this.activityForm.callReplacement === 'yes'
        );
    }

    get isRegularCall() {
        return (
            this.showCallReplacementInterface &&
            this.activityForm.callReplacement === 'no'
        );
    }

    get callReplacementYesClass() {
        return this.isCallVisitReplacement
            ? 'call-replacement-option is-selected'
            : 'call-replacement-option';
    }

    get callReplacementNoClass() {
        return this.isRegularCall
            ? 'call-replacement-option is-selected'
            : 'call-replacement-option';
    }

    get isExtraordinaryVisit() {
        return this.activityForm.activity === 'Visitas urgentes';
    }

    get showExtraordinaryVisitNotice() {
        return !this.isViewingActivity && this.isExtraordinaryVisit;
    }

    get requiresExceptionJustification() {
        return this.isCallVisitReplacement || this.isExtraordinaryVisit;
    }

    get showEditableExceptionJustification() {
        return (
            !this.isViewingActivity &&
            this.requiresExceptionJustification
        );
    }

    get showExceptionJustificationPreview() {
        return (
            this.isViewingActivity &&
            Boolean(this.activityForm.exceptionJustification)
        );
    }

    get shouldCountActivityForFrequency() {
        if (!this.isClientTarget || !this.hasSelectedBranch) {
            return false;
        }

        if (this.activityForm.activity === 'Visita') {
            return true;
        }

        if (this.activityForm.activity === 'Llamada') {
            return this.isCallVisitReplacement;
        }

        return false;
    }

    normalizeStoredActivityContent(
        activityType,
        storedNotes,
        storedExceptionJustification
    ) {
        const notes = String(storedNotes || '').trim();
        const exceptionJustification = String(
            storedExceptionJustification || ''
        ).trim();

        if (exceptionJustification) {
            return {
                notes,
                exceptionJustification
            };
        }

        const isLegacyException =
            ['Llamada', 'Visitas urgentes'].includes(activityType) &&
            (
                notes.startsWith('Motivo de la excepción:') ||
                notes.startsWith('Tipo de excepción:')
            );

        if (!isLegacyException) {
            return {
                notes,
                exceptionJustification: ''
            };
        }

        const notesMarker = /\r?\nNotas de la llamada:\s*/;
        const markerMatch = notes.match(notesMarker);

        if (!markerMatch || markerMatch.index === undefined) {
            return {
                notes: '',
                exceptionJustification: notes
            };
        }

        return {
            notes: notes
                .slice(markerMatch.index + markerMatch[0].length)
                .trim(),
            exceptionJustification:
                notes.slice(0, markerMatch.index).trim()
        };
    }

    buildExceptionJustification() {
        const justification = String(
            this.activityForm.exceptionJustification || ''
        ).trim();

        if (this.isCallVisitReplacement) {
            return (
                `Motivo de la excepción: ${this.activityForm.callExceptionReason}\n` +
                `Justificación: ${justification}`
            );
        }

        if (this.isExtraordinaryVisit) {
            return (
                'Tipo de excepción: Visitas urgentes\n' +
                `Justificación: ${justification}`
            );
        }

        return '';
    }
    // FIN: INTERFAZ OPCIONAL DE LLAMADA EN SUSTITUCIÓN

    get clientTargetButtonClass() {
        return this.isClientTarget
            ? 'activity-target-button is-active'
            : 'activity-target-button';
    }

    get prospectTargetButtonClass() {
        return this.isProspectTarget
            ? 'activity-target-button is-active'
            : 'activity-target-button';
    }

    get otherTargetButtonClass() {
        return this.isOtherTarget
            ? 'activity-target-button is-active'
            : 'activity-target-button';
    }

    get showClientResults() {
        return this.isClientDropdownOpen && normalizeAgendaSearchText(this.clientSearch).length >= 2;
    }

    get hasClientResults() {
        return this.clientResults.length > 0;
    }

    get clientEmptyMessage() {
        return this.clientSearchError || 'No se encontraron clientes disponibles.';
    }

    get isBranchInputDisabled() {
        return !this.selectedClientId || this.isLoadingBranches;
    }

    get filteredBranches() {
        const search = this.hasSelectedBranch ? '' : normalizeAgendaSearchText(this.branchSearch);
        return this.assignedBranches
            .filter(branch => !search || normalizeAgendaSearchText(`${branch.name} ${branch.location}`).includes(search))
            .map((branch, index) => ({
                ...branch,
                optionId: `agenda-branch-${branch.id}`,
                optionClass: index === this.activeBranchIndex
                    ? 'account-result branch-result is-active'
                    : 'account-result branch-result',
                selected: index === this.activeBranchIndex || branch.id === this.selectedBranchId
            }));
    }

    get showBranchResults() {
        return this.isBranchDropdownOpen && !this.isBranchInputDisabled;
    }

    get hasFilteredBranches() {
        return this.filteredBranches.length > 0;
    }

    get hasBranchSearchText() {
        return Boolean(this.branchSearch);
    }

    get activeBranchOptionId() {
        return this.filteredBranches[this.activeBranchIndex]?.optionId || null;
    }

    get selectedBranchLocation() {
        return this.assignedBranches.find(branch => branch.id === this.selectedBranchId)?.location || '';
    }

    get branchSelectionMessage() {
        if (!this.selectedClientId) return 'Selecciona primero un cliente.';
        if (this.isLoadingBranches) return 'Cargando sucursales del cliente...';
        if (this.branchLoadError) return this.branchLoadError;
        return this.assignedBranches.length
            ? 'Selecciona una sugerencia, escribe el nombre de la sucursal o deja el campo vacío.'
            : 'Puedes escribir el nombre de la sucursal o dejar el campo vacío.';
    }

    get showProspectResults() {
        return (
            this.isProspectDropdownOpen &&
            normalizeAgendaSearchText(this.prospectSearch).length >= 2
        );
    }

    get hasProspectResults() {
        return this.prospectResults.length > 0;
    }

    get prospectEmptyMessage() {
        return this.prospectSearchError ||
            'No se encontraron prospectos asignados ni capturas anteriores.';
    }

    get hasActivityClient() {
        return Boolean(this.activityForm.clientId || this.activityForm.branchId);
    }

    get isLocationReadOnly() {
        return this.isViewingActivity || (this.isClientTarget && this.hasSelectedBranch);
    }

    get isActivityActionOpen() {
        return this.activityAction !== '';
    }

    // =========================================================
    // INICIO: CIERRE DE ACTIVIDAD CON SEGUIMIENTO
    // Se oculta cambiando enableFollowUpCompletionInterface a false.
    // La resolución se guarda mediante el controlador Apex.
    // =========================================================
    get isFollowUpCompletionFlow() {
        return (
            this.enableFollowUpCompletionInterface &&
            this.activityAction === 'complete-follow-up'
        );
    }
    // FIN: CIERRE DE ACTIVIDAD CON SEGUIMIENTO

    get isReschedulingActivity() {
        return this.activityAction === 'reschedule';
    }

    get showActivityHeaderActions() {
        return (
            this.isViewingActivity &&
            !this.isActivityActionOpen &&
            this.activityForm.status === 'Programada'
        );
    }

    get isActivityHeaderActionDisabled() {
        return (
            this.isProcessingActivityAction ||
            this.isDictatingNotes ||
            this.isStoppingNotesDictation
        );
    }

    get isActivityCompletionDateBlocked() {
        // Use the Salesforce user's day, matching Apex Date.today(), not UTC
        // or the month currently displayed in the calendar.
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: userTimeZone, year: 'numeric', month: '2-digit', day: '2-digit'
        }).formatToParts(new Date());
        const value = type => parts.find(part => part.type === type).value;
        const today = `${value('year')}-${value('month')}-${value('day')}`;
        const scheduledDate = String(this.activityForm.startDate || '').slice(0, 10);
        return !scheduledDate || scheduledDate > today;
    }

    get isCompleteActivityDisabled() {
        return this.activityForm.activity === 'Vacaciones' ||
            this.isActivityHeaderActionDisabled || this.isActivityCompletionDateBlocked;
    }

    get activityCompletionTooltip() {
        if (this.activityForm.activity === 'Vacaciones') {
            return 'Las vacaciones no requieren completarse. Puedes reagendarlas o cancelarlas.';
        }
        return this.isActivityCompletionDateBlocked
            ? 'No puedes completar la actividad hasta la fecha programada.'
            : 'Completar actividad';
    }

    get activityCompletionTooltipTabIndex() {
        return this.activityForm.activity === 'Vacaciones' || this.isActivityCompletionDateBlocked ? '0' : '-1';
    }

    get canEditActivityDetails() {
        return (
            this.isViewingActivity &&
            !['Completada', 'Cancelada', 'Reagendada'].includes(
                this.activityForm.status
            )
        );
    }

    get isActivityDetailReadOnly() {
        return this.isViewingActivity && !this.canEditActivityDetails;
    }

    get showActivityFrequencyIndicator() {
        return (
            this.isViewingActivity &&
            ['Llamada', 'Visitas urgentes'].includes(
                this.activityForm.activity
            )
        );
    }

    get activityFrequencyLabel() {
        return this.activityForm.countsTowardFrequency ? 'Sí' : 'No';
    }

    get isUpdateActivityDisabled() {
        return (
            !this.canEditActivityDetails ||
            this.isUpdatingActivityDetails ||
            this.isDictatingNotes ||
            this.isStoppingNotesDictation
        );
    }

    get isActivitySaveDisabled() {
        return (
            !this.currentUserName ||
            this.isSavingActivity ||
            this.isDictatingNotes ||
            this.isStoppingNotesDictation
        );
    }

    formatActivityDate(dateValue) {
        const [year, month, day] = dateValue.split('-');
        return `${day}/${month}/${year}`;
    }

    handleMyActivityClick(event) {
        const activityId = event.currentTarget.dataset.id;

        this.openLoadedActivityDetail(activityId);
    }

    handleMyActivityAction(event) {
        if (event.detail.value !== 'edit') {
            return;
        }

        const activityId = event.currentTarget.dataset.id;
        this.openLoadedActivityDetail(activityId);
    }

    handleNewActivityFromList() {
        const date = this.isCalendarSectionSelected && this.miniFocus > this.minimumActivityDate
            ? this.miniFocus : this.minimumActivityDate;
        this.openActivityModal(date);
    }

    openLoadedActivityDetail(activityId) {
        const selectedActivity = [
            ...this.allCalendarEvents,
            ...this.myActivityEvents
        ].find(activity => activity.id === activityId);

        if (!selectedActivity) {
            return false;
        }

        this.populateActivityDetail(selectedActivity);
        return true;
    }

    populateActivityDetail(selectedActivity) {

        const details = selectedActivity.extendedProps;

        this.selectedActivityId = selectedActivity.id;
        this.activityAction = '';
        this.isViewingActivity = true;
        this.activityTargetType = (details.clientId || details.branchId)
            ? 'client'
            : details.prospect ? 'prospect' : 'other';

        this.activityForm = {
            title: details.activityTitle,
            activity: details.activity,
            executive: details.executiveName || '',
            startDate: selectedActivity.start,
            startTime: this.schedulePart(details.startsAt, 'time'),
            endDate: this.schedulePart(details.endsAt, 'date', details.allDay),
            endTime: this.schedulePart(details.endsAt, 'time'),
            allDay: details.allDay,
            state: details.state,
            city: details.city,
            client: details.client,
            clientId: details.clientId,
            prospect: details.prospect,
            prospectId: '',
            prospectCompany: '',
            branchId: details.branchId,
            branchName: details.branchName,
            callReplacement: '',
            callExceptionReason: '',
            exceptionJustification:
                details.exceptionJustification || '',
            countsTowardFrequency:
                details.countsTowardFrequency === true,
            followUp: details.followUp,
            notes: details.notes,
            folio: details.folio,
            status: details.status,
            justification: details.justification,
            originalId: details.originalId,
            originalFolio: details.originalFolio
        };

        this.isActivityModalOpen = true;
    }


    openRescheduleActivity() {
        this.disposeNotesSpeechRecognition();

        this.activityAction = 'reschedule';
        this.followUpCompletionSummary = '';
        this.activityActionForm = {
            newDate: '',
            justification: ''
        };
    }

    openCancelActivity() {
        this.disposeNotesSpeechRecognition();

        this.activityAction = 'cancel';
        this.followUpCompletionSummary = '';
        this.activityActionForm = {
            newDate: '',
            justification: ''
        };
    }

    returnToActivityDetails() {
        this.disposeNotesSpeechRecognition();
        this.activityAction = '';
        this.followUpCompletionSummary = '';
        this.activityActionForm = {
            newDate: '',
            justification: ''
        };
    }

    handleActivityActionInputChange(event) {
        const fieldName = event.target.name;
        const fieldValue = event.target.value;

        if (
            fieldName === 'justification' &&
            this.speechDictationTarget === 'actionJustification' &&
            (this.isDictatingNotes || this.isStoppingNotesDictation)
        ) {
            this.disposeNotesSpeechRecognition();
        }

        this.activityActionForm = {
            ...this.activityActionForm,
            [fieldName]: fieldValue
        };
    }

    async handleCompleteActivity() {
        if (!this.selectedActivityId || this.isCompleteActivityDisabled) {
            return;
        }

        this.disposeNotesSpeechRecognition();

        if (
            this.enableFollowUpCompletionInterface &&
            this.activityForm.followUp
        ) {
            this.activityAction = 'complete-follow-up';
            this.followUpCompletionSummary = '';
            return;
        }

        await this.completeSelectedActivity();
    }

    async completeSelectedActivity(followUpResolution = null) {
        if (!this.selectedActivityId || this.isCompleteActivityDisabled) {
            return;
        }

        this.isProcessingActivityAction = true;

        try {
            const referenceDate = this.calendar?.getDate() || new Date();

            await completeAgendaActivity(
                this.selectedActivityId,
                followUpResolution
            );
            this.closeActivityModal();
            await this.loadCurrentMonthActivities(referenceDate);

            if (this.isMyActivitiesSectionSelected) {
                await this.loadMyActivities();
            }

            this.showToast(
                'Actividad completada',
                'La actividad se marcó como completada.',
                'success'
            );
        } catch (error) {
            this.showToast(
                'Error',
                error?.message || 'No fue posible completar la actividad.',
                'error'
            );
        } finally {
            this.isProcessingActivityAction = false;
        }
    }

    // =========================================================
    // INICIO: CIERRE DE ACTIVIDAD CON SEGUIMIENTO
    // Valida y guarda la resolución antes de completar la actividad.
    // =========================================================
    handleFollowUpCompletionInput(event) {
        if (
            this.speechDictationTarget === 'followUpResolution' &&
            (this.isDictatingNotes || this.isStoppingNotesDictation)
        ) {
            this.disposeNotesSpeechRecognition();
        }
        this.followUpCompletionSummary = event.target.value;
    }

    async handleCompleteFollowUp(event) {
        event.preventDefault();
        if (!this.validateTextEditors()) return;

        if (this.isActivityActionButtonDisabled) {
            return;
        }

        const followUpResolution =
            this.followUpCompletionSummary.trim();

        if (!hasAgendaText(followUpResolution)) {
            this.showToast(
                'Falta información',
                'Escribe el resumen de resolución.',
                'warning'
            );
            return;
        }

        await this.completeSelectedActivity(followUpResolution);
    }
    // FIN: CIERRE DE ACTIVIDAD CON SEGUIMIENTO

    async handleUpdateActivityDetails() {
        if (!this.validateTextEditors()) return;
        if (
            !this.selectedActivityId ||
            this.isUpdateActivityDisabled
        ) {
            return;
        }

        const followUp = this.activityForm.followUp === true;
        const notes = String(this.activityForm.notes || '').trim();

        this.isUpdatingActivityDetails = true;

        try {
            await updateAgendaActivityDetails(
                this.selectedActivityId,
                followUp,
                notes,
                this.activityForm.exceptionJustification
            );

            this.activityForm = {
                ...this.activityForm,
                followUp,
                notes
            };

            this.allCalendarEvents = this.allCalendarEvents.map(
                activity => {
                    if (activity.id !== this.selectedActivityId) {
                        return activity;
                    }

                    return {
                        ...activity,
                        extendedProps: {
                            ...activity.extendedProps,
                            followUp,
                            notes
                        }
                    };
                }
            );

            this.myActivityEvents = this.myActivityEvents.map(
                activity => {
                    if (activity.id !== this.selectedActivityId) {
                        return activity;
                    }

                    return {
                        ...activity,
                        extendedProps: {
                            ...activity.extendedProps,
                            followUp,
                            notes
                        }
                    };
                }
            );

            this.applyCalendarFilters();
            this.closeActivityModal();

            this.showToast(
                'Actividad actualizada',
                'Las notas y el seguimiento se actualizaron correctamente.',
                'success'
            );
        } catch (error) {
            console.error(
                'Error actualizando notas y seguimiento:',
                error
            );

            this.showToast(
                'Error al actualizar',
                error?.message ||
                    'No fue posible actualizar la actividad.',
                'error'
            );
        } finally {
            this.isUpdatingActivityDetails = false;
        }
    }

    async handleConfirmActivityAction(event) {
        event.preventDefault();
        if (!this.validateTextEditors()) return;

        if (
            !this.selectedActivityId ||
            this.isProcessingActivityAction ||
            this.isDictatingNotes ||
            this.isStoppingNotesDictation
        ) {
            return;
        }

        const justification =
            this.activityActionForm.justification.trim();

        if (!hasAgendaText(justification)) {
            this.showToast(
                'Falta información',
                'Escribe la justificación.',
                'warning'
            );

            return;
        }

        if (
            this.isReschedulingActivity &&
            !this.activityActionForm.newDate
        ) {
            this.showToast(
                'Falta información',
                'Selecciona la nueva fecha.',
                'warning'
            );

            return;
        }

        this.isProcessingActivityAction = true;

        try {
            const referenceDate = this.calendar?.getDate() || new Date();
            let successTitle;
            let successMessage;

            if (this.isReschedulingActivity) {
                await rescheduleAgendaActivity(
                    this.selectedActivityId,
                    this.activityActionForm.newDate,
                    justification
                );

                successTitle = 'Actividad reagendada';
                successMessage =
                    'La actividad anterior se conservó y se creó la nueva fecha.';
            } else {
                await cancelAgendaActivity(
                    this.selectedActivityId,
                    justification
                );

                successTitle = 'Actividad cancelada';
                successMessage =
                    'La cancelación y su justificación quedaron registradas.';
            }

            this.closeActivityModal();
            await this.loadCurrentMonthActivities(referenceDate);

            if (this.isMyActivitiesSectionSelected) {
                await this.loadMyActivities();
            }

            this.showToast(
                successTitle,
                successMessage,
                'success'
            );
        } catch (error) {
            this.showToast(
                'Error',
                error?.message ||
                    'No fue posible actualizar la actividad.',
                'error'
            );
        } finally {
            this.isProcessingActivityAction = false;
        }
    }

    async loadAssignedBranches(clientId) {
        const requestId = ++this.branchLoadRequest;
        this.isLoadingBranches = true;
        this.branchLoadError = '';

        try {
            const records = await getActivityClientBranches(clientId);
            if (requestId !== this.branchLoadRequest || clientId !== this.selectedClientId) return;

            this.assignedBranches = records.map(branch => ({
                id: branch.Id,
                name: branch.Name,
                city: branch.Ciudad__c || '',
                state: resolveMexicanState(branch.Estado__c),
                location: [branch.Ciudad__c, resolveMexicanState(branch.Estado__c)]
                    .filter(Boolean).join(' · ') || 'Sin ubicación registrada'
            }));
        } catch (error) {
            if (requestId !== this.branchLoadRequest) return;
            this.assignedBranches = [];
            this.branchLoadError = error?.message ||
                'No fue posible cargar las sucursales. Vuelve a seleccionar el cliente para reintentar.';
        } finally {
            if (requestId === this.branchLoadRequest) this.isLoadingBranches = false;
        }
    }

    handleClientSearch(event) {
        this.clientSearch = event.target.value;
        this.selectedClientId = '';
        this.resetBranchSelection();
        this.activityForm = {
            ...this.activityForm, client: '', clientId: '', branchId: '', branchName: '',
            state: '', city: '', callReplacement: '', callExceptionReason: '', exceptionJustification: ''
        };
        this.scheduleClientSearch(this.clientSearch);
    }

    handleClientFocus() {
        if (!this.selectedClientId) this.scheduleClientSearch(this.clientSearch);
    }

    handleClientBlur(event) {
        if (event.relatedTarget?.closest('.client-picker')) return;
        this.isClientDropdownOpen = false;
    }

    scheduleClientSearch(searchTerm) {
        this.resetClientAutocomplete();
        if (normalizeAgendaSearchText(searchTerm).length < 2) return;
        const requestId = this.clientSearchRequest;
        this.isClientDropdownOpen = true;
        this.isSearchingClients = true;
        // eslint-disable-next-line @lwc/lwc/no-async-operation -- Debounce cancelable para no consultar Apex por cada tecla.
        this.clientSearchTimer = setTimeout(() => {
            this.clientSearchTimer = undefined;
            this.searchClientOptions(searchTerm, requestId);
        }, 300);
    }

    async searchClientOptions(searchTerm, requestId) {
        try {
            const records = await searchActivityClients(searchTerm);
            if (requestId !== this.clientSearchRequest) return;
            this.clientResults = records.map(client => ({ id: client.Id, name: client.Name }));
        } catch (error) {
            if (requestId !== this.clientSearchRequest) return;
            this.clientResults = [];
            this.clientSearchError = error?.message || 'No fue posible buscar clientes.';
        } finally {
            if (requestId === this.clientSearchRequest) this.isSearchingClients = false;
        }
    }

    handleClientOptionMouseDown(event) {
        event.preventDefault();
        this.handleClientSelect(event);
    }

    handleClientSelect(event) {
        const client = this.clientResults.find(item => item.id === event.currentTarget.dataset.clientId);
        if (!client) return;
        this.resetClientAutocomplete();
        this.resetBranchSelection();
        this.selectedClientId = client.id;
        this.clientSearch = client.name;
        this.activityForm = {
            ...this.activityForm, client: client.name, clientId: client.id,
            prospect: '', prospectId: '', prospectCompany: '', branchId: '', branchName: '',
            state: '', city: '', callReplacement: '', callExceptionReason: '', exceptionJustification: ''
        };
        this.loadAssignedBranches(client.id);
    }

    resetClientAutocomplete() {
        clearTimeout(this.clientSearchTimer);
        this.clientSearchTimer = undefined;
        this.clientSearchRequest += 1;
        this.clientResults = [];
        this.clientSearchError = '';
        this.isSearchingClients = false;
        this.isClientDropdownOpen = false;
    }

    resetClientSelection() {
        this.resetClientAutocomplete();
        this.selectedClientId = '';
        this.clientSearch = '';
    }

    resetBranchSelection() {
        this.branchLoadRequest += 1;
        this.selectedBranchId = '';
        this.assignedBranches = [];
        this.branchSearch = '';
        this.isBranchDropdownOpen = false;
        this.activeBranchIndex = -1;
        this.isLoadingBranches = false;
        this.branchLoadError = '';
    }

    handleActivityTargetChange(event) {
        this.selectActivityTarget(event.currentTarget.dataset.type);
    }

    selectActivityTarget(type) {
        this.activityTargetType = type;
        this.resetClientSelection();
        this.resetBranchSelection();
        this.resetProspectSelection();

        this.activityForm = {
            ...this.activityForm,
            client: '',
            clientId: '',
            prospect: '',
            prospectId: '',
            prospectCompany: '',
            branchId: '',
            branchName: '',
            state: '',
            city: ''
        };

        if (!this.isClientTarget) {
            this.activityForm = {
                ...this.activityForm,
                callReplacement: '',
                callExceptionReason: '',
                exceptionJustification: ''
            };
            if (this.isProspectTarget) {
                this.loadProspectLocations();
            }
        }
        if (this.isOtherTarget &&
            !['Otro', 'Vacaciones', 'Día no laborable'].includes(this.activityForm.activity)) {
            this.activityForm = { ...this.activityForm, activity: 'Otro' };
        } else if (!this.isOtherTarget &&
            ['Vacaciones', 'Día no laborable'].includes(this.activityForm.activity)) {
            this.activityForm = { ...this.activityForm, activity: '' };
        }
        this.resetProspectLocation();
    }

    get showProspectLocationPicker() {
        return this.isProspectTarget && !this.isViewingActivity;
    }

    get activityStateInputId() {
        return this.showProspectLocationPicker ? 'activity-prospect-state' :
            this.isLocationReadOnly ? 'activity-state' : 'activity-state-select';
    }

    get activityCityInputId() {
        return this.showProspectLocationPicker ? 'activity-prospect-city' : 'activity-city';
    }

    get prospectCityDisabled() {
        return !this.activityForm.state || this.isLocationCatalogLoading;
    }

    get prospectLocationOptions() {
        const isState = this.openLocationField === 'state';
        const options = isState ? this.locationCatalog :
            this.locationCatalog.find(item => item.value === this.activityForm.state)?.cities || [];
        const search = isState ? this.prospectStateSearch : this.prospectCitySearch;
        const selected = isState ? this.activityForm.state : this.activityForm.city;
        const term = search === selected ? '' : normalizeAgendaSearchText(search);
        return options.filter(item => item.searchText.includes(term)).slice(0, 50)
            .map((item, index) => ({ ...item,
                optionClass: index === this.activeLocationIndex
                    ? 'account-result location-option is-active' : 'account-result location-option',
                isActive: index === this.activeLocationIndex
            }));
    }

    get showProspectStateOptions() { return this.openLocationField === 'state'; }
    get showProspectCityOptions() { return this.openLocationField === 'city'; }
    get showNoLocationOptions() { return this.prospectLocationOptions.length === 0; }

    loadProspectLocations() {
        if (this.locationCatalog.length) return Promise.resolve();
        if (this.locationCatalogLoadPromise) return this.locationCatalogLoadPromise;
        this.isLocationCatalogLoading = true;
        this.locationCatalogError = '';
        this.locationCatalogLoadPromise = loadAgendaLocationCatalog()
            .then(catalog => { this.locationCatalog = catalog; })
            .catch(() => {
                this.locationCatalogError = 'No se pudo cargar el catálogo de México y EE. UU. Reintenta para seleccionar la ubicación.';
            })
            .finally(() => {
                this.isLocationCatalogLoading = false;
                this.locationCatalogLoadPromise = undefined;
            });
        return this.locationCatalogLoadPromise;
    }

    resetProspectLocation() {
        this.prospectStateSearch = '';
        this.prospectCitySearch = '';
        this.openLocationField = '';
        this.activeLocationIndex = -1;
    }

    handleLocationInput(event) {
        const field = event.target.dataset.location;
        const value = event.target.value;
        if (field === 'state') {
            this.prospectStateSearch = value;
            if (value !== this.activityForm.state) {
                this.activityForm = { ...this.activityForm, state: '', city: '' };
                this.prospectCitySearch = '';
            }
        } else {
            this.prospectCitySearch = value;
            if (value !== this.activityForm.city) this.activityForm = { ...this.activityForm, city: '' };
        }
        event.target.setCustomValidity('');
        this.openLocationField = field;
        this.activeLocationIndex = -1;
    }

    handleLocationFocus(event) {
        this.openLocationField = event.target.dataset.location;
        this.activeLocationIndex = -1;
    }

    handleLocationClick(event) { event.stopPropagation(); }

    handleLocationBlur(event) {
        if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) return;
        this.openLocationField = '';
        this.activeLocationIndex = -1;
    }

    handleLocationOptionMouseDown(event) { event.preventDefault(); }

    handleLocationSelect(event) {
        this.selectProspectLocation(this.openLocationField, event.currentTarget.dataset.value);
    }

    selectProspectLocation(field, value) {
        const options = field === 'state' ? this.locationCatalog :
            this.locationCatalog.find(item => item.value === this.activityForm.state)?.cities || [];
        if (!options.some(item => item.value === value)) return;
        if (field === 'state') {
            this.activityForm = { ...this.activityForm, state: value, city: '' };
            this.prospectStateSearch = value;
            this.prospectCitySearch = '';
        } else {
            this.activityForm = { ...this.activityForm, city: value };
            this.prospectCitySearch = value;
        }
        this.template.querySelector(`[data-location="${field}"]`)?.setCustomValidity('');
        this.openLocationField = '';
        this.activeLocationIndex = -1;
    }

    handleLocationKeyDown(event) {
        if (event.key === 'Escape') {
            event.stopPropagation();
            this.openLocationField = '';
            this.activeLocationIndex = -1;
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            this.openLocationField = event.target.dataset.location;
            const count = this.prospectLocationOptions.length;
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            this.activeLocationIndex = count
                ? this.activeLocationIndex < 0
                    ? (direction > 0 ? 0 : count - 1)
                    : (this.activeLocationIndex + direction + count) % count
                : -1;
        } else if (event.key === 'Enter' && this.openLocationField && this.activeLocationIndex >= 0) {
            event.preventDefault();
            this.selectProspectLocation(this.openLocationField,
                this.prospectLocationOptions[this.activeLocationIndex].value);
        }
    }

    validateProspectLocation() {
        const selectedState = this.locationCatalog.find(item => item.value === this.activityForm.state);
        const validState = selectedState && this.prospectStateSearch === this.activityForm.state;
        const validCity = validState && this.prospectCitySearch === this.activityForm.city &&
            selectedState.cities.some(item => item.value === this.activityForm.city);
        for (const [field, valid] of [['state', validState], ['city', validCity]]) {
            const control = this.template.querySelector(`[data-location="${field}"]`);
            control?.setCustomValidity(valid ? '' : 'Selecciona una opción del catálogo.');
            control?.reportValidity();
        }
        if (!validState || !validCity) {
            this.showToast('Selecciona la ubicación del prospecto',
                'Elige un estado y una ciudad o municipio del listado.', 'warning');
            return false;
        }
        return true;
    }

    clearBranchValue() {
        this.selectedBranchId = '';
        this.activeBranchIndex = -1;
        this.activityForm = {
            ...this.activityForm,
            branchId: '', branchName: '', state: '', city: '',
            callReplacement: '', callExceptionReason: '', exceptionJustification: ''
        };
    }

    handleBranchSearch(event) {
        this.branchSearch = event.target.value;
        this.clearBranchValue();
        this.isBranchDropdownOpen = true;
    }

    handleBranchFocus() {
        if (!this.isBranchInputDisabled) this.isBranchDropdownOpen = true;
    }

    handleBranchBlur(event) {
        if (event.relatedTarget?.closest('.branch-picker')) return;
        this.isBranchDropdownOpen = false;
        this.activeBranchIndex = -1;
    }

    handleToggleBranchResults() {
        this.isBranchDropdownOpen = !this.isBranchDropdownOpen;
        this.activeBranchIndex = -1;
    }

    handleClearBranch() {
        this.branchSearch = '';
        this.clearBranchValue();
        this.isBranchDropdownOpen = !this.isBranchInputDisabled;
    }

    handleBranchOptionMouseDown(event) {
        event.preventDefault();
        this.handleBranchSelect(event);
    }

    handleBranchSelect(event) {
        this.selectBranchById(event.currentTarget.dataset.branchId);
    }

    selectBranchById(branchId) {
        const branch = this.assignedBranches.find(item => item.id === branchId);
        if (!branch) return;
        this.selectedBranchId = branch.id;
        this.branchSearch = branch.name;
        this.isBranchDropdownOpen = false;
        this.activeBranchIndex = -1;
        this.activityForm = {
            ...this.activityForm,
            branchId: branch.id, branchName: branch.name,
            state: branch.state, city: branch.city,
            callReplacement: '', callExceptionReason: '', exceptionJustification: ''
        };
    }

    handleBranchKeyDown(event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            this.isBranchDropdownOpen = false;
            this.activeBranchIndex = -1;
            return;
        }
        const branches = this.filteredBranches;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            this.isBranchDropdownOpen = true;
            if (branches.length) {
                const direction = event.key === 'ArrowDown' ? 1 : -1;
                this.activeBranchIndex = this.activeBranchIndex < 0
                    ? (direction > 0 ? 0 : branches.length - 1)
                    : (this.activeBranchIndex + direction + branches.length) % branches.length;
            }
        } else if (event.key === 'Enter' && this.showBranchResults) {
            event.preventDefault();
            const branch = branches[this.activeBranchIndex >= 0 ? this.activeBranchIndex : 0];
            if (branch) this.selectBranchById(branch.id);
        }
    }

    handleProspectSearch(event) {
        const prospectSearch = event.target.value;

        this.prospectSearch = prospectSearch;
        this.selectedProspectId = '';
        this.activityForm = {
            ...this.activityForm,
            prospect: prospectSearch,
            prospectId: '',
            prospectCompany: ''
        };

        this.scheduleProspectSearch(prospectSearch);
    }

    handleProspectFocus() {
        if (this.hasSelectedProspect) {
            return;
        }

        if (normalizeAgendaSearchText(this.prospectSearch).length >= 2) {
            if (this.prospectResults.length) {
                this.isProspectDropdownOpen = true;
            } else {
                this.scheduleProspectSearch(this.prospectSearch);
            }
        }
    }

    handleProspectBlur() {
        // eslint-disable-next-line @lwc/lwc/no-async-operation -- Permitir seleccionar una sugerencia antes de cerrar el listado.
        setTimeout(() => {
            this.isProspectDropdownOpen = false;
        }, 180);
    }

    scheduleProspectSearch(searchTerm) {
        this.resetProspectAutocomplete();

        if (normalizeAgendaSearchText(searchTerm).length < 2) {
            return;
        }

        const requestId = this.prospectSearchRequest;

        this.isProspectDropdownOpen = true;
        this.isSearchingProspects = true;
        // eslint-disable-next-line @lwc/lwc/no-async-operation -- Debounce cancelable del buscador de prospectos.
        this.prospectSearchTimer = setTimeout(() => {
            this.prospectSearchTimer = undefined;
            this.searchProspectOptions(searchTerm, requestId);
        }, 300);
    }

    async searchProspectOptions(searchTerm, requestId) {
        try {
            const prospects = await searchAssignedProspects(searchTerm);

            if (requestId !== this.prospectSearchRequest) {
                return;
            }

            this.prospectResults = prospects.map(prospect => ({
                id: prospect.key || prospect.Id,
                leadId: prospect.leadId || prospect.Id || '',
                name: prospect.name || prospect.Name,
                company: prospect.company || prospect.Company || 'Sin compañía',
                state: prospect.state || '',
                city: prospect.city || '',
                isHistorical: prospect.isHistorical === true,
                subtitle: prospect.isHistorical
                    ? ['Registrado en Agendas', prospect.city, prospect.state].filter(Boolean).join(' · ')
                    : `Compañía: ${prospect.company || prospect.Company || 'Sin compañía'}`
            }));
        } catch (error) {
            if (requestId !== this.prospectSearchRequest) {
                return;
            }

            console.error('Error buscando prospectos asignados:', error);
            this.prospectResults = [];
            this.prospectSearchError = error?.message ||
                'No fue posible buscar prospectos.';
        } finally {
            if (requestId === this.prospectSearchRequest) {
                this.isSearchingProspects = false;
            }
        }
    }

    async handleProspectSelect(event) {
        const prospectId = event.currentTarget.dataset.prospectId;
        const prospect = this.prospectResults.find(
            item => item.id === prospectId
        );

        if (!prospect) {
            return;
        }

        this.selectedProspectId = prospect.leadId;
        this.prospectSearch = prospect.name;
        this.activityForm = {
            ...this.activityForm,
            prospect: prospect.name,
            prospectId: prospect.leadId,
            prospectCompany: prospect.company
        };

        this.resetProspectAutocomplete();
        if (prospect.isHistorical) {
            const request = this.prospectSearchRequest;
            // Recuperar la misma ubicación mantiene la correlación de la
            // bitácora sin convertir la captura manual en un Lead nuevo.
            await this.loadProspectLocations();
            if (request !== this.prospectSearchRequest || !this.isProspectTarget ||
                this.prospectSearch !== prospect.name) return;
            const state = this.locationCatalog.find(item =>
                normalizeAgendaSearchText(item.value) === normalizeAgendaSearchText(resolveMexicanState(prospect.state)));
            const city = state?.cities.find(item =>
                normalizeAgendaSearchText(item.value) === normalizeAgendaSearchText(prospect.city));
            this.activityForm = { ...this.activityForm, state: state?.value || '', city: city?.value || '' };
            this.prospectStateSearch = state?.value || '';
            this.prospectCitySearch = city?.value || '';
            this.openLocationField = '';
            for (const field of ['state', 'city']) {
                this.template.querySelector(`[data-location="${field}"]`)?.setCustomValidity('');
            }
        }
    }

    resetProspectAutocomplete() {
        if (this.prospectSearchTimer) {
            clearTimeout(this.prospectSearchTimer);
            this.prospectSearchTimer = undefined;
        }

        this.prospectSearchRequest += 1;
        this.prospectResults = [];
        this.prospectSearchError = '';
        this.isSearchingProspects = false;
        this.isProspectDropdownOpen = false;
    }

    resetProspectSelection() {
        this.selectedProspectId = '';
        this.prospectSearch = '';
        this.resetProspectAutocomplete();
    }

    handleLookupClick(event) {
        // No inspeccionar nodos privados desde document: Salesforce retargetea
        // los eventos que cruzan el Shadow DOM. El límite se maneja localmente.
        event.stopPropagation();
        const lookup = event.currentTarget.dataset.lookup;
        if (lookup !== 'client') this.isClientDropdownOpen = false;
        if (lookup !== 'prospect') this.isProspectDropdownOpen = false;
        const clickedBranchControl = lookup === 'branch' &&
            this.template.querySelector('.branch-search-container')?.contains(event.target);
        if (!clickedBranchControl) {
            // La etiqueta y el espacio del campo deben cerrar la lista. Cancela
            // también la activación nativa del label para que no reabra el input.
            if (lookup === 'branch') event.preventDefault();
            this.isBranchDropdownOpen = false;
            this.activeBranchIndex = -1;
        }
    }

    handleDocumentClick() {
        this.closeOverdueList();
        this.openLocationField = '';
        this.isProspectDropdownOpen = false;
        this.isClientDropdownOpen = false;
        this.isBranchDropdownOpen = false;
        this.activeBranchIndex = -1;
    }

    disconnectedCallback() {
        if (this.weekScrollFrame != null) cancelAnimationFrame(this.weekScrollFrame);
        this.stopActivityModalViewportTracking();
        this.calendarResizeObserver?.disconnect();
        this.calendarResizeObserver = undefined;
        if (this.calendarResizeFrame != null) {
            cancelAnimationFrame(this.calendarResizeFrame);
            this.calendarResizeFrame = undefined;
        }
        this.disposeNotesSpeechRecognition();

        document.removeEventListener(
            'click',
            this.boundDocumentClickHandler
        );

        if (this.prospectSearchTimer) {
            clearTimeout(this.prospectSearchTimer);
            this.prospectSearchTimer = undefined;
        }

        this.prospectSearchRequest += 1;
        this.resetClientAutocomplete();
        this.branchLoadRequest += 1;

        if (this.calendar) {
            this.calendar.destroy();
            this.calendar = null;
        }

        this.libraryLoaded = false;
    }
}
