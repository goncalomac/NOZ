'use strict';
/* NOZ: the Excel file. Readable sheets with charts, plus one sheet with an encrypted copy the app can restore.
   Loaded only when needed. No outside library: an .xlsx is a zip of small XML files. */

/* ---------- zip ---------- */
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return u=>{let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=t[(c^u[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0}})();
const pipe=async(u,s)=>new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(s)).arrayBuffer());
async function zip(files){const parts=[],dir=[];let at=0;
 for(const[name,text]of files){const n=te.encode(name),raw=te.encode(text),z=await pipe(raw,new CompressionStream('deflate-raw')),h=new DataView(new ArrayBuffer(26));
  h.setUint16(0,20,true);h.setUint16(2,0x800,true);h.setUint16(4,8,true);h.setUint16(6,0,true);h.setUint16(8,0x5C21,true);h.setUint32(10,CRC(raw),true);h.setUint32(14,z.length,true);h.setUint32(18,raw.length,true);h.setUint16(22,n.length,true);
  const head=new Uint8Array(h.buffer);parts.push(new Uint8Array([80,75,3,4]),head,n,z);
  const c=new Uint8Array(46);c.set([80,75,1,2,20,0]);c.set(head,6);new DataView(c.buffer).setUint32(42,at,true);dir.push(c,n);at+=30+n.length+z.length}
 const size=dir.reduce((s,x)=>s+x.length,0),e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054B50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,size,true);e.setUint32(16,at,true);
 return new Blob([...parts,...dir,e.buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})}
// Reads every text part of the workbook.
async function unzip(buf){const u=new Uint8Array(buf),v=new DataView(buf),out=[];let e=u.length-22;while(e>=0&&v.getUint32(e,true)!==0x06054B50)e--;if(e<0)throw new Error('zip');
 let p=v.getUint32(e+16,true);for(let i=v.getUint16(e+10,true);i>0;i--){if(v.getUint32(p,true)!==0x02014B50)throw new Error('zip');
  const how=v.getUint16(p+10,true),len=v.getUint32(p+20,true),nl=v.getUint16(p+28,true),at=v.getUint32(p+42,true),name=td.decode(u.subarray(p+46,p+46+nl));
  if(/^xl\/(sharedStrings|worksheets\/[^/]+)\.xml$/.test(name)){const s=at+30+v.getUint16(at+26,true)+v.getUint16(at+28,true),d=u.subarray(s,s+len);out.push(td.decode(how?await pipe(d,new DecompressionStream('deflate-raw')):d))}
  p+=46+nl+v.getUint16(p+30,true)+v.getUint16(p+32,true)}
 return out}

