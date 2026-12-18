import { LightningElement, api } from 'lwc';
import { buildSplitWeek } from './splitWeekLayout';

export default class AgendaSplitWeek extends LightningElement {
    _events = [];
    @api get events() { return this._events; }
    set events(value) { this._events = value || []; this.selectedGroup = undefined; }
    @api startDate;
    @api selectedDate;
    @api fallbackName;
    selectedGroup;
    pendingFocus = false;
    _start;
    get layout() {
        return this.startDate
            ? buildSplitWeek(this.events, this.startDate, this.fallbackName, this.selectedDate)
            : { people: [], bannerRows: 1 };
    }
    get people() { return this.layout.people; }
    get hasPeople() { return this.people.length > 0; }
    get boardStyle() { return `--people:${Math.max(1, this.people.length)};--banner-height:${this.layout.bannerRows * 28 + 8}px;`; }
    get hours() { return Array.from({ length: 24 }, (_, hour) => ({ key: hour, label: `${String(hour).padStart(2, '0')}:00` })); }
    @api scrollToMinute(minute, behavior) {
        const scroller = this.template.querySelector('.split-scroll');
        if (!scroller) return;
        const height = scroller.querySelector('.axis-hours').offsetHeight || 24 * 56;
        const top = height * minute / 1440;
        if (behavior && scroller.scrollTo) scroller.scrollTo({ top, behavior });
        else scroller.scrollTop = top;
    }
    renderedCallback() {
        if (this._start !== this.startDate && this.startDate) {
            this._start = this.startDate;
            this.scrollToMinute(7 * 60);
        }
        if (this.pendingFocus) {
            this.pendingFocus = false;
            this.template.querySelector('.split-dialog-close')?.focus();
        }
    }
    selectActivity(event) {
        this.selectedGroup = undefined;
        this.dispatchEvent(new CustomEvent('activityselect', { detail: { id: event.currentTarget.dataset.id } }));
    }
    createActivity(event) {
        this.dispatchEvent(new CustomEvent('datepick', { detail: { date: event.currentTarget.dataset.date } }));
    }
    openGroup(event) {
        const key = event.currentTarget.dataset.group;
        const groups = this.people.flatMap(person => person.days.flatMap(day => day.groups));
        this.selectedGroup = groups.find(group => group.key === key);
        this.pendingFocus = true;
    }
    closeGroup() {
        const key = this.selectedGroup?.key;
        this.selectedGroup = undefined;
        Array.from(this.template.querySelectorAll('[data-group]')).find(button => button.dataset.group === key)?.focus();
    }
    handleBackdrop(event) { if (event.target === event.currentTarget) this.closeGroup(); }
    handleDialogKey(event) {
        if (event.key === 'Escape') { event.stopPropagation(); this.closeGroup(); }
        if (event.key === 'Tab') {
            const buttons = Array.from(this.template.querySelectorAll('.split-dialog button'));
            const first = buttons[0], last = buttons[buttons.length - 1];
            if (event.shiftKey && event.target === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && event.target === last) { event.preventDefault(); first.focus(); }
        }
    }
}
