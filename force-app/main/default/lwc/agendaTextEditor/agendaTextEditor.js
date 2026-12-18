import { LightningElement, api } from 'lwc';
import { agendaTextToHtml, hasAgendaText, sanitizeAgendaText } from 'c/agendaUtils';

export default class AgendaTextEditor extends LightningElement {
    @api name;
    @api label = 'Texto';
    @api placeholder = '';
    @api readOnly = false;
    @api required = false;
    @api maxLength = 32768;
    _value = '';
    errorMessage = '';
    formats = ['font', 'size', 'bold', 'italic', 'underline', 'strike', 'color',
        'background', 'list', 'indent', 'align', 'link', 'clean', 'blockquote', 'script'];

    @api get value() { return this._value; }
    set value(value) { this._value = String(value || ''); }
    get htmlValue() { return agendaTextToHtml(this._value); }
    get valid() { return !this.errorMessage; }

    handleHighlight() {
        const editor = this.template.querySelector('lightning-input-rich-text');
        const current = editor.getFormat();
        editor.setFormat({ background: current.background === '#fff59d' ? false : '#fff59d' });
    }

    connectedCallback() {
        this.addEventListener('drop', this.blockFiles);
        this.addEventListener('paste', this.blockFiles);
    }
    disconnectedCallback() {
        this.removeEventListener('drop', this.blockFiles);
        this.removeEventListener('paste', this.blockFiles);
    }
    blockFiles = event => {
        const transfer = event.clipboardData || event.dataTransfer;
        if (transfer?.files?.length || Array.from(transfer?.items || []).some(item => item.kind === 'file')) {
            event.preventDefault();
            event.stopPropagation();
        }
    };

    @api focus() { this.template.querySelector('lightning-input-rich-text')?.focus(); }
    @api reportValidity() {
        if (this.readOnly) return true;
        this.errorMessage = this.required && !hasAgendaText(this._value)
            ? 'Completa este campo.'
            : this._value.length > this.maxLength
                ? `El texto y su formato no pueden exceder ${this.maxLength} caracteres.` : '';
        return !this.errorMessage;
    }
    handleChange(event) {
        event.stopPropagation();
        const clean = sanitizeAgendaText(event.detail?.value ?? event.target.value);
        this._value = hasAgendaText(clean) ? clean : '';
        this.reportValidity();
        this.dispatchEvent(new CustomEvent('input', { detail: { value: this._value } }));
    }
}
