import { createElement } from 'lwc';
import AgendaTextEditor from 'c/agendaTextEditor';
import { agendaTextToPlain, appendAgendaDictation } from 'c/agendaUtils';

const flush = () => Promise.resolve();
describe('Editor de texto de Agendas sin archivos', () => {
    afterEach(() => document.body.replaceChildren());
    it('conserva formato y colores al editar, sin habilitar imágenes', async () => {
        const element = createElement('c-agenda-text-editor', { is: AgendaTextEditor });
        document.body.appendChild(element);
        await flush();
        const editor = element.shadowRoot.querySelector('lightning-input-rich-text');
        expect(editor.formats).toEqual(expect.arrayContaining(['bold', 'color', 'list', 'align', 'background']));
        expect(editor.formats).not.toContain('image');
        const onInput = jest.fn();
        element.addEventListener('input', onInput);
        const html = '<p><strong>Acuerdo</strong> <span style="color: red;">prioritario</span></p><ul><li>Enviar cotización</li></ul>';
        editor.value = html;
        editor.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(element.value).toBe(html);
        expect(onInput).toHaveBeenCalledTimes(1);
        expect(element.reportValidity()).toBe(true);
    });
    it('rechaza contenido vacío o demasiado largo y elimina contenido activo o imágenes pegadas', async () => {
        const element = createElement('c-agenda-text-editor', { is: AgendaTextEditor });
        element.required = true;
        document.body.appendChild(element);
        await flush();
        const editor = element.shadowRoot.querySelector('lightning-input-rich-text');
        editor.value = '<p><br></p>';
        editor.dispatchEvent(new CustomEvent('change'));
        expect(element.reportValidity()).toBe(false);
        editor.value = '<p onclick="alert(1)">Texto<img src="https://example.test/x.png"></p><script>alert(1)</script>';
        editor.dispatchEvent(new CustomEvent('change'));
        expect(element.value).toBe('<p>Texto</p>');
        element.maxLength = 5;
        expect(element.reportValidity()).toBe(false);
        const paste = new CustomEvent('paste', { cancelable: true });
        Object.defineProperty(paste, 'clipboardData', { value: { files: [{}] } });
        element.dispatchEvent(paste);
        expect(paste.defaultPrevented).toBe(true);
    });
    it('muestra notas históricas sin interpretarlas como HTML y conserva los saltos', async () => {
        const element = createElement('c-agenda-text-editor', { is: AgendaTextEditor });
        element.readOnly = true;
        element.value = 'Enviar a <cliente> & compras\nSin descuento';
        document.body.appendChild(element);
        await flush();
        expect(element.shadowRoot.querySelector('lightning-input-rich-text')).toBeNull();
        expect(element.shadowRoot.querySelector('lightning-formatted-rich-text').value)
            .toBe('Enviar a &lt;cliente&gt; &amp; compras<br>Sin descuento');
        expect(element.value).toBe('Enviar a <cliente> & compras\nSin descuento');
    });
    it('dicta sin destruir el formato previo y exporta texto limpio con listas', () => {
        const value = '<p><strong>Acuerdos</strong></p><ul><li>Cotización</li><li>Entrega</li></ul>';
        expect(agendaTextToPlain(value)).toBe('Acuerdos\nCotización\nEntrega');
        const result = appendAgendaDictation(value, 'Precio < 10 & sin descuento', 32768);
        expect(result).toContain(value);
        expect(result).toContain('<p>Precio &lt; 10 &amp; sin descuento</p>');
        expect(appendAgendaDictation('Nota inicial', 'Nueva frase', 32768)).toBe('Nota inicial Nueva frase');
    });
});
