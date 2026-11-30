import { TextDecoder, TextEncoder } from 'util';
import { ACTIVITY_EXCEL_COLUMNS, buildActivityExcel, downloadActivityExcel } from '../agendaActivityExcel';
const XLSX = require('../../../staticresources/sheetjs.js');
global.TextDecoder = TextDecoder;
global.TextEncoder = TextEncoder;

const activity = (overrides = {}) => ({
    date: '2026-11-30', folio: 'ACT-000001', ejecutivo: 'Ejecutivo de prueba',
    title: 'Visita comercial', activityType: 'Visita', partyType: 'Cliente',
    partyName: 'Cliente de prueba', branchName: 'Sucursal norte',
    state: 'Nuevo León', city: 'Monterrey', status: 'Programada',
    followUp: true, notes: 'Revisión comercial.', justification: '', originalActivity: '',
    ...overrides
});
function exported(records) {
    const bytes = buildActivityExcel(XLSX, records);
    const zip = XLSX.CFB.read(bytes, { type: 'buffer' });
    const xml = path => new TextDecoder().decode(XLSX.CFB.find(zip, `/${path}`).content);
    return { bytes, xml, sheet: XLSX.read(bytes, { type: 'array' }).Sheets.Actividades };
}
describe('Excel de Desglose de actividades', () => {
    it('conserva las 15 columnas de la tabla y solo el título sobre los encabezados', () => {
        const { sheet, xml } = exported([activity()]);
        expect(sheet.A2.v).toBe('Actividades de Agenda');
        expect(ACTIVITY_EXCEL_COLUMNS).toHaveLength(15);
        expect(XLSX.utils.sheet_to_json(sheet, { header: 1, range: 3 })[0])
            .toEqual(ACTIVITY_EXCEL_COLUMNS.map(([label]) => label));
        expect(sheet.G4.v).toBe('Cliente / Prospecto');
        expect(xml('xl/worksheets/sheet1.xml')).not.toMatch(/Fuente:|registros vigentes|Sin filtros/);
    });
    it('exporta fechas numéricas, acentos, seguimiento y todas las filas recibidas', () => {
        const { sheet } = exported([activity(), activity({ followUp: false, partyType: 'Prospecto', branchName: '', originalActivity: 'ACT-000000' })]);
        expect(sheet.A5.t).toBe('n');
        expect(sheet.A5.w).toBe('30/11/2026');
        expect(sheet.I5.v).toBe('Nuevo León');
        expect(sheet.L5.v).toBe('Sí');
        expect(sheet.L6.v).toBe('No');
        expect(sheet.H6.v).toBe('');
        expect(sheet.O6.v).toBe('ACT-000000');
        expect(sheet['!ref']).toBe('A1:O6');
    });
    it('persiste colores, filas alternas, filtros, paneles inmovilizados y ajuste de texto en el XLSX real', () => {
        const { xml } = exported(['Programada', 'Completada', 'Cancelada', 'Reagendada'].map(status => activity({ status })));
        const sheetXml = xml('xl/worksheets/sheet1.xml');
        expect(sheetXml).toContain('showGridLines="0"');
        expect(sheetXml).toContain('xSplit="2" ySplit="4"');
        expect(sheetXml).toContain('<autoFilter ref="A4:O8"');
        expect(sheetXml).toMatch(/r="A4"[^>]*s="5"/);
        expect(sheetXml).toMatch(/r="B5"[^>]*s="1"/);
        expect(sheetXml).toMatch(/r="B6"[^>]*s="2"/);
        [7, 8, 9, 10].forEach((style, i) => expect(sheetXml).toMatch(new RegExp(`r="K${i + 5}"[^>]*s="${style}"`)));
        expect(xml('xl/styles.xml')).toContain('FF174A73');
        expect(xml('xl/styles.xml')).toContain('wrapText="1"');
    });
    it('no convierte notas o títulos en fórmulas ni pierde signos o texto XML', () => {
        const { sheet, xml } = exported([activity({ title: '=1+1', notes: 'A < B & C > D\n+texto @correo' })]);
        expect(sheet.D5.t).toBe('s');
        expect(sheet.D5.v).toBe('=1+1');
        expect(sheet.D5.f).toBeUndefined();
        expect(sheet.M5.v).toBe('A < B & C > D\n+texto @correo');
        expect(xml('xl/worksheets/sheet1.xml')).not.toContain('<f>');
    });
    it('admite un conjunto vacío sin crear datos ficticios', () => {
        const { sheet } = exported([]);
        expect(sheet.A4.v).toBe('Fecha');
        expect(sheet.A5).toBeUndefined();
    });
    it('descarga un XLSX y libera la URL temporal después de iniciar la descarga', () => {
        jest.useFakeTimers();
        URL.createObjectURL = jest.fn(() => 'blob:test');
        URL.revokeObjectURL = jest.fn();
        const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        downloadActivityExcel(new Uint8Array([1, 2]), 'Actividades.xlsx');
        expect(URL.createObjectURL.mock.calls[0][0].type).toBe('application/octet-stream');
        expect(click).toHaveBeenCalledTimes(1);
        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
        expect(document.querySelector('a[download]')).toBeNull();
        jest.runAllTimers();
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test');
        click.mockRestore();
        jest.useRealTimers();
    });
});
