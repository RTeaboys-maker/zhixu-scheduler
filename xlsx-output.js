'use strict';
// Minimal writer for the five fixed report layouts. Only generated workbook parts
// enter the ZIP and every user-provided value is a literal string, never a formula.
function xlsxOutput(zip,X) {
  const xml=x=>String(x).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const ref=(r,c)=>X.utils.encode_cell({r:r-1,c:c-1});
  const each=(items,fn)=>items.map((x,i)=>fn(x,i+1)).join('');
  const styles=`<styleSheet xmlns="${ns}">
    <fonts count="3">${each([10,10,15],(size,i)=>`<font>${i>1?'<b/>':''}<sz val="${size}"/><name val="微软雅黑"/></font>`)}</fonts>
    <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${each(['FFF0F5FB','FFE1EDF8'],color=>`<fill><patternFill patternType="solid"><fgColor rgb="${color}"/><bgColor indexed="64"/></patternFill></fill>`)}</fills>
    <borders count="2"><border/><border>${each(['left','right','top','bottom'],side=>`<${side} style="thin"><color rgb="FF87919F"/></${side}>`)}</border></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${each([0,2,3],(fill,i)=>`<xf numFmtId="0" fontId="${i-1}" fillId="${fill}" borderId="1" xfId="0" applyFont="1" applyAlignment="1" applyBorder="1" applyFill="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>`)}</cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`;
  class Sheet {
    constructor(name,x,y){
      Object.assign(this,{name,x,y,rows:[],merges:[],breaks:[],pageSetup:{fitToHeight:0}});
    }
    get rowCount(){return this.rows.length}
    addRow(values,height=24,style=0){
      this.rows.push({values,height,style});
      return this.rowCount;
    }
    getCell(address){
      const {r,c}=X.utils.decode_cell(address),a=this.rows[r].values;
      return {get value(){return a[c]},set value(v){a[c]=v}};
    }
    mergeCells(r,c,end,last){
      this.merges.push(ref(r,c)+':'+ref(end,last));
      for(let n=r;n<=end;n++)for(let j=c;j<=last;j++)if(n!==r||j!==c)this.rows[n-1].values[j-1]='';
    }
    content(){
      const {x,y,rows,columns,merges,breaks,pageSetup}=this;
      if(columns.length>16384||rows.length>1048576)throw Error('超出 Excel 工作表大小限制');
      const pane=x||y?`<pane xSplit="${x}" ySplit="${y}" topLeftCell="${ref(y+1,x+1)}" activePane="bottomRight" state="frozen"/>`:'';
      const data=each(rows,({height,values,style},r)=>{
        const cells=each(values,(value,c)=>{
          const address=`r="${ref(r,c)}" s="${style+1}"`;
          if(typeof value==='number'&&Number.isFinite(value))return `<c ${address}><v>${value}</v></c>`;
          if(value==null||value==='')return `<c ${address}/>`;
          return `<c ${address} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
        });
        return `<row r="${r}" ht="${height}" customHeight="1">${cells}</row>`;
      });
      return `<worksheet xmlns="${ns}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
        <sheetViews><sheetView workbookViewId="0" showGridLines="0">${pane}</sheetView></sheetViews>
        <cols>${each(columns,({width},c)=>`<col min="${c}" max="${c}" width="${Math.min(width,255)}" customWidth="1"/>`)}</cols>
        <sheetData>${data}</sheetData>
        ${merges.length?`<mergeCells count="${merges.length}">${each(merges,v=>`<mergeCell ref="${v}"/>`)}</mergeCells>`:''}
        <pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>
        <pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="${pageSetup.fitToHeight}"/>
        ${breaks.length?`<rowBreaks count="${breaks.length}" manualBreakCount="${breaks.length}">${each(breaks,b=>`<brk id="${b}" max="16383" man="1"/>`)}</rowBreaks>`:''}
      </worksheet>`;
    }
  }
  class Workbook {
    constructor(){this.worksheets=[];this.xlsx={writeBuffer:()=>this.serialize()}}
    addWorksheet(name,x,y){
      const s=new Sheet(name,x,y);this.worksheets.push(s);return s;
    }
    serialize(){
      const files={},ss=this.worksheets;
      const add=(file,content)=>{files[file]=zip.strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+content)};
      const relationships=items=>`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${each(items,([type,file],id)=>`<Relationship Id="rId${id}" Type="${rel}/${type}" Target="${file}"/>`)}</Relationships>`;
      const types=[['workbook.xml','sheet.main'],['styles.xml','styles']];
      add('_rels/.rels',relationships([['officeDocument','xl/workbook.xml']]));
      add('xl/styles.xml',styles);
      const links=ss.map((sheet,i)=>{
        const file=`worksheets/sheet${i+1}.xml`;
        add('xl/'+file,sheet.content());types.push([file,'worksheet']);return ['worksheet',file];
      });
      add('xl/_rels/workbook.xml.rels',relationships([...links,['styles','styles.xml']]));
      const titles=ss[0].pageSetup.printTitlesRow?'<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">Sheet1!$1:$1</definedName></definedNames>':'';
      add('xl/workbook.xml',`<workbook xmlns="${ns}" xmlns:r="${rel}"><bookViews><workbookView/></bookViews><sheets>${each(ss,(s,i)=>`<sheet name="${xml(s.name)}" sheetId="${i}" r:id="rId${i}"/>`)}</sheets>${titles}</workbook>`);
      add('[Content_Types].xml',`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${each(types,([file,type])=>`<Override PartName="/xl/${file}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`)}</Types>`);
      return zip.zipSync(files,{level:6});
    }
  }
  return {Workbook};
}
if(typeof module!=='undefined')module.exports=xlsxOutput(require('fflate'),require('@e965/xlsx'));
