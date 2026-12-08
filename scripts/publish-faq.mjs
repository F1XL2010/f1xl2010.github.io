// Compile the existing public FAQ sheet into the existing page. No private
// Portal credentials, driver information or hidden FAQ rows are published.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export function parseCSV(text){
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
    else if(c===','&&!quoted){row.push(cell);cell='';}
    else if((c==='\r'||c==='\n')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell='';}
    else cell+=c;
  }
  if(quoted)throw Error('Incomplete CSV response; retaining the existing published FAQ.');
  row.push(cell);if(row.some(v=>v.trim()))rows.push(row);if(rows[0]?.[0])rows[0][0]=rows[0][0].replace(/^\uFEFF/,'');return rows;
}
export function publishedEntries(rows){
  const headers=['ID','Order','Category','Question','Answer','Status','Updated'];
  if(headers.some((v,i)=>rows[0]?.[i]!==v))throw Error('Unexpected FAQ headers; retaining the existing page.');
  if(rows.length>501)throw Error('FAQ exceeds the supported 500 questions.');
  const seen=new Set(),entries=[];
  rows.slice(1).forEach((r,index)=>{
    if(r[5]!=='Published')return;
    const [id,order,category,question,answer]=r.map(v=>String(v??'').trim());
    if(!id||seen.has(id)||!category||!question||!answer)throw Error('A published FAQ is incomplete or duplicated; retaining the existing page.');
    if(!/^\d+$/.test(order)||Number(order)>9999)throw Error('A published FAQ has invalid display order.');
    seen.add(id);entries.push({id,order:Number(order),category,question,answer,index});
  });
  return entries.sort((a,b)=>a.order-b.order||a.index-b.index);
}
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function answerHTML(text){
  return text.split(/\n\s*\n/).map(paragraph=>{
    let output='',last=0;
    for(const m of paragraph.matchAll(/https?:\/\/[^\s<>"']+/g)){
      output+=escape(paragraph.slice(last,m.index));const url=m[0].replace(/[.,;!?]+$/,''),tail=m[0].slice(url.length);
      try{const parsed=new URL(url);if(!['http:','https:'].includes(parsed.protocol))throw Error();output+='<a href="'+escape(parsed.href)+'" rel="noopener noreferrer">'+escape(url)+'</a>'+escape(tail);}catch{output+=escape(m[0]);}last=m.index+m[0].length;
    }
    return '<p>'+output+escape(paragraph.slice(last))+'</p>';
  }).join('');
}
function replaceBlock(html,name,content){
  const start='<!-- F1XL FAQ '+name+' START -->',end='<!-- F1XL FAQ '+name+' END -->',at=html.indexOf(start),to=html.indexOf(end);
  if(at<0||to<at||html.indexOf(start,at+start.length)>=0)throw Error('FAQ template markers need reviewing.');
  return html.slice(0,at+start.length)+'\n'+content+'\n'+html.slice(to);
}
export function compilePage(html,entries,now=new Date().toISOString()){
  const groups=new Map();entries.forEach(e=>{if(!groups.has(e.category))groups.set(e.category,[]);groups.get(e.category).push(e);});
  let index=0;const sections=[],links=[];
  groups.forEach((items,category)=>{const id='faq-section-'+(++index);links.push('<a href="#'+id+'">'+escape(category)+'</a>');sections.push('<section class="faq-section" id="'+id+'"><h2>'+escape(category)+'</h2>'+items.map(e=>'<details class="faq-question" data-faq-id="'+escape(e.id)+'"><summary>'+escape(e.question)+'</summary><div class="faq-answer">'+answerHTML(e.answer)+'</div></details>').join('\n')+'</section>');});
  let next=replaceBlock(replaceBlock(html,'SECTIONS',links.join('\n')),'CONTENT',sections.join('\n')||'<p>Questions and answers will appear here soon.</p>');
  const schema={'@context':'https://schema.org','@type':'FAQPage',mainEntity:entries.map(e=>({'@type':'Question',name:e.question,acceptedAnswer:{'@type':'Answer',text:e.answer}}))};
  next=replaceBlock(next,'SCHEMA','<script type="application/ld+json">'+JSON.stringify(schema).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')+'</script>');
  const digest=crypto.createHash('sha256').update(next.replace(/<meta name="f1xl-faq-(?:sha256|updated)" content="[^"]*">\s*/g,'').replace(/\r\n/g,'\n')).digest('hex');
  const priorHash=html.match(/<meta name="f1xl-faq-sha256" content="([a-f0-9]{64})">/)?.[1],priorDate=html.match(/<meta name="f1xl-faq-updated" content="([^"]+)">/)?.[1];
  const modified=priorHash===digest&&priorDate?priorDate:now;
  if(!Number.isFinite(Date.parse(modified)))throw Error('FAQ modification date is invalid.');
  next=next.replace(/<meta name="f1xl-faq-sha256" content="[^"]*">/,'<meta name="f1xl-faq-sha256" content="'+digest+'">').replace(/<meta name="f1xl-faq-updated" content="[^"]*">/,'<meta name="f1xl-faq-updated" content="'+modified+'">');
  return {html:next,modified,digest,count:entries.length};
}
export function updateSitemap(xml,canonical,modified){
  let found=0;const next=xml.replace(/<url>\s*<loc>(https:\/\/(?:www\.)?f1xl\.co\.uk\/faq\.html)<\/loc>([\s\S]*?)<\/url>/g,(_,url,body)=>{found++;body=body.replace(/\s*<lastmod>[^<]*<\/lastmod>/g,'');return '<url><loc>'+canonical+'</loc><lastmod>'+modified+'</lastmod>'+body+'</url>';});
  if(found!==1)throw Error('Expected exactly one FAQ sitemap entry.');return next;
}
async function readCSV(id,gid){
  const url='https://docs.google.com/spreadsheets/d/'+id+'/export?format=csv&gid='+gid+'&t='+Date.now();let error;
  for(let attempt=0;attempt<3;attempt++)try{const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('FAQ source HTTP '+response.status);const text=await response.text();if(/^\s*</.test(text)||text.length>2000000)throw Error('Invalid FAQ source response.');return parseCSV(text);}catch(e){error=e;if(attempt<2)await new Promise(r=>setTimeout(r,1000*(attempt+1)));}throw error;
}
export async function publish(root){
  const config=fs.readFileSync(path.join(root,'config.js'),'utf8'),configId=config.match(/const F1XL_NEXT_CONFIG_SHEET_ID\s*=\s*'([\w-]+)'/)?.[1];
  if(!configId)throw Error('The existing Website Config ID could not be read.');
  const main=Object.fromEntries((await readCSV(configId,'0')).map(r=>[String(r[0]||'').trim().toLowerCase(),String(r[1]||'').trim()]));
  if(!/^[\w-]{20,}$/.test(main.faq_sheet||'')||!/^\d+$/.test(main.faq_gid||''))throw Error('Website Config FAQ source is missing.');
  const entries=publishedEntries(await readCSV(main.faq_sheet,main.faq_gid)),file=path.join(root,'faq.html'),html=fs.readFileSync(file,'utf8'),canonical=html.match(/<link rel="canonical" href="([^"]+)">/)?.[1];
  if(canonical!=='https://f1xl.co.uk/faq.html')throw Error('Review the FAQ canonical before publishing.');
  const result=compilePage(html,entries),sitemapFile=path.join(root,'sitemap.xml'),priorSitemap=fs.readFileSync(sitemapFile,'utf8'),sitemap=updateSitemap(priorSitemap,canonical,result.modified);
  // Validate both outputs completely before changing either local file. A source
  // failure never replaces the last good HTML with a loading/error shell.
  if(result.html!==html)fs.writeFileSync(file,result.html);
  if(sitemap!==priorSitemap)fs.writeFileSync(sitemapFile,sitemap);
  return {count:result.count,digest:result.digest,modified:result.modified,changed:html!==result.html||sitemap!==priorSitemap};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  publish(path.resolve(fileURLToPath(new URL('..',import.meta.url)))).then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error.message);process.exitCode=1;});
}
