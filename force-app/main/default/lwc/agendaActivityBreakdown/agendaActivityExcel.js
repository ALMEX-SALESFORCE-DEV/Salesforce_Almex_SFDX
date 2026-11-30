// Utiliza el contenedor ZIP público de SheetJS, sin sustituir el recurso
// compartido ni añadir otra librería a los demás proyectos.
export const ACTIVITY_EXCEL_COLUMNS = [
    ['Fecha', 'date', 14],
    ['Ejecutivo', 'ejecutivo', 30],
    ['Título', 'title', 38],
    ['Tipo de actividad', 'activityType', 24],
    ['Relación', 'partyType', 16],
    ['Cliente / Prospecto', 'partyName', 42],
    ['Sucursal', 'branchName', 42],
    ['Estado', 'state', 24],
    ['Estatus', 'status', 19],
    ['Seguimiento', 'followUp', 18],
    ['Notas', 'notes', 70]
];

const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="4">
<font><sz val="10"/><color rgb="FF243746"/><name val="Arial"/></font>
<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
<font><b/><sz val="16"/><color rgb="FF174A73"/><name val="Arial"/></font>
<font><b/><sz val="10"/><color rgb="FF174A73"/><name val="Arial"/></font>
</fonts>
<fills count="8">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF0F5FA"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF174A73"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE8F1FC"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE6F3EA"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFBE9E9"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF0EAFB"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="3">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right style="thin"><color rgb="FFFFFFFF"/></right><top/><bottom/><diagonal/></border>
<border><left/><right/><top/><bottom style="thin"><color rgb="FFB4C8D8"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="11">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" horizontal="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1" applyAlignment="1"><alignment vertical="top" horizontal="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="3" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="5" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="6" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="7" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>
</styleSheet>`;

function excelDate(value) {
    if (!value) return '';
    const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
    const timestamp = Date.UTC(year, month - 1, day);
    return Number.isFinite(timestamp) ? timestamp / 86400000 + 25569 : '';
}

export function buildActivityExcel(XLSX, activities) {
    const data = activities.map(activity => ACTIVITY_EXCEL_COLUMNS.map(([, field]) => {
        if (field === 'date') return excelDate(activity.date);
        if (field === 'followUp') return activity.followUp ? 'Sí' : 'No';
        // aoa_to_sheet conserva estas cadenas como texto, no como fórmulas.
        return String(activity[field] ?? '');
    }));
    const worksheet = XLSX.utils.aoa_to_sheet([
        [], ['Actividades de Agenda'], [],
        ACTIVITY_EXCEL_COLUMNS.map(([label]) => label), ...data
    ]);
    worksheet['!cols'] = ACTIVITY_EXCEL_COLUMNS.map(([, , width]) => ({ wch: width }));
    worksheet['!rows'] = [{ hpt: 12 }, { hpt: 30 }, { hpt: 12 }, { hpt: 32 }, ...data.map(row => {
        const lines = Math.max(...row.map((value, index) => String(value).split('\n')
            .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / (ACTIVITY_EXCEL_COLUMNS[index][2] - 3))), 0)));
        return { hpt: Math.min(400, Math.max(32, lines * 14 + 10)) };
    })];
    const lastRow = activities.length + 4;
    const lastColumn = XLSX.utils.encode_col(ACTIVITY_EXCEL_COLUMNS.length - 1);
    const statusColumn = XLSX.utils.encode_col(
        ACTIVITY_EXCEL_COLUMNS.findIndex(([, field]) => field === 'status')
    );
    worksheet['!autofilter'] = { ref: `A4:${lastColumn}${lastRow}` };
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Actividades');
    const bytes = XLSX.write(workbook, { type: 'array', bookType: 'xlsx', cellStyles: true });
    const zip = XLSX.CFB.read(new Uint8Array(bytes), { type: 'buffer' });
    const entry = XLSX.CFB.find(zip, '/xl/worksheets/sheet1.xml');
    let xml = new TextDecoder().decode(entry.content);
    const view = '<sheetViews><sheetView workbookViewId="0" showGridLines="0">' +
        '<pane xSplit="2" ySplit="4" topLeftCell="C5" activePane="bottomRight" state="frozen"/>' +
        '<selection pane="bottomRight" activeCell="C5" sqref="C5"/>' +
        '</sheetView></sheetViews>';
    xml = xml.replace(/<sheetViews\b[^>]*>[\s\S]*?<\/sheetViews>/, view);
    const statusStyles = { Programada: 7, Completada: 8, Cancelada: 9, Reagendada: 10 };
    xml = xml.replace(/<c\b([^>]*\br="([A-Z]+)(\d+)"[^>]*)>/g, (tag, attributes, column, number) => {
        const row = Number(number);
        let style = row === 2 ? 6 : row === 4 ? 5 : 0;
        if (row > 4) {
            const band = (row - 5) % 2;
            style = column === 'A' ? 3 + band : 1 + band;
            if (column === statusColumn) style = statusStyles[activities[row - 5]?.status] || style;
        }
        return `<c${attributes.replace(/\s+s="\d+"/g, '')} s="${style}">`;
    });
    const encoder = new TextEncoder();
    const root = zip.FullPaths[0];
    XLSX.CFB.utils.cfb_add(zip, `${root}xl/worksheets/sheet1.xml`, encoder.encode(xml));
    XLSX.CFB.utils.cfb_add(zip, `${root}xl/styles.xml`, encoder.encode(stylesXml));
    return new Uint8Array(XLSX.CFB.write(zip, { fileType: 'zip', compression: true }));
}

export function downloadActivityExcel(bytes, fileName) {
    const url = URL.createObjectURL(new Blob([bytes], {
        // MIME binario permitido por Lightning Web Security. El archivo sigue
        // siendo un XLSX auténtico con su extensión correspondiente.
        type: 'application/octet-stream'
    }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    try {
        anchor.click();
    } finally {
        anchor.remove();
        // Permite que el navegador comience la descarga antes de liberar la URL.
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}
