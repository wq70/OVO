(() => {
    const sheetMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const supported = name => /\.(pdf|doc|pptx?|xls[x]?|odt|ods)$/i.test(name);
    const clean = value => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'');
    const xml = s => clean(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    const nodes = (dom,tag) => Array.from(dom.getElementsByTagNameNS('*',tag));
    const label = name => name.replace(/[\r\n\t]/g,' ').slice(0,31);
    async function readSheet(bytes) {
        const archive = await JSZip.loadAsync(bytes);
        let remaining = 14000000;
        async function part(path) {
            const entry = archive.file(path);
            if (!entry || !(entry._data?.uncompressedSize <= remaining)) throw Error('表格不完整或展开后过大');
            remaining -= entry._data.uncompressedSize;
            const dom = new DOMParser().parseFromString(await entry.async('string'),'application/xml');
            if (dom.querySelector('parsererror')) throw Error('表格格式错误');
            return dom;
        }
        const sheets = nodes(await part('xl/workbook.xml'),'sheet');
        const rels = nodes(await part('xl/_rels/workbook.xml.rels'),'Relationship');
        const strings = archive.file('xl/sharedStrings.xml') ? nodes(await part('xl/sharedStrings.xml'),'si').map(item=>item.textContent) : [];
        const out=[];
        let budget = 120000;
        for (const sheet of sheets) {
            if (/hidden/i.test(sheet.getAttribute('state'))) continue;
            const target = rels.find(rel=>rel.getAttribute('Id')===sheet.getAttribute('r:id'))?.getAttribute('Target') || '';
            const path = target.startsWith('/xl/') ? target.slice(1) : 'xl/'+target;
            if (!/^xl\/worksheets\/[\w.-]+\.xml$/.test(path)) throw Error('无法读取工作表');
            const doc=await part(path);
            const hidden = new Set();
            for (const col of nodes(doc,'col')) {
                if (!/^(1|true)$/i.test(col.getAttribute('hidden'))) continue;
                const start = Math.max(1,Number(col.getAttribute('min')));
                const end = Math.min(1024,Number(col.getAttribute('max')));
                for (let column=start; column<=end;column++) hidden.add(column-1);
            }
            out.push('## '+label(sheet.getAttribute('name')));
            let rowNumber=0;
            for (const row of nodes(doc,'row')) {
                if (/^(1|true)$/i.test(row.getAttribute('hidden'))) continue;
                const next = Number(row.getAttribute('r')) || rowNumber+1;
                if (next-rowNumber>2000) throw Error('工作表空行过多');
                while (++rowNumber < next) out.push('');
                const cols=[];
                for (const cell of nodes(row,'c')) {
                    const column = cell.getAttribute('r')?.match(/^[A-Z]{1,3}/)?.[0];
                    const index = column ? [...column].reduce((i,c)=>i*26+c.charCodeAt(0)-64,0)-1 : cols.length;
                    if (index>1023) throw Error('工作表列数过多');
                    if (hidden.has(index)) { cols[index]=''; continue; }
                    const type = cell.getAttribute('t');
                    const value = nodes(cell,'v')[0]?.textContent;
                    const formula = nodes(cell,'f')[0]?.textContent;
                    const str = type==='s' ? strings[Number(value)] : type==='inlineStr' ? nodes(cell,'is')[0]?.textContent :
                        value ?? (formula ? '='+formula : '');
                    cols[index]=String(str ?? '').replace(/[\r\n\t]/g,' ');
                }
                const line=cols.join('\t');
                out.push(line);
                budget-=line.length+1;
                if (budget<=0) return out.join('\n')+'\n[已截取]';
            }
        }
        return out.join('\n');
    }
    function columnName(n) {
        let result='';
        for(n++; n>0; n=Math.floor((n-1)/26)) result=String.fromCharCode(65+(n-1)%26)+result;
        return result;
    }
    async function makeSheet(source) {
        const archive=new JSZip(), sheets=[];
        let cells=0;
        for (const line of source.replace(/\r\n?/g,'\n').split('\n')) {
            if (/^## .+/.test(line) || !sheets.length) {
                const raw = /^## .+/.test(line) ? line.slice(3) : '工作表';
                const name = label(raw).replace(/[\\/:?*[\]]/g,' ').trim() || '工作表';
                if (sheets.length>=100 || sheets.some(s=>s.name.toLowerCase()===name.toLowerCase())) throw Error('工作表名称重复或数量过多');
                sheets.push({name,rows:[]});
                if (/^## .+/.test(line)) continue;
            }
            const row = line.split('\t');
            cells += row.length;
            if (cells>60000 || row.length>1024) throw Error('表格过大');
            sheets.at(-1).rows.push(row);
        }
        const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
        const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
        const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
        const kind='application/vnd.openxmlformats-officedocument.spreadsheetml.';
        const each=fn=>sheets.map((s,i)=>fn(i+1,s)).join('');
        archive.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="'+kind+'sheet.main+xml"/>'+each(n=>'<Override PartName="/xl/worksheets/sheet'+n+'.xml" ContentType="'+kind+'worksheet+xml"/>')+'</Types>');
        archive.file('_rels/.rels','<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>');
        archive.file('xl/workbook.xml','<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets>'+each((n,s)=>'<sheet name="'+xml(s.name)+'" sheetId="'+n+'" r:id="rId'+n+'"/>')+'</sheets></workbook>');
        archive.file('xl/_rels/workbook.xml.rels','<Relationships xmlns="'+pkg+'">'+each(n=>'<Relationship Id="rId'+n+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+n+'.xml"/>')+'</Relationships>');
        sheets.forEach(({rows},idx)=>{
            const data=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((value,j)=>{
                const ref=columnName(j)+(i+1);
                // Text cells never execute formulas supplied in model output.
                return /^-?(0|[1-9]\d{0,13})(\.\d{1,12})?$/.test(value) && value.length<=15
                    ? '<c r="'+ref+'"><v>'+value+'</v></c>'
                    : '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
            }).join('')+'</row>').join('');
            archive.file('xl/worksheets/sheet'+(idx+1)+'.xml','<worksheet xmlns="'+main+'"><sheetData>'+data+'</sheetData></worksheet>');
        });
        return archive.generateAsync({type:'blob',mimeType:sheetMime,compression:'DEFLATE'});
    }
    const cache=new Map();
    async function extract(file,bytes) {
        if (/\.xlsx$/i.test(file.name)) return readSheet(bytes);
        const reader=await window.OVOReading.load();
        const input=new File([bytes],file.name,{type:file.mime});
        const doc=await reader.openPdf(/\.pdf$/i.test(file.name)?input:await reader.convertOffice(input,()=>{}));
        try {
            let result='', hasText=false, missing=false;
            for (let i=1;i<=doc.numPages;i++) {
                if (result.length>100000 || i>80) { result+='\n[已截取]'; break; }
                const page=await doc.getPage(i);
                const parts=await page.getTextContent();
                const line=parts.items.map(item=>(item.str||'')+(item.hasEOL?'\n':' ')).join('').trim();
                page.cleanup();
                if (line) hasText=true;
                else missing=true;
                result+='\n第'+i+'页\n'+(line||'[本页未提取到文字]');
            }
            if (!hasText) throw Error('没有可提取的文字，扫描件可改发图片');
            return missing?'[部分页面没有可提取文字]\n'+result:result.trim();
        } finally { await doc.destroy(); }
    }
    async function read(file,bytes) {
        // An imported backup may reuse an attachment ID with different bytes.
        const digest = file.id && window.crypto?.subtle && await crypto.subtle.digest('SHA-256',bytes);
        const key = digest && JSON.stringify([file.id,file.name,...new Uint8Array(digest)]);
        if (key && cache.has(key)) return cache.get(key);
        const result=extract(file,bytes);
        if (key) {
            cache.set(key,result);
            if (cache.size>12) cache.delete(cache.keys().next().value);
            result.catch(()=>{if(cache.get(key)===result)cache.delete(key);});
        }
        return result;
    }
    window.OvoChatDocuments={supported,read,makeSheet,sheetMime};
})();