/* ---------- workbook ---------- */
const xe=s=>String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const colL=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s};
const serial=d=>Math.round(Date.parse(d+'T00:00:00Z')/864e5)+25569;
const XH='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n',NS='http://schemas.openxmlformats.org/',REL=NS+'officeDocument/2006/relationships';
const INK='18202B',GREY='6B7480',RULE='E3E6E1',PALE='F4F5F2',BLUE='2F4BE8',GREEN='2E8B6A',RED='C0392B',EURF='#,##0.00 "€"';
function book(){const fonts=[],fills=['<fill><patternFill patternType="none"/></fill>','<fill><patternFill patternType="gray125"/></fill>'],borders=['<border><left/><right/><top/><bottom/><diagonal/></border>'],fmts=[],xfs=[],ss=new Map(),sheets=[],names=[];
 const idx=(l,x)=>{let i=l.indexOf(x);if(i<0)i=l.push(x)-1;return i};
 // o: b bold, sz size, c colour, bg fill, f number format, h align, wrap, bt/bb rule above/below
 const style=(o={})=>{const f=idx(fonts,`<font>${o.b?'<b/>':''}<sz val="${o.sz||10}"/><color rgb="FF${o.c||INK}"/><name val="Arial"/><family val="2"/></font>`),
   g=o.bg?idx(fills,`<fill><patternFill patternType="solid"><fgColor rgb="FF${o.bg}"/><bgColor indexed="64"/></patternFill></fill>`):0,
   ln=(t,c)=>c?`<${t} style="thin"><color rgb="FF${c}"/></${t}>`:`<${t}/>`,b=idx(borders,`<border><left/><right/>${ln('top',o.bt)}${ln('bottom',o.bb)}<diagonal/></border>`),n=o.f?164+idx(fmts,o.f):0;
  return idx(xfs,`<xf numFmtId="${n}" fontId="${f}" fillId="${g}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="${o.wrap?'top':'center'}"${o.h?` horizontal="${o.h}"`:''}${o.i?' indent="1"':''}${o.wrap?' wrapText="1"':''}/></xf>`)};
 style();
 const str=s=>{if(!ss.has(s))ss.set(s,ss.size);return ss.get(s)};
 const cell=(c,ref)=>{if(c==null)return'';const s=style(c.s);if(c.f)return`<c r="${ref}" s="${s}"${typeof c.v==='string'?' t="str"':''}><f>${xe(c.f)}</f><v>${xe(c.v)}</v></c>`;
  if(c.v==null||c.v==='')return`<c r="${ref}" s="${s}"/>`;return typeof c.v==='number'?`<c r="${ref}" s="${s}"><v>${c.v}</v></c>`:`<c r="${ref}" s="${s}" t="s"><v>${str(c.v)}</v></c>`};
 return{names,add:o=>sheets.push(o),async blob(){const F=[],types=[],q=(p,t)=>types.push(`<Override PartName="/${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`),rel=l=>XH+`<Relationships xmlns="${NS}package/2006/relationships">${l.map(([t,g],i)=>`<Relationship Id="rId${i+1}" Type="${REL}/${t}" Target="${g}"/>`).join('')}</Relationships>`;let ch=0,tb=0,dr=0;
  sheets.forEach((s,i)=>{const n=i+1,links=[];let tail='';
   const rows=s.rows.map((r,y)=>r&&(r.length||r.h)?`<row r="${y+1}"${r.h?` ht="${r.h}" customHeight="1"`:''}>${r.map((c,x)=>cell(c,colL(x)+(y+1))).join('')}</row>`:'').join('');
   if(s.charts){dr++;links.push(['drawing',`../drawings/drawing${dr}.xml`]);tail+=`<drawing r:id="rId${links.length}"/>`;q(`xl/drawings/drawing${dr}.xml`,'drawing');
    F.push([`xl/drawings/drawing${dr}.xml`,XH+`<xdr:wsDr xmlns:xdr="${NS}drawingml/2006/spreadsheetDrawing" xmlns:a="${NS}drawingml/2006/main">${s.charts.map((c,k)=>`<xdr:twoCellAnchor>${['from','to'].map((t,j)=>`<xdr:${t}><xdr:col>${c.at[j*2]}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${c.at[j*2+1]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${t}>`).join('')}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${k+2}" name="Gráfico ${k+1}" descr="${xe(c.title)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${NS}drawingml/2006/chart"><c:chart xmlns:c="${NS}drawingml/2006/chart" xmlns:r="${REL}" r:id="rId${k+1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`).join('')}</xdr:wsDr>`]);
    F.push([`xl/drawings/_rels/drawing${dr}.xml.rels`,rel(s.charts.map((c,k)=>['chart',`../charts/chart${ch+k+1}.xml`]))]);
    s.charts.forEach(c=>{ch++;q(`xl/charts/chart${ch}.xml`,'drawingml.chart');F.push([`xl/charts/chart${ch}.xml`,chartXml(c)])})}
   if(s.table){tb++;links.push(['table',`../tables/table${tb}.xml`]);tail+=`<tableParts count="1"><tablePart r:id="rId${links.length}"/></tableParts>`;q(`xl/tables/table${tb}.xml`,'spreadsheetml.table');const t=s.table;
    F.push([`xl/tables/table${tb}.xml`,XH+`<table xmlns="${NS}spreadsheetml/2006/main" id="${tb}" name="${t.name}" displayName="${t.name}" ref="${t.ref}" totalsRowShown="0"><autoFilter ref="${t.ref}"/><tableColumns count="${t.cols.length}">${t.cols.map((c,k)=>`<tableColumn id="${k+1}" name="${xe(c)}"/>`).join('')}</tableColumns><tableStyleInfo showFirstColumn="0" showLastColumn="0" showRowStripes="0" showColumnStripes="0"/></table>`])}
   F.push([`xl/worksheets/sheet${n}.xml`,XH+`<worksheet xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${REL}"><sheetPr><tabColor rgb="FF${s.tab}"/><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0"${i?'':' tabSelected="1"'} workbookViewId="0">${s.freeze?`<pane ${s.fx?`xSplit="${s.fx}" `:''}ySplit="${s.freeze}" topLeftCell="${colL(s.fx||0)}${s.freeze+1}" activePane="${s.fx?'bottomRight':'bottomLeft'}" state="frozen"/>`:''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18" customHeight="1"/><cols>${s.cols.map((w,k)=>`<col min="${k+1}" max="${k+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData>${s.merge?`<mergeCells count="${s.merge.length}">${s.merge.map(m=>`<mergeCell ref="${m}"/>`).join('')}</mergeCells>`:''}${s.cf||''}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${s.land?'landscape':'portrait'}" fitToWidth="1" fitToHeight="${s.one?1:0}"/>${tail}</worksheet>`]);q(`xl/worksheets/sheet${n}.xml`,'spreadsheetml.worksheet');
   if(links.length)F.push([`xl/worksheets/_rels/sheet${n}.xml.rels`,rel(links)])});
  const N=sheets.length;q('xl/workbook.xml','spreadsheetml.sheet.main');q('xl/styles.xml','spreadsheetml.styles');q('xl/sharedStrings.xml','spreadsheetml.sharedStrings');const set=(t,l)=>`<${t} count="${l.length}">${l.join('')}</${t}>`;
  F.push(['xl/workbook.xml',XH+`<workbook xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s,i)=>`<sheet name="${xe(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets><definedNames>${names.map(([n,r])=>`<definedName name="${n}">${xe(r)}</definedName>`).join('')}</definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
   ['xl/_rels/workbook.xml.rels',rel([...sheets.map((s,i)=>['worksheet',`worksheets/sheet${i+1}.xml`]),['styles','styles.xml'],['sharedStrings','sharedStrings.xml']])],
   ['xl/styles.xml',XH+`<styleSheet xmlns="${NS}spreadsheetml/2006/main">${set('numFmts',fmts.map((f,i)=>`<numFmt numFmtId="${164+i}" formatCode="${xe(f)}"/>`))}${set('fonts',fonts)}${set('fills',fills)}${set('borders',borders)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${set('cellXfs',xfs)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
   ['xl/sharedStrings.xml',XH+`<sst xmlns="${NS}spreadsheetml/2006/main" uniqueCount="${ss.size}">${[...ss.keys()].map(s=>`<si><t xml:space="preserve">${xe(s)}</t></si>`).join('')}</sst>`],['_rels/.rels',rel([['officeDocument','xl/workbook.xml']])]);
  F.unshift(['[Content_Types].xml',XH+`<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.join('')}</Types>`]);
  return zip(F)}}}
// c: type col|bar|line, title, cats {ref,v}, series [{name,nref,ref,v,color}], fmt
function chartXml(c){const ink=(sz,b,col)=>`<a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}" b="${b}"><a:solidFill><a:srgbClr val="${col}"/></a:solidFill><a:latin typeface="Arial"/></a:defRPr></a:pPr>`,tx=(sz,b,col)=>`<c:txPr>${ink(sz,b,col)}<a:endParaRPr lang="pt-PT"/></a:p></c:txPr>`;
 const cache=(l,t)=>`<c:ptCount val="${l.length}"/>${l.map((v,i)=>`<c:pt idx="${i}"><c:v>${t?xe(v):v}</c:v></c:pt>`).join('')}`,sref=(r,l)=>`<c:strRef><c:f>${xe(r)}</c:f><c:strCache>${cache(l,1)}</c:strCache></c:strRef>`,fill=k=>`<a:solidFill><a:srgbClr val="${k}"/></a:solidFill>`,line=c.type==='line';
 const lbl=`<c:dLbls>${line?`<c:dLbl><c:idx val="${c.cats.v.length-1}"/><c:numFmt formatCode="${xe(c.fmt)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${tx(900,1,INK)}<c:dLblPos val="t"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbl>`:c.type==='bar'?`<c:numFmt formatCode="${xe(c.fmt)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${tx(900,0,INK)}<c:dLblPos val="outEnd"/>`:''}<c:showLegendKey val="0"/><c:showVal val="${c.type==='bar'?1:0}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`;
 const ser=c.series.map((s,i)=>`<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx>${sref(s.nref,[s.name])}</c:tx><c:spPr>${line?`<a:ln w="25400" cap="rnd">${fill(s.color)}<a:round/></a:ln>`:fill(s.color)}</c:spPr>${line?`<c:marker><c:symbol val="circle"/><c:size val="7"/><c:spPr>${fill(s.color)}<a:ln w="9525">${fill('FFFFFF')}</a:ln></c:spPr></c:marker>`:'<c:invertIfNegative val="0"/>'}${lbl}<c:cat>${c.cats.f?`<c:numRef><c:f>${xe(c.cats.ref)}</c:f><c:numCache><c:formatCode>${c.cats.f}</c:formatCode>${cache(c.cats.v)}</c:numCache></c:numRef>`:sref(c.cats.ref,c.cats.v)}</c:cat><c:val><c:numRef><c:f>${xe(s.ref)}</c:f><c:numCache><c:formatCode>General</c:formatCode>${cache(s.v)}</c:numCache></c:numRef></c:val>${line?'<c:smooth val="0"/>':''}</c:ser>`).join('');
 const ax='<c:axId val="111"/><c:axId val="112"/>',plot=line?`<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${ser}<c:marker val="1"/>${ax}</c:lineChart>`:`<c:barChart><c:barDir val="${c.type}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${ser}<c:gapWidth val="${c.type==='bar'?70:80}"/><c:overlap val="${c.series.length>1?-8:0}"/>${ax}</c:barChart>`,bar=c.type==='bar';
 return XH+`<c:chartSpace xmlns:c="${NS}drawingml/2006/chart" xmlns:a="${NS}drawingml/2006/main" xmlns:r="${REL}"><c:roundedCorners val="0"/><c:chart><c:title><c:tx><c:rich>${ink(1200,1,INK)}<a:r><a:rPr lang="pt-PT" sz="1200" b="1">${fill(INK)}<a:latin typeface="Arial"/></a:rPr><a:t>${xe(c.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plot}
<c:catAx><c:axId val="111"/><c:scaling><c:orientation val="${bar?'maxMin':'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${bar?'l':'b'}"/><c:numFmt formatCode="${c.cats.f||'General'}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525">${fill('C9CEC8')}</a:ln></c:spPr>${tx(900,0,GREY)}<c:crossAx val="112"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="1"/></c:catAx>
<c:valAx><c:axId val="112"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="${bar?1:0}"/><c:axPos val="${bar?'t':'l'}"/>${bar?'':`<c:majorGridlines><c:spPr><a:ln w="9525">${fill(RULE)}</a:ln></c:spPr></c:majorGridlines>`}<c:numFmt formatCode="${xe(c.fmt)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${tx(900,0,GREY)}<c:crossAx val="111"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>
<c:spPr><a:noFill/></c:spPr></c:plotArea>${c.series.length>1?`<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${tx(900,0,INK)}</c:legend>`:''}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr>${fill('FFFFFF')}<a:ln w="9525">${fill(RULE)}</a:ln></c:spPr></c:chartSpace>`}

/* ---------- the sheets ---------- */
async function makeBook(){const B=book(),e=c=>Math.round(c)/100,TX="'Movimentos'!",S={t:{b:1,sz:18},s:{c:GREY},h:{b:1,c:'FFFFFF',bg:BLUE,h:'left',i:1},hr:{b:1,c:'FFFFFF',bg:BLUE,h:'right',i:1},x:{bb:RULE,h:'left',i:1},m:{bb:RULE,f:EURF,h:'right',i:1},d:{bb:RULE,f:'dd/mm/yyyy',h:'left',i:1},p:{bb:RULE,f:'0%',h:'right',i:1},T:{b:1,bg:PALE,bt:INK,h:'left',i:1},TM:{b:1,bg:PALE,bt:INK,f:EURF,h:'right',i:1}};
 const c=(v,s,f)=>({v,s:S[s]||s||{},f}),tr=(l,h)=>{l.h=h;return l},title=(t,s)=>[tr([c(t,'t')],30),[c(s,'s')],[]],head=(l,num=[])=>tr(l.map((x,i)=>c(x,num.includes(i)?'hr':'h')),22);
 const uniq=l=>{const seen=new Set();return l.map(x=>{let n=x,i=2;while(seen.has(n.toLowerCase()))n=x+' ('+i+++')';seen.add(n.toLowerCase());return n})},ml=m=>cap(new Date(m+'-01T12:00').toLocaleDateString('pt-PT',{month:'short'})).replace('.','')+' '+m.slice(0,4),ds=d=>d.split('-').reverse().join('/');
 const cn=k=>CAT[topOf(k)][0],sn=k=>k!==topOf(k)?CAT[k][0]:'',cur=TODAY.slice(0,7),A=U.a.trim().toLowerCase()===U.b.trim().toLowerCase()?U.a+' (eu)':U.a,P=U.b,who=u=>u==='a'?A:P;

 // Movimentos
 const cols=uniq(['Data','Tipo','Descrição','Categoria','Subcategoria','Conta','Espaço','Pago por','Valor','Parte de '+A,'Parte de '+P,'Nota']),nm=id=>id?nmA(id):'',plan=t=>[t.note,t.d>TODAY?'Agendado':''].filter(Boolean).join(', ');
 const txl=T.slice().sort((a,b)=>b.d.localeCompare(a.d)||b.at.localeCompare(a.at)).map(t=>{
  if(t.kind==='pay')return[t.d,'Pagamento entre nós',t.t,'','',nm(t.acct),'Entre nós',who(t.from),(t.from==='a'?-1:1)*e(t.amt),'','',plan(t)];
  if(t.kind==='tr')return[t.d,'Transferência','Transferência','','',nm(t.from)+' para '+nm(t.to),'Pessoal','',e(t.amt),'','',plan(t)];
  const g=t.kind==='inc'?1:-1,ty=t.kind==='inc'?'Receita':'Despesa';
  return t.shared?[t.d,ty,t.t,cn(t.cat),sn(t.cat),nm(t.fund.a),'Partilhada',who(t.paid),g*e(t.amt),g*e(t.split.a),g*e(t.split.b),plan(t)]:[t.d,ty,t.t,cn(t.cat),sn(t.cat),nm(t.acct),'Pessoal','',g*e(t.amt),g*e(t.amt),'',plan(t)]});
 const last=4+Math.max(txl.length,1),R1=k=>`${TX}$${k}$5:$${k}$${last}`;
 const sheetTx={name:'Movimentos',tab:BLUE,land:1,freeze:4,cols:[13,22,30,20,20,34,13,13,15,17,17,24],table:{name:'Movimentos_NOZ',ref:`A4:L${last}`,cols},
  rows:[...title('Movimentos',txl.length+' registos, do mais recente para o mais antigo. Os agendados ainda não contam nos totais.'),head(cols,[8,9,10]),...(txl.length?txl:[Array(12).fill('')]).map(r=>r.map((v,i)=>i===0?(v?c(serial(v),'d'):c('','x')):i>=8&&i<=10?c(v,v>0&&r[1]==='Receita'?{...S.m,c:GREEN}:'m'):c(v,'x')))]};

 // Por mês
 const mine=view('me').filter(t=>t.d<=TODAY),first=[...T.map(t=>t.d.slice(0,7)).filter(m=>m<=cur),addM(cur,-11)].sort()[0],ms=[];for(let m=first;m<=cur&&ms.length<600;m=addM(m,1))ms.push(m);
 const tot=(m,k)=>sum(mine.filter(t=>t.kind===k&&t.d.startsWith(m)).map(t=>t.my)),end=m=>sum(ACC.map(a=>a.open+sum(T.filter(t=>t.d<=TODAY&&t.d<=m+'-31').map(t=>effect(t,a.id)))));
 const mv=ms.map(m=>[tot(m,'inc'),tot(m,'exp'),end(m)]),m0=5,m1=4+ms.length,sif=(sg,ty,row,x='')=>`${sg}SUMIFS(${R1('J')},${R1('B')},"${ty}",${R1('A')},">="&$A${row},${R1('A')},"<"&EDATE($A${row},1),${R1('A')},"<="&Hoje${x})`;
 const sheetM={name:'Por mês',tab:GREEN,freeze:4,cols:[15,17,17,17,24],rows:[...title('Por mês','O que recebeste, o que gastaste (só a tua parte) e quanto tinhas no fim de cada mês.'),head(['Mês','Receitas','Gastos','Diferença','Saldo no fim do mês'],[1,2,3,4]),
   ...ms.map((m,i)=>{const r=m0+i;return[c(serial(m+'-01'),{bb:RULE,f:'mmm yyyy',h:'left',i:1}),c(e(mv[i][0]),'m',sif('','Receita',r)),c(e(mv[i][1]),'m',sif('-','Despesa',r)),c(e(mv[i][0]-mv[i][1]),{...S.m,f:EURF+';[Red]-'+EURF},`B${r}-C${r}`),c(e(mv[i][2]),'m')]}),
   [c('Total','T'),...[0,1].map(k=>c(e(sum(mv.map(v=>v[k]))),'TM',`SUM(${'BC'[k]}${m0}:${'BC'[k]}${m1})`)),c(e(sum(mv.map(v=>v[0]-v[1]))),'TM',`SUM(D${m0}:D${m1})`),c('','T')]]};

 // Categorias: last 12 months. Two categories with the same name are one line.
 const m12=ms.slice(-12),by={};mine.filter(t=>t.kind==='exp'&&t.d>=m12[0]).forEach(t=>{const n=cn(t.cat),k=n.toLowerCase();(by[k]=by[k]||{n,v:m12.map(()=>0)}).v[m12.indexOf(t.d.slice(0,7))]+=t.my});
 const cl=Object.values(by).map(x=>({...x,t:sum(x.v)})).filter(x=>x.t).sort((a,b)=>b.t-a.t),k1=4+cl.length,all=sum(cl.map(x=>x.t)),odd=n=>/[*?~"]|^[=<>]/.test(n);
 const sheetC={name:'Categorias',tab:GREEN,land:1,freeze:4,fx:1,cols:[24,...m12.map(()=>12),15,13],
  cf:cl.length?`<conditionalFormatting sqref="B5:M${k1}"><cfRule type="colorScale" priority="1"><colorScale><cfvo type="num" val="0"/><cfvo type="max"/><color rgb="FFFFFFFF"/><color rgb="FFAFBBF7"/></colorScale></cfRule></conditionalFormatting>`:'',
  rows:[...title('Gastos por categoria','Últimos 12 meses, só a tua parte. Quanto mais azul, mais gastaste.'),head(['Categoria',...m12.map(ml),'Total','% do total'],m12.map((x,i)=>i+1).concat(13,14)),
   ...cl.map((x,i)=>{const r=5+i;return[c(x.n,'x'),...m12.map((m,j)=>{const L=colL(j+1),M=`'Por mês'!$A$${m1-11+j}`;return c(e(x.v[j]),{...S.m,f:'#,##0.00;-#,##0.00;"–"',h:'right'},odd(x.n)?undefined:`-SUMIFS(${R1('J')},${R1('B')},"Despesa",${R1('D')},$A${r},${R1('A')},">="&${M},${R1('A')},"<"&EDATE(${M},1),${R1('A')},"<="&Hoje)`)}),c(e(x.t),{...S.m,b:1},`SUM(B${r}:M${r})`),c(x.t/all,'p',`IF($N$${k1+1}=0,0,N${r}/$N$${k1+1})`)]}),
   ...(cl.length?[[c('Total','T'),...m12.map((m,j)=>c(e(sum(cl.map(x=>x.v[j]))),'TM',`SUM(${colL(j+1)}5:${colL(j+1)}${k1})`)),c(e(all),'TM',`SUM(N5:N${k1})`),c('','T')]]:[[c('Ainda sem gastos','s')]])]};

 // Contas
 const a1=4+ACC.length,sheetA={name:'Contas',tab:BLUE,freeze:4,cols:[30,15,17,17,22,18,14],cf:ACC.length?`<conditionalFormatting sqref="G5:G${a1}"><cfRule type="dataBar" priority="2"><dataBar><cfvo type="num" val="0"/><cfvo type="num" val="1"/><color rgb="FFAFBBF7"/></dataBar></cfRule></conditionalFormatting>`:'',
  rows:[...title('As minhas contas','Só as tuas. As contas de '+P+' nunca aparecem aqui.'),head(['Conta','Tipo','Saldo inicial','Saldo atual','Plano','Valor do plano','Progresso'],[2,3,5,6]),
   ...ACC.map(a=>{const p=prog(a),b=bal(a.id);return[c(a.n,'x'),c(TYN[a.ty]||'','x'),c(e(a.open),'m'),c(e(b),b<0?{...S.m,c:RED,b:1}:{...S.m,b:1}),c(a.gt==='goal'?(a.ga?'Objetivo':'Pagar a dívida'):a.gt==='budget'?'Orçamento mensal':'','x'),c(a.gt!=='none'?e(a.ga):'','m'),c(p?Math.round(p.pct*1e4)/1e4:'','p')]}),
   ACC.length?[c('Total','T'),c('','T'),c(e(sum(ACC.map(a=>a.open))),'TM',`SUM(C5:C${a1})`),c(e(sum(ACC.map(a=>bal(a.id)))),'TM',`SUM(D5:D${a1})`),c('','T'),c('','T'),c('','T')]:[c('Ainda não há contas','s')]]};

 // Nós os dois
 const sh=T.filter(t=>t.shared&&t.kind==='exp'&&t.d<=TODAY),pay=T.filter(t=>t.kind==='pay'&&t.d<=TODAY),pb=u=>sum(sh.filter(t=>t.paid===u).map(t=>t.amt)),pt=u=>sum(sh.map(t=>t.split[u])),pf=u=>sum(pay.filter(t=>t.from===u).map(t=>t.amt)),n=net();
 const f2=(k,ty,x)=>`SUMIFS(${R1(k)},${R1('B')},"${ty}",${R1('A')},"<="&Hoje${x})`,byP=u=>odd(who(u))?null:`,${R1('H')},"${who(u)}"`,sg=(v,f)=>c(e(v),'m',f);
 const sm=m=>['a','b'].map(u=>sum(sh.filter(t=>t.paid===u&&t.d.startsWith(m)).map(t=>t.amt))),s12=m12.map(sm),pcol=(u,d)=>(st.pc[u]||d).slice(1).toUpperCase();
 const sheetN={name:'Nós os dois',one:1,tab:'E8873A',cols:[40,18,18,18],charts:[{type:'col',title:'Despesas partilhadas pagas por cada um',at:[0,29,4,47],fmt:'#,##0 "€"',cats:{ref:`'Nós os dois'!$A$17:$A$28`,v:m12.map(ml)},series:['a','b'].map((u,i)=>({name:who(u),nref:`'Nós os dois'!$${'BC'[i]}$16`,ref:`'Nós os dois'!$${'BC'[i]}$17:$${'BC'[i]}$28`,v:s12.map(x=>e(x[i])),color:pcol(u,i?'#E8873A':'#3347E0')}))}],
  rows:[...title('Nós os dois','Despesas partilhadas e quem deve a quem, até '+ds(TODAY)+'.'),head(['','Valor'],[1]),
   ...['a','b'].map(u=>[c('Despesas partilhadas pagas por '+who(u),'x'),sg(pb(u),byP(u)&&'-'+f2('I','Despesa',`,${R1('G')},"Partilhada"${byP(u)}`))]),
   ...['a','b'].map((u,i)=>[c('Parte de '+who(u)+' nessas despesas','x'),sg(pt(u),'-'+f2('JK'[i],'Despesa',`,${R1('G')},"Partilhada"`))]),
   ...['a','b'].map((u,i)=>[c(`Pagamentos de ${who(u)} a ${who(other(u))}`,'x'),sg(pf(u),byP(u)&&(i?'':'-')+f2('I','Pagamento entre nós',byP(u)))]),
   [c(n?(n>0?P+' deve a '+A:A+' deve a '+P):'Contas certas','T',odd(A+P)?undefined:`IF(ROUND(B5-B7+B9-B10,2)=0,"Contas certas",IF(B5-B7+B9-B10>0,"${P} deve a ${A}","${A} deve a ${P}"))`),c(e(Math.abs(n)),'TM','ABS(ROUND(B5-B7+B9-B10,2))')],[],[],[c('Por mês',{b:1,sz:12})],[],
   head(['Mês',...uniq([A,P]),'Total'],[1,2,3]),...m12.map((m,i)=>{const r=17+i,M=`'Por mês'!$A$${m1-11+i}`;return[c(ml(m),'x'),...['a','b'].map((u,j)=>sg(s12[i][j],byP(u)&&`-SUMIFS(${R1('I')},${R1('B')},"Despesa",${R1('G')},"Partilhada"${byP(u)},${R1('A')},">="&${M},${R1('A')},"<"&EDATE(${M},1),${R1('A')},"<="&Hoje)`)),c(e(s12[i][0]+s12[i][1]),{...S.m,b:1},`B${r}+C${r}`)]})]};

 // Fixos e calendário
 const sheetR={name:'Movimentos fixos',tab:GREY,freeze:4,cols:[28,12,20,12,14,16,14,22],rows:[...title('Movimentos fixos','Repetem-se todos os meses, depois de confirmares na app.'),head(['Descrição','Tipo','Categoria','Dia','Valor','A minha parte','Pago por','A minha conta'],[4,5]),
  ...(R.length?R.map(r=>[c(r.t,'x'),c(r.kind==='inc'?'Receita':'Despesa','x'),c(CAT[r.cat][0],'x'),c(+r.day,{bb:RULE,h:'left',i:1}),c(e(r.amt),'m'),c(e(r.shared?Math.round(r.amt*r.r):r.amt),'m'),c(r.shared?who(r.paid):'','x'),c(nm(r.acct),'x')]):[[c('Ainda não há movimentos fixos','s')]])]};
 const sheetE={name:'Calendário',tab:GREY,freeze:4,cols:[13,13,12,10,30,14,20,13,36],rows:[...title('Calendário','Todos os eventos, do mais recente para o mais antigo.'),head(['Data','Último dia','Início','Fim','Evento','De quem','Repete','Repete até','Nota']),
  ...(EV.length?EV.slice().sort((a,b)=>b.d.localeCompare(a.d)||b.time.localeCompare(a.time)).map(v=>[c(serial(v.d),'d'),c(serial(v.de||v.d),'d'),c(v.time||'Todo o dia','x'),c(v.end,'x'),c(v.t,'x'),c(v.who==='ab'?'Os dois':who(v.who),'x'),c(v.rep==='none'?'':REP[v.rep],'x'),v.until?c(serial(v.until),'d'):c('','x'),c(v.note,'x')]):[[c('Ainda não há eventos','s')]])]};

 // Resumo
 const lab={c:GREY,bg:PALE,h:'left',i:1},val={b:1,sz:16,bg:PALE,f:EURF,h:'left',i:1},mc=tot(cur,'inc'),me=tot(cur,'exp'),bt=sum(ACC.map(a=>bal(a.id))),two=(l,r,s)=>[null,l,c('',s),c('',s),null,r,c('',s),c('',s)];
 const mm=`'Por mês'!`,r12=k=>`${mm}$${k}$${m1-11}:$${k}$${m1}`,top=Math.min(cl.length,8),charts=[{type:'col',title:'Receitas e gastos por mês',at:[1,12,8,30],fmt:'#,##0 "€"',cats:{ref:r12('A'),f:'mmm yy',v:m12.map(m=>serial(m+'-01'))},series:[['Receitas','B',GREEN,0],['Gastos','C',BLUE,1]].map(([name,k,color,j])=>({name,nref:`${mm}$${k}$4`,ref:r12(k),v:mv.slice(-12).map(x=>e(x[j])),color}))}];
 if(ACC.length)charts.push({type:'line',title:'Quanto tinhas no fim de cada mês',at:[1,31,8,48],fmt:'#,##0 "€"',cats:{ref:r12('A'),f:'mmm yy',v:m12.map(m=>serial(m+'-01'))},series:[{name:'Saldo no fim do mês',nref:`${mm}$E$4`,ref:r12('E'),v:mv.slice(-12).map(x=>e(x[2])),color:BLUE}]});
 const y=ACC.length?49:31;if(top)charts.push({type:'bar',title:cl.length>8?'As 8 categorias onde gastaste mais (12 meses)':'Gastos por categoria (12 meses)',at:[1,y,8,y+18],fmt:'#,##0 "€"',cats:{ref:`'Categorias'!$A$5:$A$${4+top}`,v:cl.slice(0,top).map(x=>x.n)},series:[{name:'Total',nref:`'Categorias'!$N$4`,ref:`'Categorias'!$N$5:$N$${4+top}`,v:cl.slice(0,top).map(x=>e(x.t)),color:BLUE}]});
 const sheet0={name:'Resumo',one:1,tab:INK,cols:[2,13,13,13,2,13,13,13,2],charts,merge:['B1:H1','B2:C2','B5:D5','F5:H5','B6:D6','F6:H6','B8:D8','F8:H8','B9:D9','F9:H9','B11:H11'],
  rows:[tr([null,c('NOZ',{b:1,sz:22})],36),[null,c('Dados até','s'),c('',{}),c(serial(TODAY),{b:1,f:'dd/mm/yyyy',h:'left'})],[],[],two(c('Saldo total',lab),c(n?(n>0?P+' deve a '+A:A+' deve a '+P):'Contas certas',lab,`'Nós os dois'!A11`),lab),tr(two(c(e(bt),bt<0?{...val,c:RED}:val,ACC.length?`'Contas'!D${a1+1}`:undefined),c(e(Math.abs(n)),val,`'Nós os dois'!B11`),val),28),tr([],8),
   two(c('Receitas de '+ml(cur),lab),c('Gastos de '+ml(cur),lab),lab),tr(two(c(e(mc),{...val,c:GREEN},`${mm}B${m1}`),c(e(me),val,`${mm}C${m1}`),val),28),[],[null,c('Mudar números aqui não muda a app. A folha "Cópia NOZ" serve para repor os dados.',{c:GREY,sz:9})]]};
 B.names.push(['Hoje',"'Resumo'!$D$2"]);

 // Cópia NOZ
 const blob=await makeBackup(),size=30000,n1=Math.ceil(blob.length/size),sheetB={name:'Cópia NOZ',one:1,tab:GREY,cols:[90],rows:[...title('Cópia NOZ','Está tudo aqui, encriptado, para a app poder repor os teus dados.'),[c('Não mudes nem apagues esta folha.',{b:1})],[c('Para repor: na NOZ, abre Mais, Definições, Os meus dados, Repor uma cópia, e escolhe este ficheiro.',{})],[c('Vais precisar da frase privada que usavas no dia '+ds(TODAY)+'.',{})],[]]};
 for(let i=0;i<n1;i++)sheetB.rows.push([c(`NOZ1|${ME}|${i+1}|${n1}|${blob.slice(i*size,(i+1)*size)}`,{c:'B8BEC4',sz:8,h:'fill'})]);
 [sheet0,sheetM,sheetC,sheetTx,sheetA,sheetN,sheetR,sheetE,sheetB].forEach(B.add);return B.blob()}
async function exportXlsx(){const f=await makeBook(),a=document.createElement('a');a.href=URL.createObjectURL(f);a.download='NOZ '+TODAY+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);ls.set('bk.'+ME,TODAY);toast('Excel guardado nas transferências',2600)}

/* ---------- encrypted copy: same key as the private records, so only the private passphrase opens it ---------- */
const COPY={tx:'movimentos',acc:'contas',ev:'eventos',rec:'movimentos fixos',cat:'categorias',link:'ligações a contas',people:'nomes e cores'},COPY1={tx:'movimento',acc:'conta',ev:'evento',rec:'movimento fixo',cat:'categoria',link:'ligação a conta',people:'nomes e cores'};
const bAad=uid=>te.encode('noz|backup|'+uid);
async function makeBackup(){const rows=[...ROWS.values()].filter(r=>COPY[r.rec.type]).map(r=>({id:r.id,shared:r.shared,rec:r.rec})),iv=crypto.getRandomValues(new Uint8Array(12)),z=await pipe(te.encode(JSON.stringify({v:1,at:TODAY,rows})),new CompressionStream('gzip'));
 const c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bAad(ME)},KEYS.priv,z)),o=new Uint8Array(12+c.length);o.set(iv);o.set(c,12);return b64(o)}
async function readBackup(file){if(file.size>8e7)throw new Error('zip');const parts=[];let uid=null,n=0;for(const x of await unzip(await file.arrayBuffer()))for(const m of x.matchAll(/NOZ1\|([0-9a-f-]{36})\|(\d+)\|(\d+)\|([A-Za-z0-9+/=]+)/g)){uid=m[1];n=+m[3];parts[+m[2]-1]=m[4]}
 if(!uid)return null;for(let i=0;i<n;i++)if(!parts[i])throw new Error('cut');return{uid,data:parts.slice(0,n).join('')}}
async function openBackup(b,key){const u=unb64(b.data),z=await crypto.subtle.decrypt({name:'AES-GCM',iv:u.subarray(0,12),additionalData:bAad(b.uid)},key,u.subarray(12)),o=JSON.parse(td.decode(await pipe(new Uint8Array(z),new DecompressionStream('gzip'))));
 o.rows=o.rows.filter(r=>COPY[r.rec&&r.rec.type]&&/^[0-9a-f-]{36}$/.test(r.id));return o}
// A shared record as I see it: 'a' is me, whoever wrote it.
function asMine(rec,uid){if(!('by'in rec))return rec;const r={...rec,by:ME};if(rec.by===uid)return r;
 if(r.split)r.split={a:rec.split.b,b:rec.split.a};if(r.paid)r.paid=other(rec.paid);if(r.type==='tx'&&r.kind==='pay')r.from=other(rec.from);if(r.type==='rec'&&r.r!=null)r.r=1-rec.r;if(r.type==='ev'&&(r.who==='a'||r.who==='b'))r.who=other(rec.who);if(r.type==='people'){r.a=rec.b;r.b=rec.a}return r}
const canon=x=>JSON.stringify(x,(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):typeof v==='number'?Math.round(v*1e6)/1e6:v);
// Compares the copy with what is in the app now. A copy made with an older login gets new private ids, always the same ones.
async function planRestore(b,o){let rows=o.rows.map(r=>({id:r.id,shared:!!r.shared,rec:asMine(r.rec,b.uid)}));
 if(b.uid!==ME){const map={};for(const r of rows)if(!r.shared)map[r.id]=await fixedId('restore|'+ME+'|'+r.id);const sw=v=>typeof v==='string'&&map[v]||v;
  rows=await Promise.all(rows.map(async r=>{const rec={...r.rec};['acct','from','to','tx'].forEach(k=>{if(k in rec)rec[k]=sw(rec[k])});return{id:rec.type==='link'?await linkId(rec.tx):map[r.id]||r.id,shared:r.shared,rec}}))}
 const miss=[],diff=[];rows.forEach(r=>{const x=ROWS.get(r.id);if(!x)miss.push(r);else if(canon(asMine(x.rec,ME))!==canon(r.rec))diff.push(r)});return{at:o.at,total:rows.length,miss,diff}}
const tally=l=>Object.keys(COPY).map(k=>{const n=l.filter(r=>r.rec.type===k).length;return n?(k==='people'?COPY[k]:n+' '+(n===1?COPY1:COPY)[k]):''}).filter(Boolean).join(', ');
let RB=null;
function restoreSheet(p){RB=p;const m=p.miss.length,d=p.diff.length,when=fmtD(p.at)+' de '+p.at.slice(0,4);
 $('sheet').innerHTML=`<h2 style="font-size:22px">Repor uma cópia</h2><p class="mute" style="margin:2px 0 14px">Cópia de ${when}</p>${!m&&!d?'<div class="card">Está tudo igual. Não falta nada na app.</div>':`
 ${m?`<div class="card" style="margin-bottom:10px"><b>Faltam na app</b><div class="sm">${tally(p.miss)}</div><div class="sm mute" style="margin-top:6px">Inclui o que apagaste de propósito desde esse dia.</div></div>`:''}
 ${d?`<div class="card" style="margin-bottom:10px"><b>Estão diferentes</b><div class="sm">${tally(p.diff)}</div><div class="sm mute" style="margin-top:6px">Foram mudados depois da cópia.</div></div>`:''}
 <p class="sm mute">Repor nunca apaga o que adicionaste depois. O que é partilhado volta também para ${U.b}.</p>
 ${m?`<button class="save" id="rb-miss">Repor o que falta</button>`:''}${d?`<button class="${m?'addacc':'save'}" id="rb-all">${m?'Repor o que falta e o que mudou':'Repor o que mudou'}</button>`:''}`}`;showSheet()}
function restorePass(b,msg){RB=b;$('sheet').innerHTML=`<form id="f-rest" class="gf" style="padding:0" autocomplete="off"><h2 style="font-size:22px">Repor uma cópia</h2><p class="sm mute">Esta cópia foi feita com outra frase privada. Escreve a que usavas nessa altura.</p><label>Frase privada da cópia<input id="rb-p" type="password" autocomplete="off" required></label><p id="pmsg" class="gmsg neg" role="alert"></p><button class="save">Abrir cópia</button></form>`;showSheet()}
async function restoreFile(file){let b;try{b=await readBackup(file)}catch(e){console.warn(e);toast(e.message==='cut'?'A folha "Cópia NOZ" deste ficheiro está incompleta':'Não consegui ler este ficheiro. Escolhe um Excel guardado pela NOZ.',4500);return}
 if(!b){toast('Este ficheiro não tem a folha "Cópia NOZ"',4500);return}
 if(b.uid===ME)try{return restoreSheet(await planRestore(b,await openBackup(b,KEYS.priv)))}catch(e){if(e.name!=='OperationError')throw e}
 restorePass(b)}
async function restoreOpen(){const m=(t,ok)=>{const e=$('pmsg');if(e){e.textContent=t;e.className='gmsg'+(ok?' mute':' neg')}},b=RB;m('A abrir, demora uns segundos…',1);let o;
 try{o=await openBackup(b,await makeKey($('rb-p').value,'noz|v1|private|'+b.uid))}catch(e){return m('Essa frase não abre esta cópia.')}restoreSheet(await planRestore(b,o))}
async function restoreRun(both){const l=both?[...RB.miss,...RB.diff]:RB.miss;for(let i=0;i<l.length;i+=200)await commit(l.slice(i,i+200),[],false,true);RB=null;close();render();toast(l.length===1?'1 registo reposto':l.length+' registos repostos',3000)}
